import { Google } from 'arctic';
import { env } from './db';

export function googleClient(url: URL): { google: Google; clientId: string } | null {
  const { GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret, DATABASE_URL } = env();
  if (!id || !secret || !DATABASE_URL) return null;
  return { google: new Google(id, secret, `${url.origin}/api/auth/callback`), clientId: id };
}
