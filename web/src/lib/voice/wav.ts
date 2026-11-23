// Audio → 16 kHz mono 16-bit PCM WAV (contract §2).
// The encoder/resampler are pure (testable under `node --test`); `blobToWav` is the thin browser wrapper.

export const TARGET_SAMPLE_RATE = 16000

/** Averages multiple channels into one. */
export function mixToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0)
  if (channels.length === 1) return channels[0]
  const n = Math.min(...channels.map((c) => c.length))
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let sum = 0
    for (const c of channels) sum += c[i]
    out[i] = sum / channels.length
  }
  return out
}

/**
 * Resamples mono float PCM to `toRate`. Downsampling averages every source sample that falls in an output sample's
 * window (a box filter, which also limits aliasing); upsampling interpolates linearly.
 */
export function resample(samples: Float32Array, fromRate: number, toRate: number = TARGET_SAMPLE_RATE): Float32Array {
  if (!(fromRate > 0) || !Number.isFinite(fromRate)) throw new RangeError(`Invalid sample rate: ${fromRate}`)
  if (fromRate === toRate) return samples
  const outLen = Math.floor((samples.length * toRate) / fromRate)
  const out = new Float32Array(outLen)
  const ratio = fromRate / toRate
  if (ratio > 1) {
    for (let i = 0; i < outLen; i++) {
      const start = i * ratio
      const end = Math.min((i + 1) * ratio, samples.length)
      let sum = 0
      let weight = 0
      for (let j = Math.floor(start); j < end; j++) {
        // Fractional coverage of the first/last source sample in the window.
        const w = Math.min(j + 1, end) - Math.max(j, start)
        if (w <= 0) continue
        sum += samples[j] * w
        weight += w
      }
      out[i] = weight > 0 ? sum / weight : 0
    }
  } else {
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio
      const j = Math.floor(pos)
      const frac = pos - j
      const a = samples[j]
      const b = j + 1 < samples.length ? samples[j + 1] : a
      out[i] = a + (b - a) * frac
    }
  }
  return out
}

function floatToInt16(x: number): number {
  if (!Number.isFinite(x)) return 0
  const c = x > 1 ? 1 : x < -1 ? -1 : x
  return Math.round(c < 0 ? c * 0x8000 : c * 0x7fff)
}

/** Builds a canonical 44-byte-header RIFF/WAVE (PCM, mono, 16-bit) from mono samples at `sampleRate`, resampled to 16 kHz. */
export function encodeWav16kMono(samples: Float32Array, sampleRate: number): Uint8Array {
  const pcm = resample(samples, sampleRate, TARGET_SAMPLE_RATE)
  const dataBytes = pcm.length * 2
  const buf = new ArrayBuffer(44 + dataBytes)
  const v = new DataView(buf)
  const ascii = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i))
  }
  ascii(0, 'RIFF')
  v.setUint32(4, 36 + dataBytes, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  v.setUint32(16, 16, true) // fmt chunk size
  v.setUint16(20, 1, true) // PCM
  v.setUint16(22, 1, true) // mono
  v.setUint32(24, TARGET_SAMPLE_RATE, true)
  v.setUint32(28, TARGET_SAMPLE_RATE * 2, true) // byte rate
  v.setUint16(32, 2, true) // block align
  v.setUint16(34, 16, true) // bits per sample
  ascii(36, 'data')
  v.setUint32(40, dataBytes, true)
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, floatToInt16(pcm[i]), true)
  return new Uint8Array(buf)
}

// ---------- Browser wrapper ----------

type AudioCtor = typeof AudioContext

function audioCtor(): AudioCtor | undefined {
  const g = globalThis as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor }
  return g.AudioContext ?? g.webkitAudioContext
}

/** Resamples a decoded buffer to 16 kHz mono with the browser's own (low-pass filtered) resampler, or null if unavailable. */
async function offlineResample(buffer: AudioBuffer): Promise<Float32Array | null> {
  const Offline = (globalThis as { OfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext
  if (!Offline || buffer.duration <= 0) return null
  try {
    const length = Math.max(1, Math.ceil(buffer.duration * TARGET_SAMPLE_RATE))
    const ctx = new Offline(1, length, TARGET_SAMPLE_RATE)
    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.connect(ctx.destination)
    src.start()
    const rendered = await ctx.startRendering()
    return rendered.getChannelData(0)
  } catch {
    return null
  }
}

/**
 * Decodes a recorded blob (usually webm/opus) and re-encodes it as 16 kHz mono 16-bit WAV.
 * On ANY failure (no AudioContext, Safari can't decode webm, empty audio, ...) it returns the original blob so the
 * caller can still upload it; check `result.type === 'audio/wav'` to know which one you got.
 */
export async function blobToWav(blob: Blob): Promise<Blob> {
  const AC = audioCtor()
  if (!AC || blob.size === 0) return blob
  let ctx: AudioContext | undefined
  try {
    ctx = new AC()
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer())
    if (decoded.length === 0) return blob
    let mono = await offlineResample(decoded)
    let rate = TARGET_SAMPLE_RATE
    if (!mono) {
      const channels: Float32Array[] = []
      for (let c = 0; c < decoded.numberOfChannels; c++) channels.push(decoded.getChannelData(c))
      mono = mixToMono(channels)
      rate = decoded.sampleRate
    }
    if (mono.length === 0) return blob
    const wav = encodeWav16kMono(mono, rate)
    return new Blob([wav as BlobPart], { type: 'audio/wav' })
  } catch {
    return blob
  } finally {
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {})
  }
}
