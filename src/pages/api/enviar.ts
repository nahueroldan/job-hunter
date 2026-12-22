import type { APIRoute } from 'astro';
import { sendMail } from '../../../cli/mail.js';
import { env, getDb } from '../../lib/db';
import { sendApplication } from '../../lib/send';

export const POST: APIRoute = async ({ request }) => {
  const db = getDb();
  if (!db) return new Response('Falta la base.', { status: 503 });
  const form = await request.formData();
  const [id, message] = ['id', 'mensaje'].map((k) => form.get(k));
  if (typeof id !== 'string' || typeof message !== 'string') return new Response('Pedido inválido', { status: 400 });
  const { GMAIL_USER, GMAIL_APP_PASSWORD } = env();
  const { status, error } = await sendApplication(db, id, message, GMAIL_USER && GMAIL_APP_PASSWORD ? sendMail : null);
  return new Response(error ?? null, { status });
};
