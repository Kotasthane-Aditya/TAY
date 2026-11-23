// Audio validation for POST /ai/transcribe. Pure functions over a Buffer: nothing is written to disk, so there is no
// temporary file to clean up (the audio only ever lives in memory for the duration of the request).
//
//  * WAV (the format both clients upload) is parsed strictly: PCM, 16-bit, real duration from the data chunk, plus a
//    cheap energy analysis (voiced seconds, digital silence) so empty recordings are rejected without a paid call.
//  * Other containers (webm, ogg, mp4/m4a, mp3, flac, aac) are only sniffed by magic bytes; their duration cannot be
//    verified here, so the byte cap and the provider are the only limits.

const ascii = (buf, from, to) => buf.toString('latin1', from, to);

/** Detect the container from magic bytes. Returns { kind, mime } or null. */
export function sniffAudio(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (ascii(buf, 0, 4) === 'RIFF' && ascii(buf, 8, 12) === 'WAVE') return { kind: 'wav', mime: 'audio/wav' };
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return { kind: 'webm', mime: 'audio/webm' };
  if (ascii(buf, 0, 4) === 'OggS') return { kind: 'ogg', mime: 'audio/ogg' };
  if (ascii(buf, 4, 8) === 'ftyp') return { kind: 'mp4', mime: 'audio/m4a' };
  if (ascii(buf, 0, 4) === 'fLaC') return { kind: 'flac', mime: 'audio/flac' };
  if (ascii(buf, 0, 3) === 'ID3') return { kind: 'mp3', mime: 'audio/mp3' };
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) {
    // ADTS AAC has layer bits 00; MPEG audio (mp3) has a non-zero layer.
    return (buf[1] & 0x06) === 0 ? { kind: 'aac', mime: 'audio/aac' } : { kind: 'mp3', mime: 'audio/mp3' };
  }
  return null;
}

export class AudioError extends Error {
  constructor(message, code = 'invalid') {
    super(message);
    this.code = code;
  }
}

/** Parse a RIFF/WAVE buffer. Throws AudioError for anything that is not 16-bit PCM. */
export function parseWav(buf) {
  if (buf.length < 44) throw new AudioError('The recording is too short or damaged.', 'corrupt');
  let pos = 12;
  let fmt = null;
  let data = null;
  while (pos + 8 <= buf.length) {
    const id = ascii(buf, pos, pos + 4);
    let size = buf.readUInt32LE(pos + 4);
    const bodyStart = pos + 8;
    if (id === 'data') {
      // Streaming writers leave 0 or 0xFFFFFFFF here: use what is actually present.
      if (size === 0 || size === 0xffffffff || bodyStart + size > buf.length) size = buf.length - bodyStart;
      data = { start: bodyStart, length: size };
      break;
    }
    if (id === 'fmt ') {
      if (size < 16 || bodyStart + 16 > buf.length) throw new AudioError('The recording is damaged.', 'corrupt');
      fmt = {
        format: buf.readUInt16LE(bodyStart),
        channels: buf.readUInt16LE(bodyStart + 2),
        sampleRate: buf.readUInt32LE(bodyStart + 4),
        bits: buf.readUInt16LE(bodyStart + 14),
      };
    }
    pos = bodyStart + size + (size % 2); // chunks are word aligned
  }
  if (!fmt || !data) throw new AudioError('The recording is damaged.', 'corrupt');
  if (fmt.format !== 1 || fmt.bits !== 16) throw new AudioError('Unsupported WAV encoding (use 16-bit PCM).', 'unsupported');
  if (fmt.channels < 1 || fmt.channels > 2) throw new AudioError('Unsupported number of audio channels.', 'unsupported');
  if (fmt.sampleRate < 8000 || fmt.sampleRate > 48000) throw new AudioError('Unsupported sample rate.', 'unsupported');
  const frameBytes = fmt.channels * 2;
  const frames = Math.floor(data.length / frameBytes);
  return { ...fmt, dataStart: data.start, frames, durationSec: frames / fmt.sampleRate };
}

/**
 * Energy analysis over 20 ms frames of the first channel.
 * voicedSec: time above a conservative energy threshold. silent: nothing above the digital-silence floor.
 * Thresholds are deliberately low (-48 dBFS) so quiet speakers are never rejected; this only catches empty recordings.
 */
export function analyseWav(buf, wav) {
  const frameLen = Math.max(1, Math.round(wav.sampleRate * 0.02));
  const step = wav.channels * 2;
  let voicedFrames = 0;
  let totalFrames = 0;
  let maxRms = 0;
  for (let f = 0; f + frameLen <= wav.frames; f += frameLen) {
    let sum = 0;
    const base = wav.dataStart + f * step;
    for (let i = 0; i < frameLen; i++) {
      const s = buf.readInt16LE(base + i * step);
      sum += s * s;
    }
    const rms = Math.sqrt(sum / frameLen);
    if (rms > maxRms) maxRms = rms;
    if (rms > 120) voicedFrames++;
    totalFrames++;
  }
  const voicedSec = (voicedFrames * frameLen) / wav.sampleRate;
  return { voicedSec, maxRms, silent: maxRms < 80 || voicedSec < 0.15, frames: totalFrames };
}

/**
 * Validate an upload. Returns { kind, mime, durationSec|null, voicedSec|null, bytes } or throws AudioError whose
 * message is safe to show to the user.
 */
export function inspectAudio(buf, { maxBytes, maxDurationSec, minDurationSec = 0.3, toleranceSec = 2 }) {
  if (!buf || buf.length === 0) throw new AudioError('The recording is empty. Record again or type the task instead.', 'empty');
  if (buf.length > maxBytes) throw new AudioError(`The recording is too large (limit ${Math.round(maxBytes / 1048576)} MB).`, 'too_large');
  const sniffed = sniffAudio(buf);
  if (!sniffed) throw new AudioError('This audio format is not supported. Record again or type the task instead.', 'unsupported');
  if (sniffed.kind !== 'wav') return { ...sniffed, durationSec: null, voicedSec: null, bytes: buf.length };
  const wav = parseWav(buf);
  if (wav.durationSec < minDurationSec) throw new AudioError('The recording is too short. Hold the microphone a little longer.', 'too_short');
  if (wav.durationSec > maxDurationSec + toleranceSec) throw new AudioError(`The recording is too long (limit ${maxDurationSec} seconds). Record a shorter task.`, 'too_long');
  const a = analyseWav(buf, wav);
  if (a.silent) throw new AudioError('We could not hear any speech. Check the microphone and try again, or type the task instead.', 'no_speech');
  return { ...sniffed, durationSec: wav.durationSec, voicedSec: a.voicedSec, bytes: buf.length };
}
