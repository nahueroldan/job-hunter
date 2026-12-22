import type { APIRoute } from 'astro';
import { getDb } from '../../lib/db';
import { addOffer } from '../../lib/offers';

export const POST: APIRoute = async ({ request, redirect }) => {
  const db = getDb();
  if (!db) return new Response('Falta la base.', { status: 503 });
  const form = await request.formData();
  const field = (name: string) => String(form.get(name) ?? '');
  const added = await addOffer(db, { titulo: field('titulo'), empresa: field('empresa'), url: field('url'), descripcion: field('descripcion') });
  return added ? redirect('/?ver=puntuada', 303) : new Response('Faltan el puesto, la empresa o el texto.', { status: 400 });
};
