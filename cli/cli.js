import { execFile, execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { scoreOffers, writeApplication } from "./ai.js";
import { buildPdf } from "./cv.js";
import { lock } from "./lock.js";
import * as pipeline from "./pipeline.js";
import { SEGUIMIENTO } from "./rules.js";
import { findEmail, search } from "./sources.js";
import { insert, load, readJson, reserve, ROOT, save, saveCv, settle, update } from "./store.js";

const config = readJson("config.json");
const [name, ...args] = process.argv.slice(2);
// Los que gastan IA no corren a la vez que el worker. El lock se toma antes de leer la base.
let held;
if (["todo", "puntuar", "preparar"].includes(name)) {
  held = lock(`${ROOT}data/worker.lock`);
  if (!held) {
    console.error("El worker está en curso. Probá en unos minutos.");
    process.exit(1);
  }
  process.once("exit", held.release);
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => {
      process.exit(1);
    });
  }
}
const db = await load();
const all = () => Object.values(db);
const byStatus = (status) => all().filter((o) => o.estado === status);
const byScore = (a, b) => b.puntaje - a.puntaje;

const deps = {
  config,
  log: (text) => console.log(text),
  now: Date.now,
  profile: () => readJson("profile.json"),
  load: async () => db,
  loadAll: async () => db,
  openings: async () => all().filter((o) => o.mensaje).slice(-15).map((o) => o.mensaje.slice(0, 90)),
  insert: async (...offers) => {
    for (const o of offers) db[o.id] = o;
    await insert(...offers);
  },
  update: async (id, estado, patch, options = {}) => {
    if (!(await update(id, estado, patch, options))) return false;
    Object.assign(db[id], patch, { estado: options.to ?? estado });
    for (const key of options.remove ?? []) delete db[id][key];
    return true;
  },
  beat: () => held?.beat(),
  saveCv,
  search,
  scoreOffers,
  writeApplication,
  buildPdf,
  onPrepare: (o) => console.log(`Preparando: ${o.titulo} (${o.empresa})`),
  onFail: (e) => console.error(`  Falló, se reintenta la próxima: ${e.message}`),
};

const buscar = () => pipeline.buscar(deps);

async function puntuar() {
  const { failed } = await pipeline.puntuar(deps);
  if (failed.length) console.log(`Fallaron ${failed.length} lotes (se reintentan la próxima): ${failed[0].message}`);
  const good = byStatus("puntuada").filter((o) => o.puntaje >= config.puntajeMinimo);
  console.log(`${good.length} ofertas con ${config.puntajeMinimo} puntos o más sin preparar.`);
}

async function preparar() {
  const { done } = await pipeline.preparar(deps);
  console.log(`${done} postulaciones listas.`);
}

async function todo() {
  await buscar();
  await puntuar();
  await preparar();
}

function editText(text) {
  const file = `${ROOT}data/mensaje.txt`;
  writeFileSync(file, text);
  const [editor, ...flags] = (process.env.EDITOR ?? "nano").split(" ");
  execFileSync(editor, [...flags, file], { stdio: "inherit" });
  return readFileSync(file, "utf8").trim();
}

async function revisar() {
  const queue = byStatus("lista").sort(byScore);
  if (!queue.length) return console.log("No hay postulaciones para revisar.");
  let rl = createInterface({ input: process.stdin, output: process.stdout });
  const mark = async (o, estado) => {
    Object.assign(o, { estado, fecha: new Date().toISOString() });
    await save(o);
  };
  for (const [i, o] of queue.entries()) {
    let next = false;
    while (!next) {
      Object.assign(o, (await load())[o.id]);
      if (o.estado !== "lista") break;
      console.log(`\n=== ${i + 1}/${queue.length} [${o.puntaje}] ${o.titulo} - ${o.empresa}`);
      console.log(`${o.modalidad} ${o.salario ?? ""}\n${o.motivo}\n${o.url ?? ""}`);
      console.log(`\nResumen del CV: ${o.resumen}\n\nAsunto: ${o.asunto}\n${o.mensaje}\n\nCV: ${o.pdf}`);
      const via = o.email ? `enviar mail a ${o.email}` : "abrir la oferta y copiar el mensaje";
      const key = (await rl.question(`[a] ${via}  [e] editar  [c] ver CV  [s] saltar  [d] descartar  [q] salir: `)).trim().toLowerCase();
      if (key === "q") return rl.close();
      const current = (await load())[o.id];
      if (current.estado !== "lista" || current.mensaje !== o.mensaje) {
        console.log("Cambió en el panel: te la muestro de nuevo.");
        continue;
      }
      if (key === "s") next = true;
      else if (key === "d") {
        await mark(o, "descartada");
        next = true;
      } else if (key === "c") execFile("open", [o.pdf]);
      else if (key === "e") {
        rl.close();
        o.mensaje = editText(o.mensaje);
        await save(o);
        rl = createInterface({ input: process.stdin, output: process.stdout });
      } else if (key === "a" && o.email) {
        if (!(await reserve(o.id))) {
          console.log("Cambió en el panel: no se envía.");
          continue;
        }
        let notSent = () => true; // si falla antes de cargar mail.js, no salió nada
        try {
          const { sendMail, wasNotSent } = await import("./mail.js");
          const profile = readJson("profile.json");
          notSent = wasNotSent;
          await sendMail({ to: o.email, subject: o.asunto, text: o.mensaje, pdf: o.pdf, fromName: profile.nombre });
        } catch (e) {
          if (notSent(e)) {
            console.error(`No se envió: ${e.message}`);
            await settle(o.id, "lista");
          } else {
            console.error(`Envío sin confirmar (${e.message}): revisá los Enviados de Gmail y marcala en el panel.`);
            next = true;
          }
          continue;
        }
        console.log("Enviada.");
        next = true;
        await settle(o.id, "enviada").catch((e) => console.error(`Se envió, pero no se pudo registrar (${e.message}). Marcala en el panel.`));
      } else if (key === "a") {
        execFileSync("pbcopy", { input: o.mensaje });
        if (o.url) execFile("open", [o.url]);
        execFile("open", ["-R", o.pdf]);
        const done = await rl.question("Mensaje copiado. ¿Ya te postulaste? [s/N]: ");
        if (done.trim().toLowerCase() === "s") await mark(o, "enviada");
        next = true;
      }
    }
  }
  rl.close();
}

// Para ofertas de LinkedIn u otros sitios: pegás el texto en un archivo y se carga.
async function agregar([file, titulo, empresa, url]) {
  if (!file || !existsSync(file) || !titulo || !empresa) {
    throw new Error('Uso: npm run agregar -- oferta.txt "Título" "Empresa" [url]');
  }
  const descripcion = readFileSync(file, "utf8").trim();
  const id = `manual-${Date.now()}`;
  db[id] = { id, titulo, empresa, url: url ?? null, modalidad: "manual", paises: [], salario: null, email: findEmail(descripcion), descripcion, estado: "nueva" };
  await save(db[id]);
  console.log(`Agregada${db[id].email ? ` (mail: ${db[id].email})` : ""}. Seguí con: npm run puntuar`);
}

function estado() {
  const count = {};
  for (const o of all()) count[o.estado] = (count[o.estado] ?? 0) + 1;
  console.table(count);
  for (const o of all().filter((o) => o.estado === "enviada" || SEGUIMIENTO.includes(o.estado))) {
    console.log(`${o.fecha.slice(0, 10)}  ${o.empresa} - ${o.titulo}${o.estado === "enviada" ? "" : ` (${o.estado})`}`);
  }
}

const commands = { todo, buscar, puntuar, preparar, revisar, agregar, estado };
if (!commands[name]) {
  console.log(`Comandos: ${Object.keys(commands).join(", ")}`);
  process.exit(1);
}
try {
  await commands[name](args);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
