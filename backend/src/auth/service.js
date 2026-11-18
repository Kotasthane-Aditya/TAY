import crypto from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(crypto.scrypt);
export async function verifySecret(encoded, secret) { const [scheme, salt, expected] = encoded.split('$'); if (scheme !== 'scrypt') return false; return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), await scrypt(secret, salt, 64)); }
export async function hashSecret(secret) { const salt=crypto.randomBytes(16).toString('hex'); return `scrypt$${salt}$${(await scrypt(secret,salt,64)).toString('hex')}`; }
export class AuthService {
  constructor({ db, app, config }) { Object.assign(this, { db, app, config }); }
  async login({ email, password, organizationId }) {
    const [rows] = await this.db.query(`SELECT BIN_TO_UUID(u.id) id,u.password_hash FROM users u JOIN organization_memberships m ON m.user_id=u.id WHERE u.email=? AND m.organization_id=UUID_TO_BIN(?) AND u.status='ACTIVE' AND m.is_active=1`, [email.toLowerCase(),organizationId]);
    if (!rows[0] || !await verifySecret(rows[0].password_hash,password)) throw Object.assign(new Error('Invalid credentials'),{code:'INVALID_CREDENTIALS'});
    return { accessToken: this.app.jwt.sign({ sub: rows[0].id, orgId: organizationId }, { expiresIn: this.config.jwtAccessTtl }), tokenType: 'Bearer' };
  }
  async createOtp({ destination, purpose, userId = null }) { const code=String(crypto.randomInt(100000,1000000)), expiresAt=new Date(Date.now()+600000); await this.db.query(`INSERT INTO otp_challenges(id,user_id,destination,purpose,code_hash,expires_at) VALUES(UUID_TO_BIN(?),UUID_TO_BIN(?),?,?,?,?)`,[crypto.randomUUID(),userId,destination,purpose,await hashSecret(code),expiresAt]); return {code,expiresAt}; }
  async consumeOtp({ destination, purpose, code }) { const [rows]=await this.db.query(`SELECT BIN_TO_UUID(id) id,code_hash,attempts FROM otp_challenges WHERE destination=? AND purpose=? AND consumed_at IS NULL AND expires_at>UTC_TIMESTAMP() ORDER BY created_at DESC LIMIT 1`,[destination,purpose]); const otp=rows[0]; if(!otp || otp.attempts>=5 || !await verifySecret(otp.code_hash,code)) { if(otp) await this.db.query('UPDATE otp_challenges SET attempts=attempts+1 WHERE id=UUID_TO_BIN(?)',[otp.id]); throw Object.assign(new Error('Invalid or expired OTP'),{code:'INVALID_OTP'}); } await this.db.query('UPDATE otp_challenges SET consumed_at=UTC_TIMESTAMP() WHERE id=UUID_TO_BIN(?)',[otp.id]); return true; }
}
