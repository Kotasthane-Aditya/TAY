package co.tay.app.core.voice

import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.sqrt

/**
 * Pure audio helpers behind [AudioRecorderController]: WAV encoding, resampling, the recording time limit and the level
 * meter. Nothing here touches Android, so the JVM unit tests cover all of it.
 *
 * What the server wants (contract §2): 16 kHz, mono, 16-bit PCM WAV, at most 120 s (3.84 MB).
 */
object WavFormat {
    const val SAMPLE_RATE = 16_000
    const val CHANNELS = 1
    const val BITS = 16
    const val HEADER_BYTES = 44
    const val MAX_DURATION_MS = 120_000L
    const val MIME = "audio/wav"
    const val FILE_NAME = "intake.wav"

    /** Bytes of a 16 kHz mono PCM16 stream per millisecond. */
    const val BYTES_PER_MS = SAMPLE_RATE * 2 / 1000
}

object WavEncoder {
    /** Wraps [samples] (first [length] of them, little endian) in a canonical 44-byte RIFF/WAVE header. */
    fun encode(samples: ShortArray, length: Int = samples.size, sampleRate: Int = WavFormat.SAMPLE_RATE, channels: Int = WavFormat.CHANNELS): ByteArray {
        require(length in 0..samples.size) { "length out of range" }
        val dataBytes = length * 2
        val out = ByteBuffer.allocate(WavFormat.HEADER_BYTES + dataBytes).order(ByteOrder.LITTLE_ENDIAN)
        out.put("RIFF".toByteArray(Charsets.US_ASCII))
        out.putInt(36 + dataBytes)
        out.put("WAVE".toByteArray(Charsets.US_ASCII))
        out.put("fmt ".toByteArray(Charsets.US_ASCII))
        out.putInt(16) // PCM fmt chunk size
        out.putShort(1) // PCM
        out.putShort(channels.toShort())
        out.putInt(sampleRate)
        out.putInt(sampleRate * channels * 2) // byte rate
        out.putShort((channels * 2).toShort()) // block align
        out.putShort(WavFormat.BITS.toShort())
        out.put("data".toByteArray(Charsets.US_ASCII))
        out.putInt(dataBytes)
        for (i in 0 until length) out.putShort(samples[i])
        return out.array()
    }
}

object PcmResampler {
    /**
     * Linear-interpolation resampler for mono PCM16. Good enough for speech going to a recogniser (this only runs as a
     * fallback when a device refuses to open the microphone at 16 kHz). Returns [input] untouched when the rates match.
     */
    fun resample(input: ShortArray, length: Int = input.size, fromRate: Int, toRate: Int): ShortArray {
        require(fromRate > 0 && toRate > 0) { "rates must be positive" }
        require(length in 0..input.size) { "length out of range" }
        if (fromRate == toRate) return if (length == input.size) input else input.copyOf(length)
        if (length == 0) return ShortArray(0)
        val outLen = ((length.toLong() * toRate) / fromRate).toInt().coerceAtLeast(1)
        val out = ShortArray(outLen)
        val step = fromRate.toDouble() / toRate
        for (i in 0 until outLen) {
            val pos = i * step
            val i0 = pos.toInt().coerceAtMost(length - 1)
            val i1 = (i0 + 1).coerceAtMost(length - 1)
            val frac = pos - i0
            out[i] = (input[i0] + (input[i1] - input[i0]) * frac).toInt().coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt()).toShort()
        }
        return out
    }
}

/**
 * In-memory PCM accumulator that enforces the recording time limit. [sampleRate] is the rate the microphone really
 * delivers; [toWav] resamples to 16 kHz when it differs. The duration is derived from the sample count, so a paused
 * recording does not advance it and there is no wall-clock drift.
 */
class PcmRecording(val sampleRate: Int = WavFormat.SAMPLE_RATE, val maxDurationMs: Long = WavFormat.MAX_DURATION_MS) {
    private var data = ShortArray(sampleRate * 5)
    var sampleCount: Int = 0
        private set
    private var peak = 0

    val maxSamples: Int = (maxDurationMs * sampleRate / 1000).toInt()
    val durationMs: Long get() = sampleCount * 1000L / sampleRate
    val isFull: Boolean get() = sampleCount >= maxSamples
    /** True when every sample is exactly zero: the OS is feeding silence (microphone muted or held by another app). */
    val isDigitalSilence: Boolean get() = sampleCount > 0 && peak == 0

    /** Appends up to [length] samples of [src] without exceeding the limit. Returns how many were kept. */
    fun append(src: ShortArray, length: Int = src.size): Int {
        val room = maxSamples - sampleCount
        val take = minOf(length, room).coerceAtLeast(0)
        if (take == 0) return 0
        if (sampleCount + take > data.size) data = data.copyOf(minOf(maxSamples, maxOf(data.size * 2, sampleCount + take)))
        System.arraycopy(src, 0, data, sampleCount, take)
        for (i in 0 until take) peak = maxOf(peak, abs(src[i].toInt()))
        sampleCount += take
        return take
    }

    fun toWav(): ByteArray {
        if (sampleRate == WavFormat.SAMPLE_RATE) return WavEncoder.encode(data, sampleCount)
        val resampled = PcmResampler.resample(data, sampleCount, sampleRate, WavFormat.SAMPLE_RATE)
        return WavEncoder.encode(resampled)
    }
}

/** What the recorder hands over when it stops. [wav] is ready to upload as `intake.wav`. */
class RecordedAudio(val wav: ByteArray, val durationMs: Long) {
    override fun equals(other: Any?) = other is RecordedAudio && durationMs == other.durationMs && wav.contentEquals(other.wav)
    override fun hashCode() = 31 * wav.contentHashCode() + durationMs.hashCode()
}

/** Why a recording ended (the UI words the notice from this). */
enum class StopReason { User, TimeLimit, Interrupted, Lifecycle }

object AudioLevel {
    /** Anything shorter than this is a mis-tap, not a recording. */
    const val MIN_USEFUL_MS = 600L

    /**
     * RMS of the first [length] samples mapped to 0..1 (about -55 dBFS..-5 dBFS), with a fast attack and slow decay so
     * the bars rise with the voice and fall smoothly (same feel as [SpeechLogic.smoothRms]).
     */
    fun level(samples: ShortArray, length: Int = samples.size, previous: Float = 0f): Float {
        if (length <= 0) return (previous * 0.75f).coerceIn(0f, 1f)
        var sum = 0.0
        for (i in 0 until length) { val v = samples[i] / 32768.0; sum += v * v }
        val rms = sqrt(sum / length)
        val db = if (rms <= 1e-9) -120.0 else 20 * log10(rms)
        val target = ((db + 55.0) / 50.0).coerceIn(0.0, 1.0).toFloat()
        val k = if (target > previous) 0.6f else 0.25f
        return (previous + (target - previous) * k).coerceIn(0f, 1f)
    }
}

/** Whether a finished recording is worth uploading. */
enum class RecordingQuality { Ok, TooShort, Silent }

object RecordingAssessment {
    fun assess(durationMs: Long, digitalSilence: Boolean): RecordingQuality = when {
        durationMs < AudioLevel.MIN_USEFUL_MS -> RecordingQuality.TooShort
        digitalSilence -> RecordingQuality.Silent
        else -> RecordingQuality.Ok
    }
}
