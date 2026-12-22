import assert from "node:assert/strict";
import { test } from "node:test";
import { sendApplication } from "../src/lib/send.ts";

// Base falsa con una sola oferta: reproduce la condición de estado de cada UPDATE.
function fakeDb(over = {}) {
  const row = { estado: "lista", email: "rrhh@empresa.test", asunto: "Postulación", pdf: "/x/CV Ana Prueba.pdf", cv: "JVBERg==", ...over };
  return {
    row,
    query: async (sql, params) => {
      const from = sql.match(/AND estado = '(\w+)'/)[1];
      if (row.estado !== from) return [];
      row.estado = sql.match(/SET estado = '(\w+)'/)[1];
      if (params[1]) Object.assign(row, JSON.parse(params[1]));
      return [{ ...row }];
    },
  };
}

test("envía una sola vez, con destinatario, asunto y CV de la base", async () => {
  const db = fakeDb();
  const sent = [];
  const send = async (mail) => void sent.push(mail);
  const results = await Promise.all([sendApplication(db, "1", "Hola\r\nchau", send), sendApplication(db, "1", "Hola", send)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [204, 409]);
  assert.equal((await sendApplication(db, "1", "Hola", send)).status, 409);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], { to: "rrhh@empresa.test", subject: "Postulación", text: "Hola\nchau", fromName: "Ana Prueba", pdf: { filename: "CV Ana Prueba.pdf", content: Buffer.from("%PDF") } });
  assert.equal(db.row.estado, "enviada");
  assert.ok(db.row.fecha);
});

test("si el rechazo es seguro vuelve a lista y no expone el detalle", async (t) => {
  t.mock.method(console, "error", () => {});
  const db = fakeDb();
  for (const detail of [{ code: "EAUTH" }, { code: "EDNS" }, { code: "EENVELOPE", responseCode: 550 }]) {
    db.row.estado = "lista";
    const result = await sendApplication(db, "1", "Hola", async () => {
      throw Object.assign(new Error("credenciales secretas"), detail);
    });
    assert.equal(result.status, 502);
    assert.ok(!result.error.includes("secretas"));
    assert.equal(db.row.estado, "lista");
  }
  assert.equal(db.row.mensaje, "Hola");
});

test("ante un corte o timeout queda sin confirmar y no se puede reenviar", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const code of ["ETIMEDOUT", "ECONNECTION", "ESOCKET", undefined]) {
    const db = fakeDb();
    const result = await sendApplication(db, "1", "Hola", async () => {
      throw Object.assign(new Error("corte"), { code, command: "DATA" });
    });
    assert.match(result.error, /sin confirmar.*Enviados/i);
    assert.equal(db.row.estado, "enviando");
    assert.equal((await sendApplication(db, "1", "Hola", async () => assert.fail("no debe reenviar"))).status, 409);
  }
});

test("sin mail válido, CV, configuración o mensaje no se envía nada", async () => {
  const send = async () => assert.fail("no debe enviar");
  for (const over of [{ email: null }, { email: "a@x.test,b@x.test" }, { cv: null }]) {
    const db = fakeDb(over);
    assert.equal((await sendApplication(db, "1", "Hola", send)).status, 422);
    assert.equal(db.row.estado, "lista");
  }
  const untouched = { query: async () => assert.fail("no debe consultar") };
  assert.equal((await sendApplication(untouched, "1", "Hola", null)).status, 503);
  assert.equal((await sendApplication(untouched, "1", "  ", send)).status, 400);
  assert.equal((await sendApplication(untouched, "1", "a".repeat(5001), send)).status, 400);
});

test("si salió el mail pero no se pudo registrar, queda reservada", async () => {
  const db = fakeDb();
  const real = db.query;
  db.query = async (sql, params) => {
    if (sql.includes("'enviada'")) throw new Error("sin base");
    return real(sql, params);
  };
  assert.equal((await sendApplication(db, "1", "Hola", async () => {})).status, 500);
  assert.equal(db.row.estado, "enviando");
});
