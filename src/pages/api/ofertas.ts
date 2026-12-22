import type { APIRoute } from 'astro';
import { getDb } from '../../lib/db';
import { applyAction } from '../../lib/offers';

export const POST: APIRoute = async ({ request, redirect }) => {
  const db = getDb();
  if (!db) return new Response('Falta la base.', { status: 503 });
  const form = await request.formData();
  const [id, action, message] = [form.get('id'), form.get('accion'), form.get('mensaje')];
  if (typeof id !== 'string' || typeof action !== 'string') return new Response('Pedido inválido', { status: 400 });
  if (!(await applyAction(db, id, action, typeof message === 'string' ? message : null))) {
    return new Response('Pedido inválido', { status: 400 });
  }
  return redirect('/', 303);
};
