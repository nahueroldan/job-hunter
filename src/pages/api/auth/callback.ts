import { decodeIdToken } from 'arctic';
import type { APIRoute } from 'astro';
import { SESSION_TTL_SECONDS, cookieName, cookieOptions, createSession, isAllowed, verifiedEmail } from '../../../lib/auth';
import { env, getDb } from '../../../lib/db';
import { googleClient } from '../../../lib/google';

export const GET: APIRoute = async ({ url, cookies, redirect }) => {
  const client = googleClient(url);
  const db = getDb();
  if (!client || !db) return new Response('Panel no configurado.', { status: 503 });

  const name = cookieName(url, 'oauth');
  const [state, verifier] = cookies.get(name)?.value.split('.') ?? [];
  cookies.delete(name, cookieOptions(url, 0)); // de un solo uso
  const code = url.searchParams.get('code');
  if (!code || !state || !verifier || url.searchParams.get('state') !== state) {
    return new Response('El pedido de acceso no es válido o venció.', { status: 400 });
  }

  let email: string | null = null;
  try {
    const tokens = await client.google.validateAuthorizationCode(code, verifier);
    email = verifiedEmail(decodeIdToken(tokens.idToken()), client.clientId, new Date());
  } catch {
    // Mismo 403 genérico que una cuenta fuera de la lista.
  }
  if (!email || !isAllowed(email, env().ADMIN_EMAILS)) return new Response('Esta cuenta no tiene acceso.', { status: 403 });

  cookies.set(cookieName(url, 'session'), await createSession(db, email), cookieOptions(url, SESSION_TTL_SECONDS));
  return redirect('/', 302);
};
