import { cookieName, isAllowed, sessionEmail } from './auth.ts';
import type { Db } from './db.ts';

/** Toda la app es privada. Solo estas dos rutas, por patrón enrutado, se atienden sin sesión. */
const PUBLIC_ROUTES = ['/api/auth/login', '/api/auth/callback'];

export const HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  // same-origin y no no-referrer: con no-referrer el navegador manda `Origin: null` en los POST.
  'Referrer-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000',
  'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
};

export interface GuardInput {
  request: Request;
  url: URL;
  routePattern: string;
  cookie: (name: string) => string | undefined;
  db: Db | null;
  allowlist: string | undefined;
}

/** null si la request puede seguir; si no, la respuesta de rechazo. */
export async function reject(i: GuardInput): Promise<Response | null> {
  const safe = ['GET', 'HEAD'].includes(i.request.method);
  if (!safe && i.request.headers.get('origin') !== i.url.origin) return new Response('Pedido rechazado', { status: 403 });
  if (PUBLIC_ROUTES.includes(i.routePattern)) return null;
  const token = i.cookie(cookieName(i.url, 'session'));
  const email = token && i.db ? await sessionEmail(i.db, token) : null;
  // La allowlist se revalida en cada request: quitar un email corta sus sesiones.
  if (email && isAllowed(email, i.allowlist)) return null;
  return safe ? new Response(null, { status: 302, headers: { Location: '/api/auth/login' } }) : new Response('Sesión vencida', { status: 401 });
}
