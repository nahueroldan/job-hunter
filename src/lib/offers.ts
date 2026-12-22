import type { Db } from './db.ts';

export const TABS = { lista: 'Para revisar', enviada: 'Enviadas', descartada: 'Descartadas' } as const;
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
  tiene_cv: boolean;
}

export async function listOffers(db: Db, tab: Tab): Promise<Offer[]> {
  const rows = await db.query<{ data: Offer; estado: string; tiene_cv: boolean }>(
    "SELECT data, estado, cv IS NOT NULL AS tiene_cv FROM ofertas WHERE estado = $1 ORDER BY (data->>'puntaje')::int DESC NULLS LAST",
    [tab],
  );
  return rows.map((r) => ({ ...r.data, estado: r.estado, tiene_cv: r.tiene_cv }));
}

export async function countByTab(db: Db): Promise<Record<string, number>> {
  const rows = await db.query<{ estado: string; n: number }>('SELECT estado, count(*)::int AS n FROM ofertas GROUP BY estado');
  return Object.fromEntries(rows.map((r) => [r.estado, Number(r.n)]));
}

const ACTIONS: Record<string, string | null> = { guardar: null, enviada: 'enviada', descartada: 'descartada', restaurar: 'lista' };

/** Devuelve false si la acción no existe. Solo cambia ofertas que ya pasaron por `preparar`. */
export async function applyAction(db: Db, id: string, action: string, message: string | null): Promise<boolean> {
  if (!Object.hasOwn(ACTIONS, action)) return false;
  const status = ACTIONS[action];
  const patch: Record<string, string> = {};
  if (message !== null) patch.mensaje = message.replace(/\r\n/g, '\n').slice(0, 5000);
  if (status === 'enviada') patch.fecha = new Date().toISOString();
  await db.query(
    `UPDATE ofertas SET estado = COALESCE($2, estado), data = data || $3::jsonb, actualizado = now()
     WHERE id = $1 AND estado IN ('lista', 'enviada', 'descartada')`,
    [id, status, JSON.stringify(patch)],
  );
  return true;
}

export const safeHref = (url: string | null): string | null => (url && /^https?:\/\//i.test(url) ? url : null);
