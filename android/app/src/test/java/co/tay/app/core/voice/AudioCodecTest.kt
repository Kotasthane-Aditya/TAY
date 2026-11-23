package co.tay.app.core.voice

import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class AudioCodecTest {
    private fun le(bytes: ByteArray) = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
    private fun ascii(bytes: ByteArray, from: Int, len: Int) = String(bytes, from, len, Charsets.US_ASCII)

    // ---------------------------------------------------------------- WAV encoder

    @Test fun `wav header is a canonical 16 kHz mono PCM16 RIFF`() {
        val samples = shortArrayOf(0, 1, -1, 32767, -32768)
        val wav = WavEncoder.encode(samples)
        assertEquals(44 + samples.size * 2, wav.size)
        val b = le(wav)
        assertEquals("RIFF", ascii(wav, 0, 4))
        assertEquals(36 + samples.size * 2, b.getInt(4))
        assertEquals("WAVE", ascii(wav, 8, 4))
        assertEquals("fmt ", ascii(wav, 12, 4))
        assertEquals(16, b.getInt(16))
        assertEquals(1, b.getShort(20).toInt())      // PCM
        assertEquals(1, b.getShort(22).toInt())      // mono
        assertEquals(16_000, b.getInt(24))
        assertEquals(32_000, b.getInt(28))           // byte rate
        assertEquals(2, b.getShort(32).toInt())      // block align
        assertEquals(16, b.getShort(34).toInt())
        assertEquals("data", ascii(wav, 36, 4))
        assertEquals(samples.size * 2, b.getInt(40))
    }

    @Test fun `samples are little endian and survive the round trip`() {
        val samples = shortArrayOf(0x0102, -2, 32767, -32768, 0)
        val wav = WavEncoder.encode(samples)
        assertEquals(0x02, wav[44].toInt()); assertEquals(0x01, wav[45].toInt())
        val b = le(wav)
        samples.forEachIndexed { i, s -> assertEquals(s, b.getShort(44 + i * 2)) }
    }

    @Test fun `length limits how many samples are written and empty audio is a valid header`() {
        val wav = WavEncoder.encode(ShortArray(100) { 7 }, length = 10)
        assertEquals(44 + 20, wav.size)
        assertEquals(20, le(wav).getInt(40))
        val empty = WavEncoder.encode(ShortArray(0))
        assertEquals(44, empty.size)
        assertEquals(0, le(empty).getInt(40))
    }

    @Test fun `120 seconds is 3,84 MB of pcm and well under the 10 MB server cap`() {
        val wav = WavEncoder.encode(ShortArray(120 * 16_000))
        assertEquals(3_840_044, wav.size)
        assertTrue(wav.size < 10 * 1024 * 1024)
        assertEquals(WavFormat.BYTES_PER_MS * 120_000, wav.size - 44)
    }

    // ---------------------------------------------------------------- resampler

    @Test fun `same rate returns the input untouched`() {
        val input = shortArrayOf(1, 2, 3)
        assertSame(input, PcmResampler.resample(input, fromRate = 16_000, toRate = 16_000))
    }

    @Test fun `downsampling 48k to 16k keeps one third of the samples`() {
        val out = PcmResampler.resample(ShortArray(4_800) { 1000 }, fromRate = 48_000, toRate = 16_000)
        assertEquals(1_600, out.size)
        assertTrue(out.all { it.toInt() == 1000 })
    }

    @Test fun `44_1k to 16k has the right duration`() {
        val out = PcmResampler.resample(ShortArray(44_100), fromRate = 44_100, toRate = 16_000)
        assertEquals(16_000, out.size)
    }

    @Test fun `upsampling interpolates linearly`() {
        val out = PcmResampler.resample(shortArrayOf(0, 100, 200), fromRate = 8_000, toRate = 16_000)
        assertEquals(6, out.size)
        assertEquals(0, out[0].toInt()); assertEquals(50, out[1].toInt()); assertEquals(100, out[2].toInt()); assertEquals(150, out[3].toInt())
    }

    @Test fun `resampling never overflows or reads past the end`() {
        val loud = ShortArray(1000) { if (it % 2 == 0) Short.MAX_VALUE else Short.MIN_VALUE }
        val out = PcmResampler.resample(loud, fromRate = 48_000, toRate = 16_000)
        assertEquals(333, out.size)
        assertEquals(0, PcmResampler.resample(ShortArray(0), fromRate = 48_000, toRate = 16_000).size)
        assertEquals(10, PcmResampler.resample(ShortArray(50), length = 30, fromRate = 48_000, toRate = 16_000).size)
    }

    // ---------------------------------------------------------------- time limit / buffer

    @Test fun `duration comes from the sample count`() {
        val r = PcmRecording()
        r.append(ShortArray(8_000))
        assertEquals(500L, r.durationMs)
        assertFalse(r.isFull)
    }

    @Test fun `recording stops accepting audio at the limit and truncates the last chunk`() {
        val r = PcmRecording(maxDurationMs = 1_000) // 16 000 samples
        assertEquals(1_600, r.append(ShortArray(1_600)))
        repeat(8) { assertEquals(1_600, r.append(ShortArray(1_600))) }   // 14 400 so far
        val kept = r.append(ShortArray(1_600))                           // only 1 600 fit (16 000 total)
        assertEquals(1_600, kept)
        assertTrue(r.isFull)
        assertEquals(1_000L, r.durationMs)
        assertEquals(0, r.append(ShortArray(1_600)))                     // nothing after the limit
        assertEquals(16_000, r.sampleCount)
        // a chunk that straddles the limit is cut
        val r2 = PcmRecording(maxDurationMs = 1_000)
        r2.append(ShortArray(15_000))
        assertEquals(1_000, r2.append(ShortArray(1_600)))
        assertTrue(r2.isFull)
    }

    @Test fun `the default limit is 120 seconds and the wav stays within the server cap`() {
        val r = PcmRecording()
        assertEquals(120 * 16_000, r.maxSamples)
        var guard = 0
        while (!r.isFull && guard++ < 2_000) r.append(ShortArray(16_000))
        assertTrue(r.isFull)
        assertEquals(120_000L, r.durationMs)
        assertEquals(3_840_044, r.toWav().size)
    }

    @Test fun `buffer grows past its initial capacity without losing samples`() {
        val r = PcmRecording()
        val chunk = ShortArray(40_000) { (it % 100).toShort() }
        r.append(chunk); r.append(chunk); r.append(chunk)   // initial capacity is 5 s = 80 000 samples
        val wav = r.toWav()
        assertEquals(44 + 240_000, wav.size)
        val b = le(wav)
        assertEquals(chunk[39_999], b.getShort(44 + 39_999 * 2))
        assertEquals(chunk[5], b.getShort(44 + (80_000 + 5) * 2))
    }

    @Test fun `a recording made at 48k is resampled to a 16k wav of the same duration`() {
        val r = PcmRecording(sampleRate = 48_000)
        r.append(ShortArray(48_000) { 500 })       // exactly one second
        assertEquals(1_000L, r.durationMs)
        val wav = r.toWav()
        val b = le(wav)
        assertEquals(16_000, b.getInt(24))
        assertEquals(16_000 * 2, b.getInt(40))
    }

    @Test fun `the limit counts source samples at a non 16k rate too`() {
        val r = PcmRecording(sampleRate = 48_000, maxDurationMs = 2_000)
        assertEquals(96_000, r.maxSamples)
        r.append(ShortArray(100_000))
        assertTrue(r.isFull)
        assertEquals(2_000L, r.durationMs)
    }

    @Test fun `pure digital silence is detected but quiet audio is not`() {
        val silent = PcmRecording().apply { append(ShortArray(16_000)) }
        assertTrue(silent.isDigitalSilence)
        val quiet = PcmRecording().apply { append(ShortArray(16_000).also { it[3] = 1 }) }
        assertFalse(quiet.isDigitalSilence)
        assertFalse(PcmRecording().isDigitalSilence)
    }

    @Test fun `assessment rejects mis-taps and silence, accepts speech`() {
        assertEquals(RecordingQuality.TooShort, RecordingAssessment.assess(100, digitalSilence = false))
        assertEquals(RecordingQuality.TooShort, RecordingAssessment.assess(0, digitalSilence = true))
        assertEquals(RecordingQuality.Silent, RecordingAssessment.assess(5_000, digitalSilence = true))
        assertEquals(RecordingQuality.Ok, RecordingAssessment.assess(5_000, digitalSilence = false))
    }

    // ---------------------------------------------------------------- level meter

    @Test fun `level is zero for silence, rises with volume and stays within 0 to 1`() {
        assertEquals(0f, AudioLevel.level(ShortArray(1600)), 0.0001f)
        val quiet = AudioLevel.level(ShortArray(1600) { (if (it % 2 == 0) 300 else -300).toShort() })
        val loud = AudioLevel.level(ShortArray(1600) { (if (it % 2 == 0) 20000 else -20000).toShort() })
        assertTrue(loud > quiet)
        assertTrue(quiet > 0f)
        assertTrue(loud <= 1f)
    }

    @Test fun `level decays slowly after the voice stops`() {
        val after = AudioLevel.level(ShortArray(1600), previous = 1f)
        assertTrue(after in 0.5f..0.99f)
        val empty = AudioLevel.level(ShortArray(0), 0, previous = 0.8f)
        assertTrue(empty < 0.8f)
    }

    @Test fun `recorded audio compares by content`() {
        assertEquals(RecordedAudio(byteArrayOf(1, 2), 5), RecordedAudio(byteArrayOf(1, 2), 5))
        assertArrayEquals(byteArrayOf(1, 2), RecordedAudio(byteArrayOf(1, 2), 5).wav)
    }
}
