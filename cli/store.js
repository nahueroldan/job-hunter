import { neon } from "@neondatabase/serverless";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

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

/** No pisa lo que ya se cerró desde el panel (enviada o descartada) ni un envío en curso. */
export async function save(...offers) {
  const sql = client();
  for (const { estado, ...data } of offers) {
    await sql.query(
      `INSERT INTO ofertas (id, estado, data) VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (id) DO UPDATE SET estado = EXCLUDED.estado, data = EXCLUDED.data, actualizado = now()
       WHERE ofertas.estado NOT IN ('enviada', 'descartada', 'enviando')`,
      [data.id, estado, JSON.stringify(data)],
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

export async function saveCv(id, path) {
  await client().query("UPDATE ofertas SET cv = decode($2, 'hex') WHERE id = $1", [id, readFileSync(path).toString("hex")]);
}
