import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import path from 'node:path';
import { PRODUCT_NAME } from './config.js';
import { errorHandler } from './http/errors.js';
import { registerAuth } from './http/auth.js';
import { loggerOptions } from './http/logger.js';
import { registerRateLimit } from './http/rateLimit.js';
import { createMailer } from './lib/mailer.js';
import { createSmsSender } from './lib/sms.js';
import authRoutes from './routes/auth.js';
import taskRoutes from './routes/tasks.js';
import extensionRoutes from './routes/extensions.js';
import fileRoutes from './routes/files.js';
import aiRoutes from './routes/ai.js';
import speechRoutes from './routes/speech.js';
import { createSttService } from './stt/service.js';
import insightRoutes from './routes/insights.js';
import orgRoutes from './routes/org.js';
import peopleRoutes from './routes/people.js';
import notificationRoutes from './routes/notifications.js';
import hierarchyRoutes from './routes/hierarchy.js';
import expenseRoutes from './routes/expenses.js';
import preferencesRoutes from './routes/preferences.js';
import celebrationRoutes from './routes/celebrations.js';
import meetingRoutes from './routes/meetings.js';
import appointmentRoutes from './routes/appointments.js';

/**
 * @param deps { config, db, cipher, queues, storage, aiProvider, mailer?, logger? }
 * All routes live under /api/v1 and follow docs/04-API-SERVICE-CONTRACTS.md (contract v1).
 */
export async function createApp(input) {
  const { config } = input;
  // trustProxy: the API runs behind Nginx / an ALB, so req.ip and rate limits use X-Forwarded-For.
  const app = Fastify({ logger: input.logger ?? loggerOptions(config), bodyLimit: 2 * 1024 * 1024, trustProxy: config.trustProxy ?? true });
  const deps = {
    ...input,
    mailer: input.mailer ?? createMailer({ mail: config.mail, appUrl: config.appUrl, logger: app.log }),
    // Verification codes by SMS (SMS_PROVIDER empty by default: codes are logged / echoed as devCode in development).
    sms: input.sms ?? createSmsSender({ sms: config.sms, product: PRODUCT_NAME, logger: app.log }),
    // Server-side speech-to-text (STT_PROVIDER=none by default: the endpoint then keeps its legacy behaviour).
    stt: input.stt ?? createSttService({ config, db: input.db, logger: app.log }),
  };

  // JSON API: no CSP needed (Swagger UI, when enabled, ships inline scripts). Files are embedded by the web app
  // on another origin (<img src>), so resources must be loadable cross-origin.
  await app.register(helmet, {
    global: true,
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'no-referrer' },
    hsts: config.isProduction ? { maxAge: 31_536_000, includeSubDomains: true } : false,
  });
  await app.register(cors, { origin: config.corsOrigins, credentials: false, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] });
  await registerRateLimit(app, config);
  await app.register(jwt, { secret: config.jwtSecret });
  await app.register(multipart, { limits: { fileSize: config.maxUploadBytes, files: 1, fields: 10 } });
  if (config.enableApiDocs !== false) {
    await app.register(swagger, { openapi: { info: { title: `${PRODUCT_NAME} API`, version: '1.0.0' }, servers: [{ url: '/api/v1' }] } });
    await app.register(swaggerUi, { routePrefix: '/docs' });
  }
  app.setErrorHandler(errorHandler);
  // SERVE_WEB_DIR: the API also serves the React build, so web + API share one origin (e.g. http://localhost:8080).
  // Hashed /assets are cached for a year; index.html is never cached. Unknown non-API GETs fall back to index.html
  // so client routes like /app/tasks or /join/<token> work on refresh.
  const webDir = config.webDir && fs.existsSync(path.join(config.webDir, 'index.html')) ? config.webDir : '';
  if (config.webDir && !webDir) app.log.warn({ webDir: config.webDir }, 'SERVE_WEB_DIR has no index.html: not serving the web app');
  if (webDir) {
    await app.register(fastifyStatic, {
      root: webDir,
      index: ['index.html'],
      cacheControl: false, // we set Cache-Control ourselves below
      setHeaders(res, filePath) {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        else if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
      },
    });
  }
  const isApiPath = (url) => url.startsWith('/api/') || url === '/api' || url.startsWith('/health') || url.startsWith('/docs');
  app.setNotFoundHandler((request, reply) => {
    if (webDir && (request.method === 'GET' || request.method === 'HEAD') && !isApiPath(request.url)) {
      return reply.header('Cache-Control', 'no-cache').sendFile('index.html', webDir);
    }
    return reply.code(404).send({ error: { code: 'NOT_FOUND', message: `No route ${request.method} ${request.url.split('?')[0]}`, requestId: request.id } });
  });
  registerAuth(app, deps);

  app.get('/health', { config: { rateLimit: false } }, async () => {
    await deps.db.query('SELECT 1');
    // AI engine in use; never includes the key itself.
    const ai = deps.aiProvider?.describe?.() ?? { provider: 'heuristic', model: deps.aiProvider?.modelVersion };
    return {
      status: 'ok',
      queues: deps.queues.enabled ? 'enabled' : 'disabled',
      ai: { provider: ai.provider === 'gemini' ? 'gemini' : 'heuristic', model: ai.model, keyConfigured: !!config.ai?.geminiApiKey },
      speech: { provider: deps.stt?.provider ?? 'none' },
      email: { configured: !!deps.mailer?.configured },
      sms: { configured: !!deps.sms?.configured },
      storage: { driver: deps.storage?.driver ?? 'local' },
    };
  });

  await app.register(
    async (api) => {
      for (const routes of [authRoutes, taskRoutes, extensionRoutes, fileRoutes, aiRoutes, speechRoutes, insightRoutes, orgRoutes, peopleRoutes, notificationRoutes, hierarchyRoutes, expenseRoutes, preferencesRoutes, celebrationRoutes, meetingRoutes, appointmentRoutes]) {
        await routes(api, deps);
      }
    },
    { prefix: '/api/v1' },
  );
  app.decorate('mailer', deps.mailer);
  return app;
}
