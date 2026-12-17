// The disclosure shown (by both clients) before audio is sent to Google. Single source of truth and versioned: change
// the text => bump the version => everybody is asked again.
export const SPEECH_CONSENT_VERSION = '2026-12-v2';

export const SPEECH_DISCLOSURE = {
  title: 'Allow voice transcription?',
  body:
    'To understand Indian regional languages and code-mixed speech, tay.co.in can send the voice recording you make to the configured speech provider, which turns it into text. Without this, voice input only works on your device and in one language at a time.',
  bullets: [
    'Only the recording you make is sent, and only when you stop recording.',
    'tay.co.in does not store the recording. It is deleted from our server as soon as the text comes back.',
    'The configured provider processes the audio under its API terms.',
    'You can turn this off at any time in Settings, or simply type instead.',
  ],
};
