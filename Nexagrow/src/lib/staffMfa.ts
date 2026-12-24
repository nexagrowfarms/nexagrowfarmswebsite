import { createHmac, timingSafeEqual, createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { roles } from './roles';
import User, { type IUser } from './User';

// One independently provisioned Base32 authenticator key per MongoDB user ID.
export function staffKey(id: string): Buffer | null {
  const secret = JSON.parse(process.env.ADMIN_TOTP_KEYS || '{}')[id];
  return base32Key(secret);
}

export function base32Key(secret: unknown): Buffer | null {
  if (typeof secret !== 'string' || !/^[A-Z2-7]{32}$/.test(secret)) return null;
  const bits = [...secret].map(c => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from(bits.match(/.{8}/g)!.map(byte => parseInt(byte, 2)));
}

export function matchesCode(key: Buffer, step: number, code: string) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', key).update(counter).digest();
  const value = digest.readUInt32BE(digest[19] & 15) & 0x7fffffff;
  return timingSafeEqual(Buffer.from(String(value % 1000000).padStart(6, '0')), Buffer.from(code));
}

export async function verifyStaffCode(id: string, key: Buffer, code: unknown) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return false;
  const step = Math.floor(Date.now() / 30000);
  const staff = { _id: id, role: { $in: roles.filter(role => role !== 'user') }, emailVerified: true };
  const attempted = await User.updateOne({
    ...staff, $or: [{ lastAttempt: null }, { lastAttempt: { $lte: new Date(Date.now() - 5000) } }],
  }, { $set: { lastAttempt: new Date() } });
  if (!attempted.modifiedCount) return false;
  const matched = [step, step - 1, step + 1].find(t => matchesCode(key, t, code));
  if (!matched) return false;
  const used = await User.updateOne({
    ...staff, $or: [{ lastStep: null }, { lastStep: { $lt: matched } }],
  }, { $set: { lastStep: matched } });
  return used.modifiedCount === 1;
}

// A per-account encrypted enrollment is stored in MongoDB. Existing staff retain legacy keys.
function encryptionKey() {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw Error('Missing authentication secret');
  return createHash('sha256').update('nexagrow-mfa-v1:' + secret).digest();
}
export function sealSecret(id: string, secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(id));
  return [iv.toString('hex'), cipher.update(secret, 'utf8', 'hex') + cipher.final('hex'),
    cipher.getAuthTag().toString('hex')].join('.');
}
export function openSecret(id: string, sealed: string) {
  const [iv, body, tag] = sealed.split('.');
  const cipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'hex'));
  cipher.setAAD(Buffer.from(id));
  cipher.setAuthTag(Buffer.from(tag, 'hex'));
  return cipher.update(body, 'hex', 'utf8') + cipher.final('utf8');
}
export function newSecret() {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  return Array.from(randomBytes(32), b => alphabet[b & 31]).join('');
}
export async function enrolledKey(id: string): Promise<Buffer | null> {
  const legacy = staffKey(id);
  if (legacy) return legacy;
  if (!/^[a-f0-9]{24}$/.test(id)) return null;
  const user = await User.findById(id).select('+mfaSecret').lean<IUser | null>();
  return user?.mfaSecret ? base32Key(openSecret(id, user.mfaSecret)) : null;
}
