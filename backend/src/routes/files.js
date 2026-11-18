// Uploads and signed file downloads (contract v1 §8).
// Files are uploaded first (task_id NULL) and linked to a task later via attachmentIds / proofAttachmentIds.
import path from 'node:path';
import { Transform } from 'node:stream';
import { fail } from '../http/errors.js';
import { isUuid, newId } from '../lib/ids.js';
import { cleanType, contentDisposition } from '../lib/storage.js';

function cleanName(name) {
  const base = path.basename(String(name || 'file').replace(/\\/g, '/')).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return (base || 'file').slice(0, 512);
}

export default async function fileRoutes(app, deps) {
  const { db, storage, config } = deps;
  const tooLarge = () => fail(422, 'VALIDATION_FAILED', `Files must be ${Math.round(config.maxUploadBytes / (1024 * 1024))} MB or smaller`, { fields: { file: 'Too large' } });

  const removeStored = async (id) => {
    try {
      await storage.remove?.(id);
    } catch (err) {
      app.log.warn({ err: { message: err?.message }, id }, 'could not remove stored upload');
    }
  };

  app.post('/uploads', { preHandler: [app.authenticate] }, async (req) => {
    const orgId = req.auth.requireOrg();
    if (!req.isMultipart()) fail(422, 'VALIDATION_FAILED', 'No file provided', { fields: { file: 'No file provided' } });
    let part;
    try {
      part = await req.file({ throwFileSizeLimit: false, limits: { fileSize: config.maxUploadBytes, files: 1 } });
    } catch (e) {
      if (e?.code === 'FST_REQ_FILE_TOO_LARGE') tooLarge();
      fail(422, 'VALIDATION_FAILED', 'No file provided', { fields: { file: 'No file provided' } });
    }
    if (!part?.file) fail(422, 'VALIDATION_FAILED', 'No file provided', { fields: { file: 'No file provided' } });

    const id = newId();
    const name = cleanName(part.filename);
    const mimeType = cleanType(part.mimetype);
    let size = 0;
    // Count bytes inside the stream (a 'data' listener could start the flow before an async driver reads it).
    const counter = new Transform({
      transform(chunk, _enc, cb) {
        size += chunk.length;
        cb(null, chunk);
      },
    });
    part.file.on('error', (e) => counter.destroy(e));
    part.file.pipe(counter);
    try {
      await storage.save(id, counter, { name, contentType: mimeType });
    } catch (e) {
      await removeStored(id);
      if (part.file.truncated) tooLarge();
      throw e;
    }
    // Multipart truncates the stream at MAX_UPLOAD_MB; whatever was stored is discarded.
    if (part.file.truncated) {
      await removeStored(id);
      tooLarge();
    }

    try {
      await db.query(
        `INSERT INTO attachments (id, organization_id, task_id, storage_key, original_name, content_type, byte_size, kind, uploaded_by)
         VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), NULL, ?, ?, ?, ?, 'attachment', UUID_TO_BIN(?))`,
        [id, orgId, id, name, mimeType, size, req.auth.userId],
      );
    } catch (e) {
      await removeStored(id);
      throw e;
    }
    return { id, name, size, mimeType, url: await storage.signedUrl(id, { name, contentType: mimeType }) };
  });

  // Local driver only: public, but only reachable through a short-lived HMAC-signed URL issued by the API.
  // With STORAGE_DRIVER=s3 attachment URLs are presigned S3 URLs and this route always answers 403.
  app.get('/files/:id', async (req, reply) => {
    const { id } = req.params;
    const { exp, sig } = req.query ?? {};
    if (!isUuid(id) || !storage.verify(id, exp, sig)) fail(403, 'FORBIDDEN', 'This link has expired. Refresh the page to get a new one.');
    const [rows] = await db.query('SELECT original_name, content_type FROM attachments WHERE id = UUID_TO_BIN(?)', [id]);
    const row = rows[0];
    if (!row || !storage.exists(id)) fail(404, 'NOT_FOUND', 'File not found');
    const type = cleanType(row.content_type);
    reply
      .header('Content-Type', type)
      .header('Content-Disposition', contentDisposition(row.original_name, type))
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'private, max-age=300');
    return reply.send(storage.open(id));
  });
}
