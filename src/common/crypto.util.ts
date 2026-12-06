import * as crypto from 'crypto';

const SCRYPT_KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto
    .scryptSync(password, salt, SCRYPT_KEYLEN)
    .toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash || !storedHash.includes(':')) {
    return false;
  }
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) {
    return false;
  }
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

export function sha256Hex(input: Buffer | string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function hmacSha256Base64(
  input: Buffer | string,
  secret: string,
): string {
  return crypto.createHmac('sha256', secret).update(input).digest('base64');
}

export function signSessionValue(sessionId: string, secret: string): string {
  const sig = crypto
    .createHmac('sha256', secret)
    .update(sessionId)
    .digest('base64url');
  return `${sessionId}.${sig}`;
}

export function verifySignedSessionValue(
  signedValue: string | undefined,
  secret: string,
): string | null {
  if (!signedValue || !signedValue.includes('.')) {
    return null;
  }
  const lastDot = signedValue.lastIndexOf('.');
  const sessionId = signedValue.slice(0, lastDot);
  const providedSig = signedValue.slice(lastDot + 1);
  if (!sessionId || !providedSig) {
    return null;
  }
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(sessionId)
    .digest('base64url');

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  return sessionId;
}
