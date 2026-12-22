import assert from "node:assert/strict";
import { mkdtempSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { lock } from "../cli/lock.js";
import { causa, pasada } from "../cli/pipeline.js";
import { dailyQuota, lastSlot, searchMark } from "../cli/schedule.js";
import { applyAction, workerStatus } from "../src/lib/offers.ts";

const HORA = 3600000;

/** Base e IA falsas: `rows` es la tabla y `calls` cuenta las llamadas a la IA. */
function fake(offers, over = {}) {
  const rows = Object.fromEntries(offers.map((o) => [o.id, o]));
  const calls = { score: [], write: [] };
  let now = 1e12;
  const d = {
    auto: true,
    now: () => now,
    advance: (ms) => (now += ms),
    config: { puntajeMinimo: 50, porTanda: 2 },
    log: () => {},
    profile: () => ({}),
    load: async () => structuredClone(rows),
    loadAll: async () => structuredClone(rows),
    openings: async () => [],
    searchDue: () => false,
    searchTry: () => {},
    searchDone: () => {},
    insert: async (...list) => list.forEach((o) => (rows[o.id] ??= structuredClone(o))),
    update: async (id, estado, patch, { to = estado, remove = [] } = {}) => {
      if (rows[id]?.estado !== estado) return false;
      Object.assign(rows[id], structuredClone(patch), { estado: to });
      for (const key of remove) delete rows[id][key];
      return true;
    },
    saveCv: async (id) => rows[id].estado === "puntuada",
    quota: { take: () => true },
    search: async () => assert.fail("no debe buscar"),
    scoreOffers: async (_m, _p, batch) => {
      calls.score.push(batch.map((o) => o.id));
      return batch.map((o) => ({ id: o.id, puntaje: o.id.startsWith("baja") ? 10 : 80, motivo: "m" }));
    },
    writeApplication: async (_m, _p, offer) => {
      calls.write.push(offer.id);
      return { asunto: "a", mensaje: "hola", resumen: "r", destacadas: [] };
    },
    buildPdf: async () => "cv.pdf",
    ...over,
  };
  return { d, rows, calls };
}
const offer = (id, over) => ({ id, estado: "nueva", ...over });

test("sin pendientes no llama a la IA ni lee el perfil", async () => {
  const { d, calls } = fake([offer("1", { estado: "lista" }), offer("2", { estado: "puntuada", puntaje: 10 })], {
    profile: () => assert.fail("no debe leer el perfil"),
  });
  await pasada(d);
  assert.deepEqual(calls, { score: [], write: [] });
});

test("puntúa, prepara solo las que superan el mínimo y respeta porTanda", async () => {
  const { d, rows, calls } = fake([offer("1"), offer("2"), offer("3"), offer("baja")]);
  await pasada(d);
  assert.equal(calls.write.length, 2);
  assert.equal(rows.baja.estado, "puntuada");
  await pasada(d);
  assert.equal(calls.write.length, 3);
  assert.ok(["1", "2", "3"].every((id) => rows[id].estado === "lista" && rows[id].intentos === undefined));
});

test("una oferta que falla se intenta 3 veces, separadas, y queda fallida", async () => {
  let tries = 0;
  const { d, rows } = fake([offer("1", { estado: "puntuada", puntaje: 90 })], {
    writeApplication: async () => {
      tries++;
      throw new Error("claude falló (código 1): x");
    },
  });
  await pasada(d);
  await pasada(d);
  assert.equal(tries, 1, "no reintenta enseguida");
  assert.equal(workerStatus(rows["1"], 50, d.now()), "procesando");
  for (let i = 0; i < 10; i++) {
    d.advance(12 * HORA);
    await pasada(d);
  }
  assert.equal(tries, 3);
  assert.equal(rows["1"].estado, "puntuada");
  assert.equal(workerStatus(rows["1"], 50, d.now()), "fallida");
});

test("una oferta que la IA omite o un corte a mitad también cuentan como intento", async () => {
  let tries = 0;
  const { d, rows } = fake([offer("1")], { scoreOffers: async () => (tries++, []) });
  for (let i = 0; i < 10; i++) {
    await pasada(d);
    d.advance(12 * HORA);
  }
  assert.equal(tries, 3);
  assert.equal(workerStatus(rows["1"], 50, d.now()), "fallida");

  const cut = fake([offer("2")], {});
  cut.d.scoreOffers = async () => {
    assert.equal(cut.rows["2"].intentos, 1, "el intento se anota antes de llamar");
    return [];
  };
  await pasada(cut.d);
});

test("sin cuota corta la pasada tras dos fallas seguidas", async () => {
  let tries = 0;
  const offers = Array.from({ length: 40 }, (_, i) => offer(String(i)));
  const { d, rows } = fake(offers, {
    scoreOffers: async () => {
      tries++;
      throw new Error("sin cuota");
    },
  });
  await pasada(d);
  assert.equal(tries, 2);
  assert.equal(rows["39"].intentos, undefined);
});

test("no gasta en una oferta descartada durante la pasada", async () => {
  const { d, rows, calls } = fake([offer("1", { estado: "puntuada", puntaje: 90 }), offer("2", { estado: "puntuada", puntaje: 60 })]);
  const write = d.writeApplication;
  d.writeApplication = async (...args) => {
    rows["2"].estado = "descartada";
    return write(...args);
  };
  await pasada(d);
  assert.deepEqual(calls.write, ["1"]);
});

test("--buscar fuerza la búsqueda", async () => {
  const { d, rows } = fake([], { search: async () => [{ id: "nueva-1" }] });
  await pasada(d, { search: true });
  assert.equal(rows["nueva-1"].estado, "lista");
});

test("el log no incluye el detalle del error", () => {
  assert.equal(causa(new Error("claude falló (código 1): detalle privado")), "claude falló (código 1)");
  assert.equal(causa(new Error("Command failed: /Users/x/CV Nombre.pdf")), "Error");
});

test("el lock no se solapa y vence", () => {
  const dir = mkdtempSync(join(tmpdir(), "jh-"));
  const path = join(dir, "worker.lock");
  const first = lock(path);
  assert.equal(lock(path), null);
  utimesSync(path, new Date(0), new Date(0));
  const second = lock(path);
  assert.ok(second);
  first.release();
  assert.equal(lock(path), null, "el dueño viejo no libera el lock ajeno");
  second.release();
  assert.ok(lock(path));
  rmSync(dir, { recursive: true });
});

test("reintentar desde el panel borra los intentos", async () => {
  let params;
  const db = { query: async (_sql, p) => ((params = p), [{ id: "1" }]) };
  assert.equal(await applyAction(db, "1", "reintentar", null), "ok");
  assert.deepEqual(params[3], ["intentos", "proximoIntento"]);
  await applyAction(db, "1", "guardar", "x");
  assert.deepEqual(params[3], []);
});

const at = (day, hour, min = 0) => new Date(2026, 11, day, hour, min).getTime(); // 21/12/2026 es lunes

test("las franjas son 9, 14 y 19 de días hábiles", () => {
  assert.equal(lastSlot(at(21, 9)), at(21, 9));
  assert.equal(lastSlot(at(21, 18, 59)), at(21, 14));
  assert.equal(lastSlot(at(22, 8, 59)), at(21, 19));
  assert.equal(lastSlot(at(21, 8)), at(18, 19));
  assert.equal(lastSlot(at(20, 12)), at(18, 19));
});

test("busca una vez por franja, también tras dormir, y la marca persiste", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jh-"));
  const path = join(dir, "data", "search.json");
  let searches = 0;
  const { d } = fake([], { ...searchMark(path), search: async () => (searches++, []) });
  const run = async (time) => {
    d.now = () => time;
    Object.assign(d, searchMark(path)); // como un proceso nuevo
    await pasada(d);
    return searches;
  };
  assert.equal(await run(at(21, 9, 5)), 1);
  assert.equal(await run(at(21, 13, 50)), 1);
  assert.equal(await run(at(21, 14)), 2);
  assert.equal(await run(at(23, 11)), 3, "varias franjas perdidas: una sola");
  assert.equal(await run(at(23, 11, 15)), 3);
  rmSync(dir, { recursive: true });
});

test("una búsqueda fallida se reintenta hasta 3 veces por franja y no frena lo pendiente", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jh-"));
  let searches = 0;
  let broken = true;
  const { d, rows } = fake([offer("1")], {
    ...searchMark(join(dir, "search.json")),
    search: async () => {
      searches++;
      if (broken) throw new Error("sin red");
      return [];
    },
  });
  let time = at(21, 9);
  d.now = () => time;
  for (let i = 0; i < 6; i++) await pasada(d);
  assert.equal(searches, 3);
  assert.equal(rows["1"].estado, "lista");
  time = at(21, 14);
  await pasada(d);
  broken = false;
  await pasada(d);
  await pasada(d);
  assert.equal(searches, 5, "tras terminar bien no repite");
  rmSync(dir, { recursive: true });
});

test("no pisa una oferta que cambió mientras trabajaba", async () => {
  for (const estado of ["lista", "enviando", "enviada"]) {
    const { d, rows } = fake([offer("1", { estado: "puntuada", puntaje: 90 })]);
    d.writeApplication = async () => {
      Object.assign(rows["1"], { estado, mensaje: "del panel" });
      return { asunto: "a", mensaje: "nuevo", resumen: "r" };
    };
    d.saveCv = async () => assert.fail("no debe tocar el CV");
    await pasada(d);
    assert.equal(rows["1"].estado, estado);
    assert.equal(rows["1"].mensaje, "del panel");
  }
  const { d, rows } = fake([offer("2")]);
  d.scoreOffers = async () => {
    Object.assign(rows["2"], { estado: "enviada", pedida: true });
    return [{ id: "2", puntaje: 90, motivo: "m" }];
  };
  await pasada(d);
  assert.equal(rows["2"].estado, "enviada");
  assert.equal(rows["2"].puntaje, undefined);
});

test("cerrar los intentos no pisa lo que se pidió desde el panel", async () => {
  const { d, rows } = fake([offer("1", { estado: "puntuada", puntaje: 90, intentos: 2 })]);
  d.writeApplication = async () => {
    rows["1"].pedida = true;
    throw new Error("falla");
  };
  await pasada(d);
  assert.equal(rows["1"].pedida, true);
  assert.equal(rows["1"].intentos, 3);
});

test("si falla el PDF, reintenta con el borrador guardado sin pagarlo de nuevo", async () => {
  const { d, rows, calls } = fake([offer("1", { estado: "puntuada", puntaje: 90 })]);
  d.buildPdf = async () => {
    throw new Error("Chrome");
  };
  await pasada(d);
  assert.equal(rows["1"].borrador.mensaje, "hola");
  d.buildPdf = async () => "cv.pdf";
  d.quota = { take: () => false };
  d.advance(12 * HORA);
  await pasada(d);
  assert.equal(calls.write.length, 1);
  assert.equal(rows["1"].estado, "lista");
  assert.equal(rows["1"].borrador, undefined);
});

test("el tope diario persiste, frena sin gastar intentos y se renueva al otro día", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jh-"));
  const path = join(dir, "ai-calls.json");
  let time = at(21, 10);
  const quota = () => dailyQuota(path, 2, () => time);
  const offers = [1, 2, 3].map((i) => offer(String(i), { estado: "puntuada", puntaje: 90 }));
  const { d, rows, calls } = fake(offers, { quota: quota() });
  d.config.porTanda = 10;
  await pasada(d);
  d.quota = quota();
  await pasada(d);
  assert.equal(calls.write.length, 2);
  assert.equal(rows["3"].intentos, undefined);
  time = at(22, 0, 1);
  await pasada(d);
  assert.equal(calls.write.length, 3);
  rmSync(dir, { recursive: true });
});
