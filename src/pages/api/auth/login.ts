import { generateCodeVerifier, generateState } from 'arctic';
import type { APIRoute } from 'astro';
import { cookieName, cookieOptions } from '../../../lib/auth';
import { googleClient } from '../../../lib/google';

export const GET: APIRoute = ({ url, cookies, redirect }) => {
  const client = googleClient(url);
  if (!client) return new Response('Panel no configurado: faltan las variables de Google o de la base.', { status: 503 });
  const state = generateState();
  const verifier = generateCodeVerifier();
  cookies.set(cookieName(url, 'oauth'), `${state}.${verifier}`, cookieOptions(url, 600));
  return redirect(client.google.createAuthorizationURL(state, verifier, ['openid', 'email']).toString(), 302);
};
