// Tiny WAV helpers for the evaluation tooling (PCM16 mono).
/** PCM16 mono at `rate` → 16 kHz mono WAV (linear resampling; only used for the PROVISIONAL synthetic clips). */
export function wav16(pcm, rate = 24000) {
  const target = 16000;
  const n = Math.floor(pcm.length / 2);
  const outLen = Math.floor((n * target) / rate);
  const out = Buffer.alloc(outLen * 2);
  for (let i = 0; i < outLen; i++) {
    const p = (i * rate) / target;
    const a = Math.floor(p);
    const f = p - a;
    const s0 = pcm.readInt16LE(a * 2);
    const s1 = pcm.readInt16LE(Math.min(a + 1, n - 1) * 2);
    out.writeInt16LE(Math.round(s0 + (s1 - s0) * f), i * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + out.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(target, 24); h.writeUInt32LE(target * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(out.length, 40);
  return Buffer.concat([h, out]);
}
