// AI intake (docs/04-API-SERVICE-CONTRACTS.md §10): extract (tasks + expenses + celebrations), polish-task, parse-expense, parse-celebration,
// feedback. (/ai/transcribe lives in routes/speech.js.) The provider is Gemini when configured, else the heuristic (see src/ai/provider.js).
import { z } from 'zod';
import { AiIntakeService } from '../ai/service.js';
import { fail, parse, validate } from '../http/errors.js';
import { isValidTimezone } from '../lib/timezone.js';
import { createTask } from '../domain/taskCommands.js';
import { newId } from '../lib/ids.js';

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

const parseCelebrationSchema = z.object({
  text: z.string({ required_error: 'Say or type the birthday or anniversary', invalid_type_error: 'Say or type the birthday or anniversary' }).trim().min(2, 'Say or type the birthday or anniversary').max(2000, 'Keep it under 2,000 characters'),
  source: z.enum(['voice', 'text']).default('text'),
  ...commonSchema,
});

const parseAppointmentSchema = z.object({
  text: z.string({ required_error: 'Say or type the appointment details', invalid_type_error: 'Say or type the appointment details' }).trim().min(2, 'Say or type the appointment details').max(2000, 'Keep it under 2,000 characters'),
  source: z.enum(['voice', 'text']).default('text'),
  ...commonSchema,
});

const suggestAssigneesSchema = z.object({
  tasks: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(80),
        title: z.string({ required_error: 'Type a title first', invalid_type_error: 'Type a title first' }).trim().min(2, 'Type a title first').max(500, 'Use at most 500 characters'),
        description: z.string().trim().max(5000, 'Use at most 5,000 characters').nullish().transform((v) => v || undefined),
        /** What was actually said or typed: the cleaned title may have lost "we" or "with the backend team". */
        sourceText: z.string().trim().max(2000).nullish().transform((v) => v || undefined),
      }),
    )
    .min(1, 'Send at least one task')
    .max(20, 'Send at most 20 tasks')
    .refine((list) => new Set(list.map((t) => t.key)).size === list.length, 'Task keys must be unique'),
  mode: z.enum(['others', 'me_and_others']).nullish().transform((v) => v || undefined),
  language: commonSchema.language,
});

const feedbackSchema = z.object({
  extractionId: z.string().min(1, 'Required'),
  candidateId: z.string().min(1, 'Required').max(64),
  corrections: z.array(z.enum(EDITABLE_FIELDS)).max(EDITABLE_FIELDS.length).default([]),
  accepted: z.boolean(),
});

const bulkEntrySchema = z.object({
  clientId: z.string().trim().min(1).max(80).optional(),
  type: z.enum(['TASK', 'EXPENSE', 'INCOME', 'BIRTHDAY', 'ANNIVERSARY', 'REMINDER', 'EVENT', 'MEETING', 'NOTE']),
  title: z.string().trim().max(500).optional(),
  name: z.string().trim().max(200).optional(),
  description: z.string().trim().max(5000).nullish(),
  date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  time: z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  timezone: z.string().trim().max(64).optional(),
  recurrence: z.string().trim().max(200).nullish(),
  amount: z.number().finite().positive().optional(),
  currency: z.string().trim().regex(/^[A-Z]{3}$/).optional(),
  category: z.string().trim().max(100).optional(),
  month: z.number().int().min(1).max(12).optional(),
  day: z.number().int().min(1).max(31).optional(),
  year: z.number().int().min(1).optional(),
  requiresClarification: z.boolean().optional(),
});

const bulkCreateSchema = z.object({
  entries: z.array(bulkEntrySchema).min(1).max(100),
  idempotencyKey: z.string().trim().min(1).max(80).optional(),
});

export default async function aiRoutes(app, { db, cipher, aiProvider }) {
  const service = new AiIntakeService({ db, cipher, provider: aiProvider, log: app.log });
  const auth = { preHandler: app.authenticate };

  /** Request timezone, else the user's, else the workspace's. */
  /** Clients may send the speech selector value `auto`; extraction needs a concrete locale (the profile language). */
  const langFor = (b, a) => (b.language && b.language.toLowerCase() !== 'auto' ? b.language : a.user?.language || 'en-IN');

  const tzFor = (b, a) => [b.timezone, a.user?.timezone, a.organization?.timezone, a.orgRow?.timezone].find((tz) => tz && isValidTimezone(tz)) ?? 'UTC';

  app.post('/ai/extract', auth, async (req) => {
    const text = typeof req.body?.text === 'string' ? req.body.text : '';
    validate({ text: text.trim().length < 3 && 'Say or type a bit more' });
    const b = parse(extractSchema, req.body);
    const a = req.auth;
    return service.extract(a, {
      text: b.text.trim(),
      language: langFor(b, a),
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
      language: langFor(b, a),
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
      language: langFor(b, a),
      timezone: tzFor(b, a),
      referenceTime: b.referenceTime ?? new Date().toISOString(),
      source: b.source,
    });
  });

  // Birthdays & anniversaries ("remind me on 31 dec to give birthday wish to aditya", in any language). Nothing is saved here.
  app.post('/ai/parse-celebration', auth, async (req) => {
    const b = parse(parseCelebrationSchema, req.body);
    const a = req.auth;
    return service.parseCelebration(a, {
      text: b.text,
      language: langFor(b, a),
      timezone: tzFor(b, a),
      referenceTime: b.referenceTime ?? new Date().toISOString(),
      source: b.source,
    });
  });

  // Appointments ("I want an appointment with Praja tomorrow at 5pm"). Nothing is saved here.
  app.post('/ai/parse-appointment', auth, async (req) => {
    const b = parse(parseAppointmentSchema, req.body);
    const a = req.auth;
    return service.parseAppointment(a, {
      text: b.text,
      language: langFor(b, a),
      timezone: tzFor(b, a),
      referenceTime: b.referenceTime ?? new Date().toISOString(),
      source: b.source,
    });
  });

  app.post('/ai/parse-meeting', auth, async (req) => {
    const b = parse(parseAppointmentSchema, req.body);
    const a = req.auth;
    return service.parseMeeting(a, {
      text: b.text,
      language: langFor(b, a),
      timezone: tzFor(b, a),
      referenceTime: b.referenceTime ?? new Date().toISOString(),
      source: b.source,
    });
  });

  // Who is this task for? Only me / only others / me and others, plus the matching people under the caller. Nothing is assigned here.
  app.post('/ai/suggest-assignees', auth, async (req) => {
    req.auth.requireBusiness();
    const b = parse(suggestAssigneesSchema, req.body);
    return service.suggestAssignees(req.auth, { tasks: b.tasks, mode: b.mode, language: langFor(b, req.auth) });
  });

  app.post('/ai/feedback', auth, async (req) => {
    const b = parse(feedbackSchema, req.body);
    return service.feedback(req.auth, b);
  });

  app.post('/ai/entries/bulk-create', auth, async (req) => {
    const b = parse(bulkCreateSchema, req.body);
    const authContext = req.auth;
    const orgId = authContext.requireOrg();
    const results = [];
    let created = 0;
    let failed = 0;

    for (const [index, entry] of b.entries.entries()) {
      const result = { index, type: entry.type, ok: false };
      if (entry.requiresClarification) {
        failed++;
        results.push({ ...result, errors: ['Clarification is required before this entry can be saved'] });
        continue;
      }
      try {
        if (['TASK', 'REMINDER', 'EVENT', 'MEETING', 'NOTE'].includes(entry.type)) {
          const title = (entry.title || entry.description || '').trim();
          if (!title) throw Object.assign(new Error('Title is required'), { fields: { title: 'Title is required' } });
          const dueAt = entry.date ? `${entry.date}${entry.time ? `T${entry.time}:00` : 'T00:00:00'}` : undefined;
          const { task, created: wasCreated } = await createTask({ db, cipher, queues: undefined, storage: undefined, aiProvider }, authContext, {
            title,
            description: entry.description || undefined,
            priority: 'medium',
            dueAt,
            source: 'voice',
            kind: 'individual',
            clientId: (entry.clientId || b.idempotencyKey) ? `${b.idempotencyKey || ''}:${entry.clientId || index}` : undefined,
          }, { requestId: req.id });
          created += wasCreated ? 1 : 0;
          results.push({ ...result, ok: true, id: task.id, created: wasCreated });
          continue;
        }

        if (entry.type === 'EXPENSE' || entry.type === 'INCOME') {
          if (!entry.amount || !entry.description || !entry.date) throw Object.assign(new Error('Amount, description and date are required'), { fields: { amount: 'Amount is required', description: 'Description is required', date: 'Date is required' } });
          const type = entry.type === 'INCOME' ? 'income' : 'expense';
          const [columns] = await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'expenses'");
          if (!columns.length) throw Object.assign(new Error('Accounts are not available'), { code: 'FEATURE_UNAVAILABLE' });
          const [typeColumns] = await db.query("SELECT column_name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'expenses' AND column_name IN ('entry_type','ownership')");
          const names = new Set(typeColumns.map((r) => r.column_name));
          const id = newId();
          const clientId = entry.clientId || (b.idempotencyKey ? `${b.idempotencyKey}:${index}` : `${req.id}:${index}`);
          const [dup] = await db.query('SELECT BIN_TO_UUID(id) id FROM expenses WHERE organization_id = UUID_TO_BIN(?) AND user_id = UUID_TO_BIN(?) AND client_id = ? LIMIT 1', [orgId, authContext.userId, clientId]);
          if (dup[0]) {
            results.push({ ...result, ok: true, id: dup[0].id, created: false });
            continue;
          }
          await db.query(
            `INSERT INTO expenses (id, organization_id, user_id, ${names.has('entry_type') ? 'entry_type, ' : ''}${names.has('ownership') ? 'ownership, ' : ''}amount, currency, category, description, spent_on, source, client_id)
             VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?), ${names.has('entry_type') ? '?, ' : ''}${names.has('ownership') ? '?, ' : ''}?, ?, ?, ?, ?, 'voice', ?)`,
            [id, orgId, authContext.userId, ...(names.has('entry_type') ? [type] : []), ...(names.has('ownership') ? [authContext.accountType === 'business' ? 'ORGANIZATIONAL' : 'PERSONAL'] : []),
              entry.amount.toFixed(2), entry.currency || 'INR', entry.category || 'other', entry.description, entry.date, clientId],
          );
          created++;
          results.push({ ...result, ok: true, id, created: true });
          continue;
        }

        if (entry.type === 'BIRTHDAY' || entry.type === 'ANNIVERSARY') {
          const name = (entry.name || entry.title || '').trim();
          if (!name || (!entry.month || !entry.day)) throw Object.assign(new Error('Name and date are required'), { fields: { name: 'Name is required', date: 'Month and day are required' } });
          const id = newId();
          const kind = entry.type === 'BIRTHDAY' ? 'BIRTHDAY' : 'ANNIVERSARY';
          const [dup] = await db.query(
            'SELECT BIN_TO_UUID(id) id FROM personal_celebrations WHERE user_id = UUID_TO_BIN(?) AND kind = ? AND event_month = ? AND event_day = ? AND LOWER(name) = LOWER(?) LIMIT 1',
            [authContext.userId, kind, entry.month, entry.day, name],
          );
          if (dup[0]) {
            results.push({ ...result, ok: true, id: dup[0].id, created: false });
            continue;
          }
          await db.query(
            'INSERT INTO personal_celebrations (id, user_id, kind, name, event_month, event_day, event_year, note, source) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, ?, ?, ?, ?)',
            [id, authContext.userId, kind, name, entry.month, entry.day, entry.year ?? null, entry.description ?? null, 'VOICE'],
          );
          created++;
          results.push({ ...result, ok: true, id, created: true });
          continue;
        }
        throw new Error(`Unsupported entry type: ${entry.type}`);
      } catch (error) {
        failed++;
        results.push({ ...result, errors: [error.fields ? Object.values(error.fields).join('; ') : error.message || 'Could not save this entry'] });
      }
    }
    return { created, failed, results };
  });
}
