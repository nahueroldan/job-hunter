// Login con Google (OIDC, código + PKCE) y allowlist. Sin imports de Astro para poder probarlo con node:test.
import { createHash, randomBytes } from 'node:crypto';
import type { Db } from './db.ts';

export const SESSION_TTL_SECONDS = 30 * 24 * 3600;
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

/** ADMIN_EMAILS separada por comas. Vacía o ausente: nadie entra. */
export function isAllowed(email: string, allowlist: string | undefined): boolean {
  const list = (allowlist ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  return list.includes(email.trim().toLowerCase());
}

/** Devuelve el email solo si todos los claims del id_token son válidos. */
export function verifiedEmail(claims: unknown, clientId: string, now: Date): string | null {
  const c = (claims ?? {}) as Record<string, unknown>;
  const ok =
    typeof c.iss === 'string' &&
    GOOGLE_ISSUERS.includes(c.iss) &&
    c.aud === clientId &&
    typeof c.exp === 'number' &&
    c.exp * 1000 > now.getTime() &&
    c.email_verified === true &&
    typeof c.email === 'string' &&
    c.email !== '';
  return ok ? (c.email as string).toLowerCase() : null;
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** En la base queda solo el SHA-256 del token. */
export async function createSession(db: Db, email: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.query('DELETE FROM sessions WHERE expires_at <= now()');
  await db.query('INSERT INTO sessions (token_hash, email, expires_at) VALUES ($1, $2, now() + make_interval(secs => $3))', [
    hash(token),
    email,
    SESSION_TTL_SECONDS,
  ]);
  return token;
}

export async function sessionEmail(db: Db, token: string): Promise<string | null> {
  const rows = await db.query<{ email: string }>('SELECT email FROM sessions WHERE token_hash = $1 AND expires_at > now()', [hash(token)]);
  return rows[0]?.email ?? null;
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [hash(token)]);
}

/** Solo http sobre loopback (desarrollo) usa cookies sin Secure ni prefijo __Host-. */
const isLocal = (url: URL) => url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
export const cookieName = (url: URL, name: string): string => (isLocal(url) ? name : `__Host-${name}`);
export const cookieOptions = (url: URL, maxAge: number) => ({ httpOnly: true, secure: !isLocal(url), sameSite: 'lax' as const, path: '/', maxAge });
