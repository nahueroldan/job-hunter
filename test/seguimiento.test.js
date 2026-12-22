import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SEGUIMIENTO } from "../cli/rules.js";
import { pasada } from "../cli/pipeline.js";
import { applyAction, ENVIADAS, listOffers, workerStatus } from "../src/lib/offers.ts";
import { sendApplication } from "../src/lib/send.ts";

// Las condiciones de transición viven en el SQL: se prueban contra un Postgres en memoria con el schema real.
const pg = new PGlite();
await pg.exec(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));
const real = { query: async (sql, params) => (await pg.query(sql, params)).rows };
const FECHA = "2026-01-02T00:00:00.000Z";

async function put(estado, mensaje = "hola\nchau") {
  await pg.query("INSERT INTO ofertas (id, estado, data) VALUES ('1', $1, $2::jsonb) ON CONFLICT (id) DO UPDATE SET estado = $1, data = $2::jsonb, actualizado = now()", [
    estado,
    JSON.stringify({ id: "1", mensaje, fecha: FECHA }),
  ]);
}
const get = async () => (await pg.query("SELECT estado, data FROM ofertas WHERE id = '1'")).rows[0];

/** El pedido se rechaza y la oferta queda igual. */
async function rejected(estado, action, message = null) {
  await put(estado);
  const before = await get();
  assert.equal(await applyAction(real, "1", action, message), "no_permitida", `${estado} ${action}`);
  assert.deepEqual(await get(), before);
}

async function accepted(estado, action, next, message = null) {
  await put(estado);
  assert.equal(await applyAction(real, "1", action, message), "ok", `${estado} ${action}`);
  const row = await get();
  assert.equal(row.estado, next);
  assert.equal(row.data.fecha, FECHA);
}

test("a seguimiento solo se llega desde enviada, y se pasa entre ellos o se corrige", async () => {
  assert.deepEqual(Object.keys(ENVIADAS), ["enviada", ...SEGUIMIENTO]);
  for (const action of SEGUIMIENTO) {
    for (const from of ["nueva", "puntuada", "lista", "descartada"]) await rejected(from, action);
    for (const from of ["enviada", ...SEGUIMIENTO]) await accepted(from, action, action);
  }
  for (const from of ["enviada", ...SEGUIMIENTO]) await accepted(from, "corregir", "enviada");
  for (const from of ["puntuada", "lista", "descartada"]) await rejected(from, "corregir");
});

test("una pestaña vieja no saca del seguimiento ni descarta una enviada", async () => {
  for (const from of SEGUIMIENTO) {
    for (const action of ["enviada", "descartada", "restaurar", "preparar", "reintentar", "guardar"]) await rejected(from, action);
  }
  await rejected("enviada", "descartada");
  await rejected("enviada", "descartada", "hola\nchau");
});

test("en seguimiento un mensaje distinto se rechaza, sin contar los fines de línea", async () => {
  for (const action of ["entrevista", "corregir"]) {
    await rejected("respondida", action, "texto editado");
    await accepted("respondida", action, action === "corregir" ? "enviada" : action, "hola\r\nchau");
  }
  await put("respondida", "\nhola\r\nchau");
  assert.equal(await applyAction(real, "1", "rechazada", "hola\r\nchau"), "ok");
  // Desde "enviada" el texto editado sí se guarda.
  await accepted("enviada", "respondida", "respondida", "texto editado");
  assert.equal((await get()).data.mensaje, "texto editado");
});

test("no_permitida, en_envio y no_encontrada se distinguen", async () => {
  await put("enviando");
  assert.equal(await applyAction(real, "1", "rechazada", null), "en_envio");
  assert.equal(await applyAction(real, "2", "entrevista", null), "no_encontrada");
});

test("la lista de enviadas incluye las que tienen respuesta", async () => {
  let asked;
  await listOffers({ query: async (_sql, params) => ((asked = params), []) }, "enviada");
  assert.deepEqual(asked[0], ["enviada", ...SEGUIMIENTO]);
});

test("el worker y el envío no tocan una oferta en seguimiento", async () => {
  const fail = async () => assert.fail("no debe procesar");
  const offers = Object.fromEntries(SEGUIMIENTO.map((estado) => [estado, { id: estado, estado, puntaje: 90, pedida: true }]));
  for (const o of Object.values(offers)) assert.equal(workerStatus(o, 50), null);
  await pasada({
    auto: true, now: Date.now, config: { puntajeMinimo: 50, porTanda: 5 }, log: () => {},
    searchDue: () => false, load: async () => offers,
    profile: fail, update: fail, scoreOffers: fail, writeApplication: fail,
  });
  for (const estado of SEGUIMIENTO) {
    const row = { estado };
    // El envío reserva solo desde `lista`.
    const db = { query: async (sql) => (sql.includes(`AND estado = '${row.estado}'`) ? assert.fail("no debe reservar") : []) };
    assert.equal((await sendApplication(db, "1", "Hola", fail)).status, 409);
  }
});
