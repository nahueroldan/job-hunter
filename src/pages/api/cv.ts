import type { APIRoute } from 'astro';
import { getDb } from '../../lib/db';

export const GET: APIRoute = async ({ url }) => {
  const db = getDb();
  const rows = await db?.query<{ cv: string }>("SELECT encode(cv, 'base64') AS cv FROM ofertas WHERE id = $1 AND cv IS NOT NULL", [
    url.searchParams.get('id') ?? '',
  ]);
  if (!rows?.[0]) return new Response('Sin CV', { status: 404 });
  return new Response(Buffer.from(rows[0].cv, 'base64'), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="CV.pdf"' },
  });
};
