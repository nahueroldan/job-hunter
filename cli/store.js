import { neon } from "@neondatabase/serverless";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SEGUIMIENTO } from "./rules.js";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const readJson = (path) => JSON.parse(readFileSync(`${ROOT}${path}`, "utf8"));

function client() {
  if (!process.env.DATABASE_URL) throw new Error("Falta DATABASE_URL en .env");
  return neon(process.env.DATABASE_URL);
}

export async function load() {
  const rows = await client().query("SELECT id, estado, data FROM ofertas");
  return Object.fromEntries(rows.map((r) => [r.id, { ...r.data, estado: r.estado }]));
}

/** Solo lo que el worker puede tener que procesar: corre seguido y no conviene traer toda la base. */
export async function loadPending(minimo) {
  const rows = await client().query(
    `SELECT id, estado, data FROM ofertas WHERE estado = 'nueva' OR (estado = 'puntuada'
       AND (data->>'pedida' = 'true' OR data->>'modalidad' = 'manual' OR (data->>'puntaje')::numeric >= $1))`,
    [minimo],
  );
  return Object.fromEntries(rows.map((r) => [r.id, { ...r.data, estado: r.estado }]));
}

/** Comienzos de los últimos mensajes, para no repetir la apertura. */
export async function openings() {
  const rows = await client().query("SELECT left(data->>'mensaje', 90) AS inicio FROM ofertas WHERE data ? 'mensaje' ORDER BY actualizado DESC LIMIT 15");
  return rows.map((r) => r.inicio);
}

/** No pisa lo que ya se cerró desde el panel (enviada, con respuesta o descartada) ni un envío en curso. */
export async function save(...offers) {
  const sql = client();
  for (const { estado, ...data } of offers) {
    await sql.query(
      `INSERT INTO ofertas (id, estado, data) VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (id) DO UPDATE SET estado = EXCLUDED.estado, data = EXCLUDED.data, actualizado = now()
       WHERE ofertas.estado NOT IN ('enviada', 'descartada', 'enviando') AND ofertas.estado <> ALL($4::text[])`,
      [data.id, estado, JSON.stringify(data), SEGUIMIENTO],
    );
  }
}

/** Reserva atómica antes de mandar mail: false si el panel u otro proceso ya la tomó. */
export async function reserve(id) {
  const rows = await client().query("UPDATE ofertas SET estado = 'enviando', actualizado = now() WHERE id = $1 AND estado = 'lista' RETURNING id", [id]);
  return rows.length > 0;
}

/** Cierra una reserva: `enviada` si salió el mail, `lista` si falló. */
export async function settle(id, estado) {
  const patch = estado === "enviada" ? { fecha: new Date().toISOString() } : {};
  await client().query("UPDATE ofertas SET estado = $2, data = data || $3::jsonb, actualizado = now() WHERE id = $1 AND estado = 'enviando'", [id, estado, JSON.stringify(patch)]);
}

/** Cambia solo los campos dados y solo si la oferta sigue en `estado`; false si cambió. */
export async function update(id, estado, patch, { to = estado, remove = [] } = {}) {
  const rows = await client().query(
    "UPDATE ofertas SET estado = $3, data = (data - $4::text[]) || $5::jsonb, actualizado = now() WHERE id = $1 AND estado = $2 RETURNING id",
    [id, estado, to, remove, JSON.stringify(patch)],
  );
  return rows.length > 0;
}

/** Para las recién buscadas: nunca pisa una que ya existe. */
export async function insert(...offers) {
  const sql = client();
  for (const { estado, ...data } of offers) {
    await sql.query("INSERT INTO ofertas (id, estado, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (id) DO NOTHING", [data.id, estado, JSON.stringify(data)]);
  }
}

/** false si la oferta dejó de estar `puntuada`: no se toca el CV de una lista o enviada. */
export async function saveCv(id, path) {
  const rows = await client().query("UPDATE ofertas SET cv = decode($2, 'hex') WHERE id = $1 AND estado = 'puntuada' RETURNING id", [id, readFileSync(path).toString("hex")]);
  return rows.length > 0;
}
