import { createReadStream, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { SarvamAIClient } from 'sarvamai';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '..', '.env') });

const apiKey = process.env.SARVAM_API_KEY?.trim();
if (!apiKey) {
  console.error('SARVAM_API_KEY is empty. Add your rotated key to backend/.env and run this command again.');
  process.exitCode = 1;
} else {
  const audioPath = process.argv[2] ? path.resolve(process.argv[2]) : '';
  if (!audioPath || !existsSync(audioPath)) {
    console.error('Usage: npm run sarvam:smoke -- <path-to-audio-file-under-30-seconds>');
    process.exitCode = 1;
  } else {
    try {
      const client = new SarvamAIClient({ apiSubscriptionKey: apiKey, timeoutInSeconds: 60, maxRetries: 1 });
      const response = await client.speechToText.transcribe({
        file: createReadStream(audioPath),
        model: process.env.SARVAM_STT_MODEL || 'saaras:v4',
        mode: 'codemix',
      });
      console.log(response.transcript ?? response);
    } catch (error) {
      const status = Number.isInteger(error?.statusCode) ? ` (HTTP ${error.statusCode})` : '';
      console.error(`Sarvam transcription failed${status}. Check the key, account credits, audio format and network.`);
      process.exitCode = 1;
    }
  }
}
