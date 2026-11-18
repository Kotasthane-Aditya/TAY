// Object storage for uploads. Two drivers with the same interface:
//   local (default): files on disk, served by GET /api/v1/files/:id through HMAC-signed, time-limited URLs.
//   s3:              private S3 bucket (SSE AES256); the attachment `url` is a presigned S3 GET (1 h).
// Interface: { driver, save(id, stream, meta?), signedUrl(id, meta?) → Promise<string>, remove(id), verify(), open(), exists() }
// meta = { name, contentType } sets the download file name / type.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

const INLINE = /^(image\/(png|jpe?g|gif|webp|avif|bmp)|application\/pdf)$/i;

export function cleanType(type) {
  const t = String(type || '').trim().toLowerCase();
  return /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(t) ? t.slice(0, 255) : 'application/octet-stream';
}

export const isInlineType = (type) => INLINE.test(cleanType(type));

/** RFC 6266 Content-Disposition: inline for images/PDF, attachment otherwise. */
export function contentDisposition(name, type, kind = isInlineType(type) ? 'inline' : 'attachment') {
  const safe = String(name || 'file');
  const ascii = safe.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
}

/** Local disk driver (development, or a single EC2 instance with a persistent volume). */
export function createStorage({ dir, publicUrl, secret, ttlSeconds = 3600 }) {
  fs.mkdirSync(dir, { recursive: true });
  const sign = (id, exp) => crypto.createHmac('sha256', secret).update(`${id}.${exp}`).digest('base64url');
  const keyFor = (id) => path.join(dir, id.slice(0, 2), id);
  return {
    driver: 'local',
    keyFor,
    async save(id, stream) {
      const file = keyFor(id);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      await pipeline(stream, fs.createWriteStream(file));
      return file;
    },
    async signedUrl(id) {
      const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
      return `${publicUrl}/api/v1/files/${id}?exp=${exp}&sig=${sign(id, exp)}`;
    },
    verify(id, exp, sig) {
      if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
      const expected = Buffer.from(sign(id, exp));
      const given = Buffer.from(String(sig));
      return expected.length === given.length && crypto.timingSafeEqual(expected, given);
    },
    async remove(id) {
      fs.rmSync(keyFor(id), { force: true });
    },
    open: (id) => fs.createReadStream(keyFor(id)),
    exists: (id) => fs.existsSync(keyFor(id)),
  };
}

/** "uploads" / "/uploads/" / "" → "uploads/" / "uploads/" / "" */
export function normalizePrefix(prefix) {
  const p = String(prefix ?? '').trim().replace(/^\/+/, '').replace(/\/+$/, '');
  return p ? `${p}/` : '';
}

export const s3KeyFor = (prefix, id) => `${normalizePrefix(prefix)}${id}`;

/**
 * S3 driver. Credentials come from the default AWS provider chain (EC2 instance role); keys are never read here.
 * `client`, `presign` and `createUpload` are injectable for tests (no AWS calls).
 */
export async function createS3Storage({ bucket, prefix = 'uploads/', region, ttlSeconds = 3600, client, presign, createUpload }) {
  if (!bucket) throw new Error('S3 storage needs S3_BUCKET');
  const s3 = await import('@aws-sdk/client-s3');
  const s3Client = client ?? new s3.S3Client({ region });
  const presignFn = presign ?? (await import('@aws-sdk/s3-request-presigner')).getSignedUrl;
  const uploadFactory =
    createUpload ??
    (async (params) => {
      const { Upload } = await import('@aws-sdk/lib-storage');
      // Streams of unknown length: multipart in 5 MB parts, so memory stays bounded.
      return new Upload({ client: s3Client, params, queueSize: 2, partSize: 5 * 1024 * 1024, leavePartsOnError: false });
    });
  const keyFor = (id) => s3KeyFor(prefix, id);
  return {
    driver: 's3',
    bucket,
    keyFor,
    /** Streams the upload; the route enforces the size limit (multipart truncation) and removes oversize objects. */
    async save(id, stream, meta = {}) {
      const upload = await uploadFactory({
        Bucket: bucket,
        Key: keyFor(id),
        Body: stream,
        ContentType: cleanType(meta.contentType),
        ServerSideEncryption: 'AES256',
      });
      await upload.done();
      return keyFor(id);
    },
    async signedUrl(id, meta = {}) {
      const command = new s3.GetObjectCommand({
        Bucket: bucket,
        Key: keyFor(id),
        ...(meta.name ? { ResponseContentDisposition: contentDisposition(meta.name, meta.contentType) } : {}),
        ...(meta.contentType ? { ResponseContentType: cleanType(meta.contentType) } : {}),
      });
      return presignFn(s3Client, command, { expiresIn: ttlSeconds });
    },
    async remove(id) {
      await s3Client.send(new s3.DeleteObjectCommand({ Bucket: bucket, Key: keyFor(id) }));
    },
    // Downloads go straight to S3 through presigned URLs; the API's /files/:id route is local-driver only.
    verify: () => false,
    exists: () => false,
    open: () => {
      throw new Error('open() is not supported by the S3 driver; use signedUrl()');
    },
  };
}

/** Picks the driver from config().storage. */
export async function createStorageFromConfig(cfg, overrides = {}) {
  const st = cfg.storage ?? { driver: 'local', dir: cfg.storageDir };
  if (st.driver === 's3') {
    return createS3Storage({ ...st.s3, ttlSeconds: st.urlTtlSeconds, ...overrides });
  }
  return createStorage({ dir: st.dir ?? cfg.storageDir, publicUrl: cfg.publicUrl, secret: cfg.jwtSecret, ttlSeconds: st.urlTtlSeconds ?? 3600 });
}
