// AI intake (docs/04-API-SERVICE-CONTRACTS.md §10): transcribe, extract (tasks + expenses), polish-task,
// parse-expense, feedback. The provider is Gemini when configured, else the heuristic (see src/ai/provider.js).
import { z } from 'zod';
import { AiIntakeService } from '../ai/service.js';
import { fail, parse, validate } from '../http/errors.js';
import { isValidTimezone } from '../lib/timezone.js';

const EDITABLE_FIELDS = ['title', 'description', 'dueAt', 'categoryId', 'tags', 'priority', 'followUp', 'assigneeIds'];

const extractSchema = z.object({
  text: z.string().max(20000, 'Keep it under 20,000 characters'),
  language: z.string().trim().min(2).max(16).optional(),
  timezone: z.string().trim().max(64).optional(),
  referenceTime: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Use an ISO timestamp').optional(),
  source: z.enum(['voice', 'text']).default('text'),
  multi: z.boolean().default(true),
});

const commonSchema = {
  language: z.string().trim().min(2).max(16).optional(),
  timezone: z.string().trim().max(64).optional(),
  referenceTime: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Use an ISO timestamp').optional(),
};

const polishSchema = z.object({
  title: z.string({ required_error: 'Type a title first', invalid_type_error: 'Type a title first' }).trim().min(2, 'Type a title first').max(500, 'Use at most 500 characters'),
  description: z.string().trim().max(5000, 'Use at most 5,000 characters').nullish().transform((v) => v || undefined),
  ...commonSchema,
});

const parseExpenseSchema = z.object({
  text: z.string({ required_error: 'Say or type the expense', invalid_type_error: 'Say or type the expense' }).trim().min(2, 'Say or type the expense').max(2000, 'Keep it under 2,000 characters'),
  source: z.enum(['voice', 'text']).default('text'),
  ...commonSchema,
});

const feedbackSchema = z.object({
  extractionId: z.string().min(1, 'Required'),
  candidateId: z.string().min(1, 'Required').max(64),
  corrections: z.array(z.enum(EDITABLE_FIELDS)).max(EDITABLE_FIELDS.length).default([]),
  accepted: z.boolean(),
});

const AUDIO_TYPES = /^(audio\/|video\/webm|video\/mp4|application\/octet-stream)/i;

export default async function aiRoutes(app, { db, cipher, aiProvider }) {
  const service = new AiIntakeService({ db, cipher, provider: aiProvider, log: app.log });
  const auth = { preHandler: app.authenticate };

  /** Request timezone, else the user's, else the workspace's. */
  const tzFor = (b, a) => [b.timezone, a.user?.timezone, a.organization?.timezone, a.orgRow?.timezone].find((tz) => tz && isValidTimezone(tz)) ?? 'UTC';

  app.post('/ai/extract', auth, async (req) => {
    const text = typeof req.body?.text === 'string' ? req.body.text : '';
    validate({ text: text.trim().length < 3 && 'Say or type a bit more' });
    const b = parse(extractSchema, req.body);
    const a = req.auth;
    return service.extract(a, {
      text: b.text.trim(),
      language: b.language ?? a.user?.language ?? 'en-IN',
      timezone: tzFor(b, a),
      referenceTime: b.referenceTime ?? new Date().toISOString(),
      source: b.source,
      multi: b.multi,
    });
  });

  // "Improve with AI" on the structured task form.
  app.post('/ai/polish-task', auth, async (req) => {
    const b = parse(polishSchema, req.body);
    const a = req.auth;
    return service.polishTask(a, {
      title: b.title,
      description: b.description,
      language: b.language ?? a.user?.language ?? 'en-IN',
      timezone: tzFor(b, a),
      referenceTime: b.referenceTime ?? new Date().toISOString(),
    });
  });

  // Rough-book expense parsing ("I had an expense of 450 for a taxi"). Nothing is saved here.
  app.post('/ai/parse-expense', auth, async (req) => {
    const b = parse(parseExpenseSchema, req.body);
    const a = req.auth;
    return service.parseExpense(a, {
      text: b.text,
      language: b.language ?? a.user?.language ?? 'en-IN',
      timezone: tzFor(b, a),
      referenceTime: b.referenceTime ?? new Date().toISOString(),
      source: b.source,
    });
  });

  app.post('/ai/transcribe', auth, async (req) => {
    req.auth.requireOrg();
    const fields = {};
    let sawAudio = false;
    if (req.isMultipart()) {
      for await (const part of req.parts()) {
        if (part.type === 'file') {
          if (part.fieldname === 'audio') sawAudio = true;
          if (part.mimetype && !AUDIO_TYPES.test(part.mimetype)) {
            part.file.resume();
            fail(422, 'VALIDATION_FAILED', 'Unsupported audio format', { fields: { audio: 'Record again or type the task instead' } });
          }
          // No STT provider is configured: discard the audio bytes, never store them.
          for await (const chunk of part.file) void chunk;
        } else {
          fields[part.fieldname] = part.value;
        }
      }
    } else {
      Object.assign(fields, req.body ?? {});
    }
    const hint = typeof fields.transcriptHint === 'string' ? fields.transcriptHint.trim() : '';
    // Extension point: stream `audio` to an STT provider here (respect `language`, encrypt any stored audio).
    if (!hint) fail(503, 'AI_UNAVAILABLE', 'Speech service unavailable. Type or edit the transcript.');
    const durationMs = Number(fields.durationMs);
    req.log.debug({ sawAudio }, 'transcribe: echoed client transcript hint');
    return {
      transcript: hint,
      language: typeof fields.language === 'string' && fields.language ? fields.language : req.auth.user?.language ?? 'en-IN',
      confidence: 0.9,
      durationMs: Number.isFinite(durationMs) && durationMs > 0 ? Math.round(durationMs) : 0,
    };
  });

  app.post('/ai/feedback', auth, async (req) => {
    const b = parse(feedbackSchema, req.body);
    return service.feedback(req.auth, b);
  });
}
