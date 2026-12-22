import assert from "node:assert/strict";
import { test } from "node:test";
import { SEGUIMIENTO } from "../cli/rules.js";
import { pasada } from "../cli/pipeline.js";
import { applyAction, ENVIADAS, listOffers, workerStatus } from "../src/lib/offers.ts";
import { sendApplication } from "../src/lib/send.ts";

// La condición de transición vive en el SQL: acá se prueba lo que la app le pasa y cómo lee el resultado.
function fakeDb(estado) {
  const calls = [];
  return {
    calls,
    query: async (sql, params) => {
      calls.push({ sql, params });
      return sql.startsWith("SELECT") && estado ? [{ estado }] : [];
    },
  };
}

test("los estados de seguimiento son acciones válidas y validan la transición en el servidor", async () => {
  assert.deepEqual(Object.keys(ENVIADAS), ["enviada", ...SEGUIMIENTO]);
  for (const action of SEGUIMIENTO) {
    const db = fakeDb("lista");
    assert.equal(await applyAction(db, "1", action, null), "no_permitida");
    assert.equal(db.calls[0].params[1], action);
    assert.deepEqual(db.calls[0].params[4], SEGUIMIENTO);
    assert.match(db.calls[0].sql, /THEN estado = 'enviada' OR estado = ANY\(\$5::text\[\]\)/);
  }
  assert.equal(await applyAction(fakeDb("respondida"), "1", "restaurar", null), "no_permitida");
  assert.equal(await applyAction(fakeDb("enviando"), "1", "rechazada", null), "en_envio");
  assert.equal(await applyAction(fakeDb(null), "1", "entrevista", null), "no_encontrada");
});

test("la lista de enviadas incluye las que tienen respuesta", async () => {
  const db = fakeDb();
  await listOffers(db, "enviada");
  assert.deepEqual(db.calls[0].params[0], ["enviada", ...SEGUIMIENTO]);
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
