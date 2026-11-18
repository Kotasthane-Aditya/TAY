import crypto from 'node:crypto';
export function createFieldCipher(base64Key) {
  const key = Buffer.from(base64Key, 'base64');
  if (key.length !== 32) throw new Error('FIELD_ENCRYPTION_KEY_BASE64 must decode to 32 bytes');
  return {
    encrypt(value) { if (value == null) return null; const iv = crypto.randomBytes(12); const cipher = crypto.createCipheriv('aes-256-gcm', key, iv); const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]); return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64'); },
    decrypt(value) { if (value == null) return null; const blob = Buffer.from(value, 'base64'); const decipher = crypto.createDecipheriv('aes-256-gcm', key, blob.subarray(0, 12)); decipher.setAuthTag(blob.subarray(12, 28)); return Buffer.concat([decipher.update(blob.subarray(28)), decipher.final()]).toString('utf8'); }
  };
}
