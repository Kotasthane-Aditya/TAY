// AI provider factory. Every provider implements:
//   name, modelVersion, promptVersion, describe() → { provider, model, keyConfigured }
//   async extract({ text, language, timezone, referenceTime, multi, categories, currency })
//     → ExtractResponse without extractionId/latencyMs, plus provider ('gemini'|'heuristic') and
//       optionally fallbackReason (see web/src/api/contracts.ts, docs/04-API-SERVICE-CONTRACTS.md §10)
//   async polishTask({ title, description, language, timezone, referenceTime, categories })
//   async parseExpense({ text, language, timezone, referenceTime, currency })
//   async parseCelebration({ text, language, timezone, referenceTime })  → { celebrations } (birthdays / anniversaries; extract also returns them)
//   async suggestAssignees({ tasks: [{ key, title, description, sourceText }], people: [{ ref, name, post, jobRole, department, teams }], mode })
//     → { suggestions: [{ key, audience, refs, group, confidence }] } (people are known to the model by `ref`, never by id or contact details)
// AiIntakeService adds extractionId/latencyMs and persists each run in ai_intake_runs.
//
// AI_PROVIDER=gemini with GEMINI_API_KEY → GeminiAiProvider (falls back to the heuristic on any error).
// Otherwise (no key, AI_PROVIDER=heuristic/stub) → HeuristicAiProvider (rules + chrono-node).
import { GeminiAiProvider } from './gemini.js';
import { HeuristicAiProvider } from './heuristic.js';

/**
 * @param {string | { provider?: string, geminiApiKey?: string, geminiModel?: string, geminiTimeoutMs?: number, fetch?: typeof fetch, logger?: object }} options
 *   A plain string is the provider name (key/model then come from the environment).
 */
export function createAiProvider(options = {}) {
  const o = typeof options === 'string' || options == null ? { provider: options ?? undefined } : options;
  const name = String(o.provider ?? process.env.AI_PROVIDER ?? 'heuristic').trim().toLowerCase();
  const apiKey = String(o.geminiApiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  if (name === 'gemini' && apiKey) {
    return new GeminiAiProvider({
      apiKey,
      model: o.geminiModel || process.env.GEMINI_MODEL || undefined,
      timeoutMs: Number(o.geminiTimeoutMs ?? process.env.GEMINI_TIMEOUT_MS) || 25000,
      thinkingLevel: o.geminiThinkingLevel ?? process.env.GEMINI_THINKING_LEVEL ?? 'LOW',
      fetch: o.fetch,
      logger: o.logger,
    });
  }
  return new HeuristicAiProvider();
}
