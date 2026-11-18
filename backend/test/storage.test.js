import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { contentDisposition, createS3Storage, createStorageFromConfig, normalizePrefix, s3KeyFor } from '../src/lib/storage.js';

const ID = '3d0b3f03-8293-4146-a403-2f45f2883b67';

test('S3 key building', () => {
  assert.equal(normalizePrefix('uploads/'), 'uploads/');
  assert.equal(normalizePrefix('/uploads'), 'uploads/');
  assert.equal(normalizePrefix('a/b//'), 'a/b/');
  assert.equal(normalizePrefix(''), '');
  assert.equal(s3KeyFor('uploads/', ID), `uploads/${ID}`);
  assert.equal(s3KeyFor(undefined, ID), ID);
});

/** Mocked S3 client / presigner / uploader: no AWS calls, no credentials. */
function fakes() {
  const sent = [];
  const uploads = [];
  const presigned = [];
  return {
    sent,
    uploads,
    presigned,
    client: { send: async (cmd) => (sent.push(cmd), {}) },
    presign: async (_client, cmd, opts) => (presigned.push({ input: cmd.input, opts }), `https://bucket.s3.amazonaws.com/${cmd.input.Key}?X-Amz-Signature=fake`),
    createUpload: async (params) => {
      uploads.push(params);
      return {
        done: async () => {
          for await (const _chunk of params.Body);
          return {};
        },
      };
    },
  };
}

test('driver selection: local by default, s3 when configured', async () => {
  const dir = path.join(os.tmpdir(), 'tay-storage-test');
  const local = await createStorageFromConfig({ storage: { driver: 'local', dir }, publicUrl: 'http://api', jwtSecret: 's' });
  assert.equal(local.driver, 'local');
  assert.match(await local.signedUrl(ID), /^http:\/\/api\/api\/v1\/files\/.+\?exp=\d+&sig=/);
  const f = fakes();
  const s3 = await createStorageFromConfig({ storage: { driver: 's3', s3: { bucket: 'tay-uploads', prefix: 'uploads/', region: 'ap-south-1' }, urlTtlSeconds: 3600 } }, f);
  assert.equal(s3.driver, 's3');
  assert.equal(s3.keyFor(ID), `uploads/${ID}`);
  await assert.rejects(createS3Storage({ bucket: '' }), /S3_BUCKET/);
});

test('S3 save streams with SSE AES256 and the content type', async () => {
  const f = fakes();
  const s3 = await createS3Storage({ bucket: 'tay-uploads', prefix: 'uploads', region: 'ap-south-1', ...f });
  const key = await s3.save(ID, Readable.from([Buffer.from('hello')]), { contentType: 'IMAGE/PNG' });
  assert.equal(key, `uploads/${ID}`);
  assert.equal(f.uploads[0].Bucket, 'tay-uploads');
  assert.equal(f.uploads[0].Key, `uploads/${ID}`);
  assert.equal(f.uploads[0].ServerSideEncryption, 'AES256');
  assert.equal(f.uploads[0].ContentType, 'image/png');
});

test('S3 signedUrl: presigned GET for 1h with disposition and type', async () => {
  const f = fakes();
  const s3 = await createS3Storage({ bucket: 'tay-uploads', region: 'ap-south-1', ...f });
  const url = await s3.signedUrl(ID, { name: 'Report “Q3”.pdf', contentType: 'application/pdf' });
  assert.match(url, /^https:\/\/bucket\.s3\.amazonaws\.com\/uploads\//);
  const { input, opts } = f.presigned[0];
  assert.equal(opts.expiresIn, 3600);
  assert.equal(input.Bucket, 'tay-uploads');
  assert.equal(input.Key, `uploads/${ID}`);
  assert.equal(input.ResponseContentType, 'application/pdf');
  assert.equal(input.ResponseContentDisposition, contentDisposition('Report “Q3”.pdf', 'application/pdf'));
  assert.match(input.ResponseContentDisposition, /^inline; filename="Report _Q3_.pdf"; filename\*=UTF-8''/);
  assert.match(contentDisposition('data.csv', 'text/csv'), /^attachment;/);
});

test('S3 remove deletes the object; local-only methods are disabled', async () => {
  const f = fakes();
  const s3 = await createS3Storage({ bucket: 'tay-uploads', region: 'ap-south-1', ...f });
  await s3.remove(ID);
  assert.equal(f.sent[0].constructor.name, 'DeleteObjectCommand');
  assert.equal(f.sent[0].input.Key, `uploads/${ID}`);
  assert.equal(s3.verify(ID, '1', 'x'), false);
});
