import { execFile, execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { scoreOffers, writeApplication } from "./ai.js";
import { buildPdf } from "./cv.js";
import { findEmail, search } from "./sources.js";
import { load, readJson, reserve, ROOT, save, saveCv, settle } from "./store.js";

const config = readJson("config.json");
const db = await load();
const all = () => Object.values(db);
const byStatus = (status) => all().filter((o) => o.estado === status);
const byScore = (a, b) => b.puntaje - a.puntaje;

async function buscar() {
  const offers = await search(config);
  const fresh = offers.filter((o) => !db[o.id]);
  for (const o of fresh) db[o.id] = { ...o, estado: "nueva" };
  await save(...fresh.map((o) => db[o.id]));
  console.log(`${offers.length} ofertas pasan los filtros, ${fresh.length} nuevas.`);
}

async function puntuar() {
  const pending = byStatus("nueva");
  const profile = readJson("profile.json");
  const failed = [];
  for (let i = 0; i < pending.length; i += 8) {
    const batch = pending.slice(i, i + 8);
    try {
      for (const r of await scoreOffers(config.modeloPuntaje, profile, batch)) {
        if (!batch.some((o) => o.id === r.id)) continue;
        Object.assign(db[r.id], { puntaje: r.puntaje, motivo: r.motivo, estado: "puntuada" });
      }
      await save(...batch.map((o) => db[o.id]));
    } catch (e) {
      failed.push(e.message);
    }
    console.log(`Puntuadas ${Math.min(i + 8, pending.length)}/${pending.length}`);
  }
  if (failed.length) console.log(`Fallaron ${failed.length} lotes (se reintentan la próxima): ${failed[0]}`);
  const good = byStatus("puntuada").filter((o) => o.puntaje >= config.puntajeMinimo);
  console.log(`${good.length} ofertas con ${config.puntajeMinimo} puntos o más sin preparar.`);
}

async function preparar() {
  const profile = readJson("profile.json");
  // Las pedidas desde el panel y las cargadas a mano se preparan sin mirar el puntaje.
  const wanted = (o) => o.pedida || o.modalidad === "manual";
  const queue = byStatus("puntuada")
    .filter((o) => wanted(o) || o.puntaje >= config.puntajeMinimo)
    .sort((a, b) => Number(wanted(b)) - Number(wanted(a)) || byScore(a, b))
    .slice(0, config.porTanda);
  const openings = all().filter((o) => o.mensaje).slice(-15).map((o) => o.mensaje.slice(0, 90));
  let ready = 0;
  for (const offer of queue) {
    console.log(`Preparando: ${offer.titulo} (${offer.empresa})`);
    try {
      const draft = await writeApplication(config.modeloRedaccion, profile, offer, openings);
      const pdf = await buildPdf(profile, offer.id, draft);
      Object.assign(offer, { asunto: draft.asunto, mensaje: draft.mensaje, resumen: draft.resumen, pdf, estado: "lista" });
      openings.push(draft.mensaje.slice(0, 90));
      // El CV primero: si falla, la oferta sigue `puntuada` y se vuelve a preparar.
      await saveCv(offer.id, pdf);
      await save(offer);
      ready++;
    } catch (e) {
      offer.estado = "puntuada";
      console.error(`  Falló, se reintenta la próxima: ${e.message}`);
    }
  }
  console.log(`${ready} postulaciones listas.`);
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
  for (const o of byStatus("enviada")) console.log(`${o.fecha.slice(0, 10)}  ${o.empresa} - ${o.titulo}`);
}

const commands = { todo, buscar, puntuar, preparar, revisar, agregar, estado };
const [name, ...args] = process.argv.slice(2);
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
