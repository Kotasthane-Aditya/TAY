// Per-user preferences (docs/04-API-SERVICE-CONTRACTS.md §10d). Currently one: the interface language.
// Stored in users.ui_language (migration 008). It is independent of users.language (the AI voice assistant's language).
// When the column does not exist yet (migration not applied) GET answers { language: null } and PUT answers 503, so clients
// keep the language chosen on the device and try again later.
import { z } from 'zod';
import { fail, parse } from '../http/errors.js';
import { isUiLanguage, UI_LANGUAGE_CODES } from '../lib/ui-languages.js';

const putSchema = z.object({
  language: z
    .string({ required_error: 'Pick a language', invalid_type_error: 'Pick a language' })
    .trim()
    .refine(isUiLanguage, `Language must be one of: ${UI_LANGUAGE_CODES.join(', ')}`),
});

async function hasUiLanguage(db) {
  try {
    const [rows] = await db.query("SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'ui_language'");
    return rows.length > 0;
  } catch {
    return false;
  }
}

export default async function preferencesRoutes(app, { db }) {
  const supported = await hasUiLanguage(db);
  if (!supported) app.log.warn('users.ui_language is missing: language preference sync is disabled until migration 008_ui_language.sql is applied');
  const auth = { preHandler: app.authenticate };

  app.get('/user/preferences', auth, async (req) => {
    if (!supported) return { language: null };
    const [rows] = await db.query('SELECT ui_language FROM users WHERE id = UUID_TO_BIN(?)', [req.auth.userId]);
    const code = rows[0]?.ui_language;
    return { language: isUiLanguage(code) ? code : null };
  });

  app.put('/user/preferences', auth, async (req) => {
    const b = parse(putSchema, req.body);
    if (!supported) fail(503, 'FEATURE_UNAVAILABLE', 'Language preference sync is not available on this server yet');
    await db.query('UPDATE users SET ui_language = ? WHERE id = UUID_TO_BIN(?)', [b.language, req.auth.userId]);
    return { language: b.language };
  });
}
