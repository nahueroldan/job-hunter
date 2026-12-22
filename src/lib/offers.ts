import { fallida, porPreparar, SEGUIMIENTO } from '../../cli/rules.js';
import type { Db } from './db.ts';

export const TABS = { lista: 'Para revisar', puntuada: 'Otras', enviada: 'Enviadas', descartada: 'Descartadas' } as const;
export type Tab = keyof typeof TABS;

/** Estados que se muestran en "Enviadas" y se pueden elegir desde ahí. */
export const ENVIADAS: Record<string, string> = { enviada: 'Enviada', respondida: 'Respondieron', entrevista: 'Entrevista', rechazada: 'Rechazada' };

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
  intentos?: number;
  proximoIntento?: string;
  tiene_cv: boolean;
}

/** Qué está haciendo el worker de la Mac con la oferta. null: no le toca. */
export function workerStatus(o: Offer, minimo: number, ahora = Date.now()): 'procesando' | 'fallida' | null {
  if (o.estado !== 'nueva' && !(o.estado === 'puntuada' && porPreparar(o, minimo))) return null;
  return fallida(o, ahora) ? 'fallida' : 'procesando';
}

export async function listOffers(db: Db, tab: Tab): Promise<Offer[]> {
  const rows = await db.query<{ data: Offer; estado: string; tiene_cv: boolean }>(
    "SELECT data, estado, cv IS NOT NULL AS tiene_cv FROM ofertas WHERE estado = ANY($1) ORDER BY (data->>'puntaje')::int DESC NULLS LAST",
    // "Otras" incluye las que todavía no se puntuaron (por ejemplo las pegadas desde el panel).
    // "Para revisar" muestra los envíos en curso o sin confirmar, para que no desaparezcan.
    [tab === 'puntuada' ? ['puntuada', 'nueva'] : tab === 'lista' ? ['lista', 'enviando'] : tab === 'enviada' ? Object.keys(ENVIADAS) : [tab]],
  );
  return rows.map((r) => ({ ...r.data, estado: r.estado, tiene_cv: r.tiene_cv }));
}

export async function countByTab(db: Db): Promise<Record<string, number>> {
  const rows = await db.query<{ estado: string; n: number }>('SELECT estado, count(*)::int AS n FROM ofertas GROUP BY estado');
  return Object.fromEntries(rows.map((r) => [r.estado, Number(r.n)]));
}

const ACTIONS: Record<string, string | null> = {
  guardar: null, preparar: null, reintentar: null, enviada: 'enviada', corregir: 'corregir', descartada: 'descartada', restaurar: 'restaurar',
  ...Object.fromEntries(SEGUIMIENTO.map((s) => [s, s])),
};

export type ActionResult = 'ok' | 'invalida' | 'no_encontrada' | 'en_envio' | 'no_permitida';

export async function applyAction(db: Db, id: string, action: string, message: string | null): Promise<ActionResult> {
  if (!Object.hasOwn(ACTIONS, action)) return 'invalida';
  const status = ACTIONS[action];
  const patch: Record<string, string | boolean> = {};
  if (message !== null) patch.mensaje = message.replace(/\r\n/g, '\n').slice(0, 5000);
  if (action === 'preparar') patch.pedida = true;
  // Pedirlo de nuevo reinicia la cuenta de intentos del worker.
  const reset = action === 'preparar' || action === 'reintentar' ? ['intentos', 'proximoIntento'] : [];
  if (status === 'enviada') patch.fecha = new Date().toISOString();
  // Restaurar vuelve a "Para revisar" solo si ya tenía mensaje; si no, a "Otras".
  // A un estado de seguimiento solo se llega desde "enviada" o desde otro; de ahí solo se sale a otro o a "enviada",
  // para que no se pueda volver a preparar ni enviar. Volver a "enviada" es `corregir`, que solo ofrece esa pestaña:
  // así "Ya me postulé" desde una pestaña vieja no borra el seguimiento. Una enviada tampoco se descarta,
  // porque desde Descartadas se podría restaurar y reenviar.
  const rows = await db.query(
    `UPDATE ofertas SET estado = CASE
         WHEN $2::text = 'restaurar' THEN (CASE WHEN data ? 'mensaje' THEN 'lista' ELSE 'puntuada' END)
         WHEN $2::text = 'corregir' THEN 'enviada'
         ELSE COALESCE($2::text, estado) END,
       data = (data - $4::text[]) || CASE
         WHEN estado = ANY($5::text[]) THEN $3::jsonb - 'fecha' - 'mensaje'
         WHEN estado = 'enviada' THEN $3::jsonb - 'fecha'
         ELSE $3::jsonb END,
         -- Guardar un envío sin confirmar no reinicia la espera de 5 minutos.
         actualizado = CASE WHEN estado = 'enviando' THEN actualizado ELSE now() END
     WHERE id = $1 AND (estado <> 'enviando' OR actualizado < now() - interval '5 minutes')
       AND CASE
         WHEN $2::text = 'corregir' OR $2::text = ANY($5::text[]) THEN estado = 'enviada' OR estado = ANY($5::text[])
         WHEN $2::text = 'descartada' THEN estado <> 'enviada' AND estado <> ALL($5::text[])
         ELSE estado <> ALL($5::text[]) END
       -- En seguimiento el mensaje no se guarda: si llega uno distinto, se rechaza en vez de perderlo sin avisar.
       AND (estado <> ALL($5::text[]) OR $3::jsonb->>'mensaje' IS NULL
         OR btrim(left(regexp_replace(COALESCE(data->>'mensaje', ''), E'\\r\\n?', E'\\n', 'g'), 5000), E'\\n') = btrim($3::jsonb->>'mensaje', E'\\n'))
     RETURNING id`,
    [id, status, JSON.stringify(patch), reset, SEGUIMIENTO],
  );
  if (rows.length) return 'ok';
  // Un envío reciente no se toca: cambiarle el estado permitiría mandarlo dos veces.
  const [current] = await db.query<{ estado: string }>('SELECT estado FROM ofertas WHERE id = $1', [id]);
  if (!current) return 'no_encontrada';
  return current.estado === 'enviando' ? 'en_envio' : 'no_permitida';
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
