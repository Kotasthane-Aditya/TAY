// Verifies every endpoint the web client calls (web/src/api/services.ts) is routed by this API.
// Usage (from backend/): node src/scripts/contract-check.js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { createFieldCipher } from '../lib/crypto.js';
import { createStorage } from '../lib/storage.js';
import { createAiProvider } from '../ai/provider.js';

const src = fs.readFileSync(path.resolve('../web/src/api/services.ts'), 'utf8');
const calls = [...src.matchAll(/http\.(get|post|put|patch|delete|upload)<[^>]*>\(\s*[`'"]([^`'"]+)[`'"]/g)].map(([, m, p]) => ({
  method: m === 'upload' ? 'POST' : m.toUpperCase(),
  url: p.replace(/\$\{[^}]+\}/g, ':id'),
}));

const cfg = config();
const db = { query: async () => { throw new Error('no db'); }, transaction: async () => { throw new Error('no db'); }, close: async () => {} };
const app = await createApp({
  config: cfg, db, logger: false,
  cipher: createFieldCipher(cfg.encryptionKey),
  queues: { enabled: false, reminders: { add: async () => {} }, automation: { add: async () => {} } },
  storage: createStorage({ dir: path.join(os.tmpdir(), 'tm-contract-check'), publicUrl: 'http://localhost', secret: 'x' }),
  aiProvider: createAiProvider(),
});
await app.ready();

let missing = 0;
for (const c of calls) {
  const ok = app.hasRoute({ method: c.method, url: `/api/v1${c.url}` });
  if (!ok) missing++;
  console.log(`${ok ? 'ok  ' : 'MISS'} ${c.method.padEnd(6)} ${c.url}`);
}
console.log(`\n${calls.length - missing}/${calls.length} client endpoints routed`);
await app.close();
process.exit(missing ? 1 : 0);
