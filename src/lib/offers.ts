import type { Db } from './db.ts';

export const TABS = { lista: 'Para revisar', puntuada: 'Otras', enviada: 'Enviadas', descartada: 'Descartadas' } as const;
export type Tab = keyof typeof TABS;

export interface Offer {
  id: string;
  estado: string;
  titulo: string;
  empresa: string;
  modalidad: string;
  salario: string | null;
  url: string | null;
  email: string | null;
  puntaje: number;
  motivo: string;
  asunto: string;
  mensaje: string;
  resumen: string;
  fecha?: string;
  pedida?: boolean;
  tiene_cv: boolean;
}

export async function listOffers(db: Db, tab: Tab): Promise<Offer[]> {
  const rows = await db.query<{ data: Offer; estado: string; tiene_cv: boolean }>(
    "SELECT data, estado, cv IS NOT NULL AS tiene_cv FROM ofertas WHERE estado = ANY($1) ORDER BY (data->>'puntaje')::int DESC NULLS LAST",
    // "Otras" incluye las que todavía no se puntuaron (por ejemplo las pegadas desde el panel).
    [tab === 'puntuada' ? ['puntuada', 'nueva'] : [tab]],
  );
  return rows.map((r) => ({ ...r.data, estado: r.estado, tiene_cv: r.tiene_cv }));
}

export async function countByTab(db: Db): Promise<Record<string, number>> {
  const rows = await db.query<{ estado: string; n: number }>('SELECT estado, count(*)::int AS n FROM ofertas GROUP BY estado');
  return Object.fromEntries(rows.map((r) => [r.estado, Number(r.n)]));
}

const ACTIONS: Record<string, string | null> = { guardar: null, preparar: null, enviada: 'enviada', descartada: 'descartada', restaurar: 'restaurar' };

export type ActionResult = 'ok' | 'invalida' | 'no_encontrada';

export async function applyAction(db: Db, id: string, action: string, message: string | null): Promise<ActionResult> {
  if (!Object.hasOwn(ACTIONS, action)) return 'invalida';
  const status = ACTIONS[action];
  const patch: Record<string, string | boolean> = {};
  if (message !== null) patch.mensaje = message.replace(/\r\n/g, '\n').slice(0, 5000);
  if (action === 'preparar') patch.pedida = true;
  if (status === 'enviada') patch.fecha = new Date().toISOString();
  // Restaurar vuelve a "Para revisar" solo si ya tenía mensaje; si no, a "Otras".
  const rows = await db.query(
    `UPDATE ofertas SET estado = CASE
         WHEN $2::text = 'restaurar' THEN (CASE WHEN data ? 'mensaje' THEN 'lista' ELSE 'puntuada' END)
         ELSE COALESCE($2::text, estado) END,
       data = data || $3::jsonb, actualizado = now()
     WHERE id = $1 RETURNING id`,
    [id, status, JSON.stringify(patch)],
  );
  return rows.length ? 'ok' : 'no_encontrada';
}

export interface NewOffer {
  titulo: string;
  empresa: string;
  url: string;
  descripcion: string;
}

/** Carga a mano (LinkedIn u otros). La Mac la puntúa y prepara en la próxima corrida. */
export async function addOffer(db: Db, o: NewOffer): Promise<boolean> {
  const [titulo, empresa, descripcion] = [o.titulo.trim().slice(0, 200), o.empresa.trim().slice(0, 200), o.descripcion.trim().slice(0, 20000)];
  if (!titulo || !empresa || !descripcion) return false;
  const id = `manual-${Date.now()}`;
  const data = {
    id, titulo, empresa, descripcion,
    url: safeHref(o.url.trim()),
    modalidad: 'manual', paises: [], salario: null,
    email: descripcion.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/)?.[0] ?? null,
  };
  await db.query("INSERT INTO ofertas (id, estado, data) VALUES ($1, 'nueva', $2::jsonb)", [id, JSON.stringify(data)]);
  return true;
}

export const safeHref = (url: string | null): string | null => (url && /^https?:\/\//i.test(url) ? url : null);
