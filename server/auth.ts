// Researcher authentication (server side only).
//   * One shared researcher password in the RESEARCHER_PASSWORD environment variable (set in the
//     Netlify UI; Netlify keeps it out of the site files and the browser). Compared in constant time.
//   * After login: an HMAC-SHA256-signed token in an HttpOnly, Secure, SameSite=Strict cookie scoped
//     to /api/researcher, 8 h lifetime. The signing key is SESSION_SECRET if set (optional), otherwise
//     derived from the password — changing the password therefore logs everybody out.
//   * Participant session tokens: random 256-bit values; only their SHA-256 is stored.

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const COOKIE_NAME = 'study2_researcher';
export const COOKIE_MAX_AGE_S = 8 * 3600;
export const MIN_PASSWORD_LENGTH = 12;

export const sha256Hex = (s: string) => createHash('sha256').update(s).digest('hex');

/** Constant-time password comparison (hashing first makes both sides equal length). */
export function checkPassword(given: string, expected: string): boolean {
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

export function researcherConfigProblem(env: Record<string, string | undefined>): string | null {
  const pw = env.RESEARCHER_PASSWORD ?? '';
  if (!pw) return 'RESEARCHER_PASSWORD is not set';
  if (pw.length < MIN_PASSWORD_LENGTH) return `RESEARCHER_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters`;
  return null;
}

/** Key for signing researcher cookies (and salting rate-limit buckets). */
export function signingKey(env: Record<string, string | undefined>): string {
  if (env.SESSION_SECRET && env.SESSION_SECRET.length >= 32) return env.SESSION_SECRET;
  return sha256Hex(`study2-cookie-key|${env.RESEARCHER_PASSWORD ?? ''}`);
}

const b64u = (b: Buffer) => b.toString('base64url');

export function signToken(payload: Record<string, unknown>, secret: string): string {
  const body = b64u(Buffer.from(JSON.stringify(payload)));
  const sig = b64u(createHmac('sha256', secret).update(body).digest());
  return `${body}.${sig}`;
}

export function verifyToken(token: string | undefined, secret: string, nowMs: number): { u: string; exp: number } | null {
  if (!token) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = createHmac('sha256', secret).update(body).digest();
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof p.u !== 'string' || typeof p.exp !== 'number' || p.exp < nowMs) return null;
    return p;
  } catch {
    return null;
  }
}

export function sessionCookie(token: string, secure: boolean): string {
  return `${COOKIE_NAME}=${token}; Path=/api/researcher; HttpOnly; SameSite=Strict; Max-Age=${COOKIE_MAX_AGE_S}${secure ? '; Secure' : ''}`;
}
export function clearCookie(secure: boolean): string {
  return `${COOKIE_NAME}=; Path=/api/researcher; HttpOnly; SameSite=Strict; Max-Age=0${secure ? '; Secure' : ''}`;
}

export function readCookie(header: string | null, name = COOKIE_NAME): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return undefined;
}

export function newSecretToken(): string {
  return randomBytes(32).toString('base64url');
}

export function tokenMatches(token: string, storedHash: string): boolean {
  const a = Buffer.from(sha256Hex(token), 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function randomCode(len: number): string {
  const bytes = randomBytes(len);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}
export function randomUint32(): number {
  return randomBytes(4).readUInt32BE(0);
}
