import type { APIRoute } from 'astro';
import { getDb } from '../../lib/db';

export const GET: APIRoute = async ({ url }) => {
  const db = getDb();
  const rows = await db?.query<{ cv: string; pdf: string | null }>("SELECT encode(cv, 'base64') AS cv, data->>'pdf' AS pdf FROM ofertas WHERE id = $1 AND cv IS NOT NULL", [
    url.searchParams.get('id') ?? '',
  ]);
  if (!rows?.[0]) return new Response('Sin CV', { status: 404 });
  // El nombre del archivo lo ve quien recibe la postulación.
  const name = rows[0].pdf?.split('/').pop() ?? 'CV.pdf';
  return new Response(Buffer.from(rows[0].cv, 'base64'), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="CV.pdf"; filename*=UTF-8''${encodeURIComponent(name)}` },
  });
};
