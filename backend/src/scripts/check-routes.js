// Boots the app with stub dependencies (no DB/Redis needed) and prints the route table.
// Usage: node src/scripts/check-routes.js
import { createApp } from '../app.js';
import { config } from '../config.js';
import { createFieldCipher } from '../lib/crypto.js';
import { createStorage } from '../lib/storage.js';
import { createAiProvider } from '../ai/provider.js';
import os from 'node:os';
import path from 'node:path';

const cfg = config();
const db = { query: async () => { throw new Error('no db in check-routes'); }, transaction: async () => { throw new Error('no db'); }, close: async () => {} };
const app = await createApp({
  config: cfg, db, logger: false,
  cipher: createFieldCipher(cfg.encryptionKey),
  queues: { enabled: false, reminders: { add: async () => {} }, automation: { add: async () => {} } },
  storage: createStorage({ dir: path.join(os.tmpdir(), 'tm-storage-check'), publicUrl: cfg.publicUrl, secret: 'x' }),
  aiProvider: createAiProvider('heuristic'),
});
await app.ready();
console.log(app.printRoutes({ commonPrefix: false }));
await app.close();
