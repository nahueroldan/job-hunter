import type { APIRoute } from 'astro';
import { getDb } from '../../lib/db';
import { TABS, applyAction } from '../../lib/offers';

export const POST: APIRoute = async ({ request, redirect }) => {
  const db = getDb();
  if (!db) return new Response('Falta la base.', { status: 503 });
  const form = await request.formData();
  const [id, action, message, tab] = ['id', 'accion', 'mensaje', 'ver'].map((k) => form.get(k));
  if (typeof id !== 'string' || typeof action !== 'string') return new Response('Pedido inválido', { status: 400 });
  const result = await applyAction(db, id, action, typeof message === 'string' ? message : null);
  if (result === 'invalida') return new Response('Pedido inválido', { status: 400 });
  if (result === 'no_encontrada') return new Response('La oferta ya no existe', { status: 404 });
  if (result === 'en_envio') return new Response('Se está enviando. Probá en unos minutos.', { status: 409 });
  if (result === 'no_permitida') return new Response('La oferta cambió de estado y no se guardó nada. Si editaste el mensaje, copialo antes de recargar la página.', { status: 409 });
  if (request.headers.get('accept') === 'application/json') return new Response(null, { status: 204 });
  return redirect(`/?ver=${typeof tab === 'string' && Object.hasOwn(TABS, tab) ? tab : 'lista'}`, 303);
};
