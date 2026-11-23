import test from 'node:test'
import assert from 'node:assert/strict'
import { TARGET_SAMPLE_RATE, blobToWav, encodeWav16kMono, mixToMono, resample } from './wav.ts'

const view = (u8: Uint8Array) => new DataView(u8.buffer, u8.byteOffset, u8.byteLength)
const tag = (u8: Uint8Array, off: number) => String.fromCharCode(...u8.slice(off, off + 4))

function sine(freq: number, rate: number, seconds: number, amp = 0.5) {
  const out = new Float32Array(Math.round(rate * seconds))
  for (let i = 0; i < out.length; i++) out[i] = amp * Math.sin((2 * Math.PI * freq * i) / rate)
  return out
}

test('header is a canonical 16 kHz mono 16-bit PCM WAV', () => {
  const wav = encodeWav16kMono(sine(440, 16000, 1), 16000)
  const v = view(wav)
  assert.equal(tag(wav, 0), 'RIFF')
  assert.equal(tag(wav, 8), 'WAVE')
  assert.equal(tag(wav, 12), 'fmt ')
  assert.equal(tag(wav, 36), 'data')
  assert.equal(v.getUint32(16, true), 16)
  assert.equal(v.getUint16(20, true), 1) // PCM
  assert.equal(v.getUint16(22, true), 1) // mono
  assert.equal(v.getUint32(24, true), 16000)
  assert.equal(v.getUint32(28, true), 32000)
  assert.equal(v.getUint16(32, true), 2)
  assert.equal(v.getUint16(34, true), 16)
  assert.equal(v.getUint32(40, true), 32000)
  assert.equal(v.getUint32(4, true), wav.length - 8)
  assert.equal(wav.length, 44 + 32000)
})

test('120 s at 16 kHz is 3.84 MB (contract §2)', () => {
  const wav = encodeWav16kMono(new Float32Array(16000 * 120), 16000)
  assert.equal(wav.length, 44 + 3_840_000)
})

test('length after resampling 48 kHz and 44.1 kHz', () => {
  assert.equal(encodeWav16kMono(new Float32Array(48000 * 2), 48000).length, 44 + 2 * 16000 * 2)
  const w441 = encodeWav16kMono(new Float32Array(44100), 44100)
  const samples = (w441.length - 44) / 2
  assert.ok(Math.abs(samples - 16000) <= 1, `got ${samples}`)
  assert.equal(view(w441).getUint32(40, true), w441.length - 44)
})

test('sample values, clipping and non-finite input', () => {
  const wav = encodeWav16kMono(Float32Array.from([0, 0.5, -0.5, 1, -1, 2, -3, NaN, Infinity]), 16000)
  const v = view(wav)
  const s = (i: number) => v.getInt16(44 + i * 2, true)
  assert.equal(s(0), 0)
  assert.equal(s(1), Math.round(0.5 * 0x7fff))
  assert.equal(s(2), Math.round(-0.5 * 0x8000))
  assert.equal(s(3), 32767)
  assert.equal(s(4), -32768)
  assert.equal(s(5), 32767) // clipped, not wrapped
  assert.equal(s(6), -32768)
  assert.equal(s(7), 0)
  assert.equal(s(8), 0)
})

test('empty input gives a valid header-only WAV', () => {
  const wav = encodeWav16kMono(new Float32Array(0), 48000)
  assert.equal(wav.length, 44)
  assert.equal(view(wav).getUint32(40, true), 0)
})

test('invalid sample rate throws', () => {
  assert.throws(() => encodeWav16kMono(new Float32Array(10), 0), RangeError)
  assert.throws(() => encodeWav16kMono(new Float32Array(10), NaN), RangeError)
})

test('downsampling preserves a low-frequency tone and its amplitude', () => {
  const out = resample(sine(440, 48000, 1, 0.5), 48000, TARGET_SAMPLE_RATE)
  assert.equal(out.length, 16000)
  let peak = 0
  for (let i = 100; i < out.length - 100; i++) peak = Math.max(peak, Math.abs(out[i]))
  assert.ok(peak > 0.45 && peak <= 0.51, `peak ${peak}`)
  // Zero crossings ~ 2 * 440 per second.
  let crossings = 0
  for (let i = 1; i < out.length; i++) if (out[i - 1] < 0 !== out[i] < 0) crossings++
  assert.ok(Math.abs(crossings - 880) <= 4, `crossings ${crossings}`)
})

test('averaging attenuates content above the new Nyquist (anti-aliasing)', () => {
  const out = resample(sine(15000, 48000, 0.5, 0.8), 48000, TARGET_SAMPLE_RATE)
  let peak = 0
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]))
  assert.ok(peak < 0.5, `aliased peak ${peak}`)
})

test('constant signal stays constant through down- and up-sampling', () => {
  for (const rate of [44100, 48000, 8000, 22050]) {
    const out = resample(new Float32Array(rate).fill(0.25), rate, 16000)
    for (let i = 0; i < out.length - 1; i++) assert.ok(Math.abs(out[i] - 0.25) < 1e-6, `${rate}@${i}`)
  }
})

test('upsampling interpolates linearly', () => {
  const out = resample(Float32Array.from([0, 1]), 8000, 16000)
  assert.equal(out.length, 4)
  assert.deepEqual(Array.from(out), [0, 0.5, 1, 1])
})

test('mixToMono averages channels', () => {
  assert.deepEqual(Array.from(mixToMono([Float32Array.from([1, 0]), Float32Array.from([0, 1])])), [0.5, 0.5])
  assert.equal(mixToMono([]).length, 0)
  const single = Float32Array.from([0.1])
  assert.equal(mixToMono([single]), single)
})

test('blobToWav falls back to the original blob when there is no AudioContext', async () => {
  const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/webm' })
  assert.equal(await blobToWav(blob), blob)
})

test('blobToWav falls back when decoding throws, and closes the context', async () => {
  const g = globalThis as Record<string, unknown>
  let closed = false
  g.AudioContext = class {
    state = 'running'
    decodeAudioData() {
      return Promise.reject(new Error('EncodingError'))
    }
    close() {
      closed = true
      return Promise.resolve()
    }
  }
  try {
    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/webm' })
    assert.equal(await blobToWav(blob), blob)
    assert.equal(closed, true)
  } finally {
    delete g.AudioContext
  }
})

test('blobToWav encodes via decodeAudioData (no OfflineAudioContext => pure resampler)', async () => {
  const g = globalThis as Record<string, unknown>
  const left = sine(440, 48000, 1)
  const right = new Float32Array(left.length)
  g.AudioContext = class {
    state = 'running'
    decodeAudioData() {
      return Promise.resolve({ length: left.length, duration: 1, sampleRate: 48000, numberOfChannels: 2, getChannelData: (c: number) => (c === 0 ? left : right) })
    }
    close() {
      return Promise.resolve()
    }
  }
  try {
    const out = await blobToWav(new Blob([new Uint8Array([1])], { type: 'audio/webm' }))
    assert.equal(out.type, 'audio/wav')
    assert.equal(out.size, 44 + 16000 * 2)
  } finally {
    delete g.AudioContext
  }
})
