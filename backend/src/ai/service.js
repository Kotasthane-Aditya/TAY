// AI intake: runs the configured provider and records every run in ai_intake_runs
// (KPI joins, TM-044) and user corrections in ai_feedback (TM-046). Never persists tasks or expenses.
// Operations: extract (tasks + expenses + celebrations), polishTask ("Improve with AI" on the form), parseExpense, parseCelebration.
// Each run row stores the provider that actually answered ('gemini' or 'heuristic' after a fallback),
// the actual model id, and — when Gemini failed and the heuristic answered — the failure code in error_code.
import { fail, notFound } from '../http/errors.js';
import { isUuid, newId } from '../lib/ids.js';
import { audiencePool } from '../domain/audience.js';
import { finalizeSuggestion } from './audience.js';

const round4 = (n) => Math.round(n * 10000) / 10000;
const clamp01 = (v) => Math.min(Math.max(v, 0), 1);

/** Mean of the per-field confidences of every candidate (null when there are none). */
export function averageConfidence(candidates, expenses = [], celebrations = []) {
  const scores = [];
  for (const c of candidates ?? []) {
    for (const v of [c.actionItem?.confidence, c.deadline?.confidence, c.priority?.confidence, c.category?.confidence, c.tags?.confidence]) {
      if (typeof v === 'number' && Number.isFinite(v)) scores.push(clamp01(v));
    }
  }
  for (const e of expenses ?? []) {
    for (const v of [e.amount?.confidence, e.category?.confidence, e.description?.confidence, e.spentOn?.confidence]) {
      if (typeof v === 'number' && Number.isFinite(v)) scores.push(clamp01(v));
    }
  }
  for (const c of celebrations ?? []) {
    for (const v of [c.confidence?.kind, c.confidence?.name, c.confidence?.date]) {
      if (typeof v === 'number' && Number.isFinite(v)) scores.push(clamp01(v));
    }
  }
  return scores.length ? round4(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
}

const providerLabel = (p) => (p === 'gemini' ? 'gemini' : 'heuristic');

export class AiIntakeService {
  constructor({ db, cipher, provider, log }) {
    Object.assign(this, { db, cipher, provider, log });
  }

  /** Active categories of the caller's workspace, in the shape the extractor expects. */
  async activeCategories(orgId) {
    const [rows] = await this.db.query(
      'SELECT BIN_TO_UUID(id) id, name, code FROM task_categories WHERE organization_id = UUID_TO_BIN(?) AND is_active = 1 ORDER BY name',
      [orgId],
    );
    return rows.map((r) => ({ id: r.id, name: r.name, prefix: r.code }));
  }

  /** Default currency of the caller's workspace (organizations.currency). */
  static currencyOf(auth) {
    const c = auth.orgRow?.currency ?? auth.organization?.currency;
    return /^[A-Z]{3}$/.test(c ?? '') ? c : 'INR';
  }

  /**
   * Shared runner: calls provider[op], persists the run, returns { id, result, latencyMs }.
   * @param meta request metadata stored with the result (no free text)
   */
  async run(auth, op, { text, source, meta, input }) {
    const orgId = auth.requireOrg();
    const id = newId();
    const started = performance.now();
    const provider = this.provider;
    const insert = (status, resultJson, confidence, errorCode, used) =>
      this.db.query(
        `INSERT INTO ai_intake_runs (id, organization_id, requested_by, input_type, source_text_encrypted, transcript_encrypted, result_json,
           confidence, provider, model_version, prompt_version, status, error_code)
         VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, orgId, auth.userId, source === 'voice' ? 'AUDIO' : 'TEXT', this.cipher.encrypt(text),
          resultJson ? JSON.stringify(resultJson) : null, confidence,
          String(used?.provider ?? provider.name ?? 'heuristic').slice(0, 100),
          String(used?.modelVersion ?? provider.modelVersion ?? 'unknown').slice(0, 100),
          String(used?.promptVersion ?? provider.promptVersion ?? 'unknown').slice(0, 100),
          status, errorCode ? String(errorCode).slice(0, 100) : null,
        ],
      );

    let result;
    try {
      result = await provider[op](input, { log: this.log });
    } catch (error) {
      this.log?.error?.({ err: { message: error?.message, code: error?.code }, op }, 'AI run failed');
      await insert('FAILED', { op, request: meta }, null, error?.code || 'EXTRACTION_FAILED').catch((e) => this.log?.error?.({ err: e }, 'could not record failed AI run'));
      fail(503, 'AI_UNAVAILABLE', 'The assistant is unavailable right now. You can still continue manually.');
    }
    const latencyMs = Math.round(performance.now() - started);
    return {
      id,
      result,
      latencyMs,
      /** Persists the response that is returned to the client. */
      save: (response, confidence) => insert('COMPLETED', { op, ...response, request: meta }, confidence, result.fallbackReason ?? null, result),
    };
  }

  /**
   * @param auth request.auth
   * @param req ExtractRequest { text, language, timezone, referenceTime, source, multi }
   * @param categories optional pre-loaded active categories
   */
  async extract(auth, req, categories) {
    const orgId = auth.requireOrg();
    const cats = categories ?? (await this.activeCategories(orgId));
    const currency = AiIntakeService.currencyOf(auth);
    const meta = { language: req.language, timezone: req.timezone, referenceTime: req.referenceTime, source: req.source, multi: req.multi };
    const { id, result, latencyMs, save } = await this.run(auth, 'extract', {
      text: req.text,
      source: req.source,
      meta,
      input: { text: req.text, language: req.language, timezone: req.timezone, referenceTime: req.referenceTime, multi: req.multi, categories: cats, currency, accountType: auth.accountType },
    });
    const response = {
      extractionId: id,
      modelVersion: result.modelVersion ?? this.provider.modelVersion,
      promptVersion: result.promptVersion ?? this.provider.promptVersion,
      latencyMs,
      provider: providerLabel(result.provider),
      candidates: result.candidates ?? [],
      expenses: result.expenses ?? [],
      celebrations: result.celebrations ?? [],
    };
    if (result.discardedText) response.discardedText = result.discardedText;
    await save(response, averageConfidence(response.candidates, response.expenses, response.celebrations));
    return response;
  }

  /** PolishTaskRequest → PolishTaskResponse. categoryId is only returned when it is an active org category. */
  async polishTask(auth, req) {
    const orgId = auth.requireOrg();
    const cats = await this.activeCategories(orgId);
    const meta = { language: req.language, timezone: req.timezone, referenceTime: req.referenceTime };
    const text = req.description ? `${req.title}\n\n${req.description}` : req.title;
    const { id, result, save } = await this.run(auth, 'polishTask', {
      text,
      source: 'text',
      meta,
      input: { title: req.title, description: req.description, language: req.language, timezone: req.timezone, referenceTime: req.referenceTime, categories: cats },
    });
    const response = { extractionId: id, provider: providerLabel(result.provider), title: result.title, priority: result.priority ?? 'medium', tags: result.tags ?? [] };
    if (result.description) response.description = result.description;
    if (result.categoryId && cats.some((c) => c.id === result.categoryId)) response.categoryId = result.categoryId;
    if (result.dueAt) response.dueAt = result.dueAt;
    if (result.dueAt && result.dueAtPhrase) response.dueAtPhrase = result.dueAtPhrase;
    if (result.followUp?.note && result.followUp?.dueAt) response.followUp = result.followUp;
    await save(response, null);
    return response;
  }

  /** ParseExpenseRequest → ParseExpenseResponse. */
  async parseExpense(auth, req) {
    auth.requireOrg();
    const currency = AiIntakeService.currencyOf(auth);
    const meta = { language: req.language, timezone: req.timezone, referenceTime: req.referenceTime, source: req.source };
    const { id, result, save } = await this.run(auth, 'parseExpense', {
      text: req.text,
      source: req.source,
      meta,
      input: { text: req.text, language: req.language, timezone: req.timezone, referenceTime: req.referenceTime, currency, accountType: auth.accountType },
    });
    const response = { extractionId: id, provider: providerLabel(result.provider), expenses: result.expenses ?? [] };
    await save(response, averageConfidence([], response.expenses));
    return response;
  }

  /** ParseCelebrationRequest → ParseCelebrationResponse (birthdays / anniversaries typed or spoken). Nothing is saved here. */
  async parseCelebration(auth, req) {
    auth.requireOrg();
    const meta = { language: req.language, timezone: req.timezone, referenceTime: req.referenceTime, source: req.source };
    const { id, result, save } = await this.run(auth, 'parseCelebration', {
      text: req.text,
      source: req.source,
      meta,
      input: { text: req.text, language: req.language, timezone: req.timezone, referenceTime: req.referenceTime },
    });
    const response = { extractionId: id, provider: providerLabel(result.provider), celebrations: result.celebrations ?? [] };
    await save(response, averageConfidence([], [], response.celebrations));
    return response;
  }

  /** ParseAppointmentRequest -> { extractionId, provider, appointment }. Nothing is saved here. */
  async parseAppointment(auth, req) {
    auth.requireOrg();
    const meta = { language: req.language, timezone: req.timezone, referenceTime: req.referenceTime, source: req.source };
    const { id, result, save } = await this.run(auth, 'parseAppointment', {
      text: req.text,
      source: req.source,
      meta,
      input: { text: req.text, language: req.language, timezone: req.timezone, referenceTime: req.referenceTime },
    });
    const response = { extractionId: id, provider: providerLabel(result.provider), appointment: result.appointment };
    await save(response, 0.85);
    return response;
  }

  /** ParseMeetingRequest -> { extractionId, provider, meeting }. Nothing is saved here. */
  async parseMeeting(auth, req) {
    auth.requireOrg();
    const meta = { language: req.language, timezone: req.timezone, referenceTime: req.referenceTime, source: req.source };
    const { id, result, save } = await this.run(auth, 'parseMeeting', {
      text: req.text,
      source: req.source,
      meta,
      input: { text: req.text, language: req.language, timezone: req.timezone, referenceTime: req.referenceTime },
    });
    const response = { extractionId: id, provider: providerLabel(result.provider), meeting: result.meeting };
    await save(response, 0.85);
    return response;
  }

  /**
   * SuggestAssigneesRequest → SuggestAssigneesResponse: who each task is for (only me / only others / me and others) and which
   * of the people under the caller it fits. Nothing is assigned here; saving the task applies the usual permission checks.
   */
  async suggestAssignees(auth, req) {
    const pool = await audiencePool(this.db, auth);
    const meId = auth.userId;
    if (!pool.length) {
      const suggestions = req.tasks.map((t) => finalizeSuggestion(undefined, { key: t.key, meId, idByRef: new Map(), mode: req.mode }));
      return { provider: 'heuristic', poolSize: 0, suggestions };
    }
    const people = pool.map(({ id: _id, ...p }, i) => ({ ref: `p${i + 1}`, ...p }));
    const idByRef = new Map(pool.map((p, i) => [`p${i + 1}`, p.id]));
    const { id, result, save } = await this.run(auth, 'suggestAssignees', {
      text: req.tasks.map((t) => [t.title, t.description].filter(Boolean).join('\n')).join('\n\n'),
      source: 'text',
      meta: { language: req.language, mode: req.mode, tasks: req.tasks.length, poolSize: pool.length },
      input: { tasks: req.tasks, people, mode: req.mode, language: req.language },
    });
    const byKey = new Map((result.suggestions ?? []).map((s) => [s.key, s]));
    const suggestions = req.tasks.map((t) => finalizeSuggestion(byKey.get(t.key), { key: t.key, meId, idByRef, mode: req.mode }));
    const response = { extractionId: id, provider: providerLabel(result.provider), poolSize: pool.length, suggestions };
    await save(response, round4(suggestions.reduce((sum, s) => sum + clamp01(s.confidence), 0) / suggestions.length));
    return response;
  }

  /** Records the user's corrections; idempotent per (extractionId, candidateId, user) — last write wins. */
  async feedback(auth, { extractionId, candidateId, corrections, accepted }) {
    const orgId = auth.requireOrg();
    if (!isUuid(extractionId)) notFound('Extraction');
    const [runs] = await this.db.query('SELECT 1 ok FROM ai_intake_runs WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)', [extractionId, orgId]);
    if (!runs[0]) notFound('Extraction');
    const json = JSON.stringify(corrections ?? []);
    const [upd] = await this.db.query(
      `UPDATE ai_feedback SET accepted = ?, corrections = ?, created_at = CURRENT_TIMESTAMP
        WHERE intake_run_id = UUID_TO_BIN(?) AND candidate_id = ? AND user_id = UUID_TO_BIN(?)`,
      [accepted ? 1 : 0, json, extractionId, candidateId, auth.userId],
    );
    if (!upd.affectedRows) {
      await this.db.query(
        `INSERT INTO ai_feedback (id, intake_run_id, candidate_id, accepted, corrections, user_id)
         VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, UUID_TO_BIN(?))`,
        [newId(), extractionId, candidateId, accepted ? 1 : 0, json, auth.userId],
      );
    }
    return { ok: true };
  }
}
