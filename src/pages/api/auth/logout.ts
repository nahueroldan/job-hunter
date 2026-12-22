import type { APIRoute } from 'astro';
import { cookieName, cookieOptions, deleteSession } from '../../../lib/auth';
import { getDb } from '../../../lib/db';

export const POST: APIRoute = async ({ url, cookies }) => {
  const name = cookieName(url, 'session');
  const token = cookies.get(name)?.value;
  const db = getDb();
  if (token && db) await deleteSession(db, token);
  cookies.delete(name, cookieOptions(url, 0));
  return new Response('Sesión cerrada.', { status: 200 });
};
