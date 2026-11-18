import { config, PRODUCT_NAME } from './config.js';
import { createDb } from './db.js';
import { createFieldCipher } from './lib/crypto.js';
import { createStorageFromConfig } from './lib/storage.js';
import { createQueues } from './queues.js';
import { createAiProvider } from './ai/provider.js';
import { createApp } from './app.js';

const cfg = config();
const db = createDb(cfg.mysql);
const deps = {
  config: cfg,
  db,
  cipher: createFieldCipher(cfg.encryptionKey),
  queues: createQueues(cfg.redisUrl),
  storage: await createStorageFromConfig(cfg),
  aiProvider: createAiProvider(cfg.ai),
};
const app = await createApp(deps);
await app.listen({ port: cfg.port, host: cfg.host });
const ai = deps.aiProvider.describe();
app.log.info({ product: PRODUCT_NAME, env: cfg.env, storage: deps.storage.driver, email: app.mailer.configured, apiDocs: cfg.enableApiDocs, rateLimit: cfg.rateLimit.enabled }, `${PRODUCT_NAME} API ready`);
app.log.info({ provider: ai.provider, model: ai.model, keyConfigured: !!cfg.ai.geminiApiKey }, 'AI provider ready');
if (cfg.ai.provider === 'gemini' && !cfg.ai.geminiApiKey) app.log.warn('AI_PROVIDER=gemini but GEMINI_API_KEY is empty: using the built-in heuristic extractor');
for (const warning of cfg.warnings) app.log.warn(`config: ${warning}`);
if (cfg.isProduction && !app.mailer.configured) {
  app.log.error('SMTP is not configured (SMTP_HOST): sign-up, OTP resend, password reset and join-link sign-ups will answer 503 until it is set');
}

let closing = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    if (closing) return;
    closing = true;
    app.log.info({ signal }, 'shutting down');
    await app.close();
    app.mailer.close?.();
    await db.close();
    process.exit(0);
  });
}
