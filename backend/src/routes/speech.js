// Speech: POST /ai/transcribe (multipart), GET /ai/speech/config, PUT /ai/speech/consent
// (docs/multilingual-voice/01-CONTRACT.md). The heavy lifting is in src/stt/service.js.
import { z } from 'zod';
import { fail, parse } from '../http/errors.js';

const consentSchema = z.object({
  granted: z.boolean({ required_error: 'Required', invalid_type_error: 'Required' }),
  version: z.string({ required_error: 'Required', invalid_type_error: 'Required' }).trim().min(1, 'Required').max(32),
});

const tooLarge = (mb) => fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { audio: `The recording is too large (limit ${mb} MB).` } });

export default async function speechRoutes(app, { stt }) {
  const auth = { preHandler: app.authenticate };

  app.get('/ai/speech/config', auth, async (req) => stt.config(req.auth));

  app.put('/ai/speech/consent', auth, async (req) => stt.setConsent(req.auth, parse(consentSchema, req.body)));

  app.post('/ai/transcribe', auth, async (req) => {
    req.auth.requireOrg();
    const maxBytes = stt.cfg.maxUploadBytes;
    const fields = {};
    let audio;
    if (req.isMultipart()) {
      try {
        for await (const part of req.parts({ limits: { fileSize: maxBytes } })) {
          if (part.type === 'file') {
            if (part.fieldname !== 'audio') {
              part.file.resume();
              continue;
            }
            const chunks = [];
            for await (const chunk of part.file) chunks.push(chunk);
            if (part.file.truncated) tooLarge(Math.round(maxBytes / 1048576));
            audio = Buffer.concat(chunks);
          } else {
            fields[part.fieldname] = part.value;
          }
        }
      } catch (error) {
        if (error?.code === 'FST_REQ_FILE_TOO_LARGE' || error?.code === 'FST_FILES_LIMIT' || error?.code === 'FST_PARTS_LIMIT') tooLarge(Math.round(maxBytes / 1048576));
        throw error;
      }
    } else {
      Object.assign(fields, req.body ?? {});
    }
    return stt.handle(req.auth, {
      audio,
      language: typeof fields.language === 'string' ? fields.language : undefined,
      client: ['web', 'android'].includes(fields.client) ? fields.client : 'unknown',
      durationMs: Number(fields.durationMs),
      hint: typeof fields.transcriptHint === 'string' ? fields.transcriptHint : undefined,
      log: req.log,
    });
  });
}
