// Buscar, puntuar y preparar. La base y la IA entran por `d` para que los usen cli.js, el worker y los tests.
// Con `d.auto` (worker) se cuentan los intentos; a mano se reintenta siempre.
import { anotarIntento, CONTADORES, disponible, MAX_INTENTOS, porPreparar, wanted } from "./rules.js";

const LOTE = 8;
// Dos fallas seguidas suelen ser falta de cuota o de red: no seguir gastando en esta pasada.
const MAX_SEGUIDAS = 2;

export async function buscar(d) {
  const offers = await d.search(d.config);
  const db = await d.loadAll();
  const fresh = offers.filter((o) => !db[o.id]).map((o) => ({ ...o, estado: "nueva" }));
  await d.insert(...fresh);
  d.log(`${offers.length} ofertas pasan los filtros, ${fresh.length} nuevas.`);
}

const pendientes = async (d, estado) =>
  Object.values(await d.load()).filter((o) => o.estado === estado && (!d.auto || disponible(o, d.now())));

/** Relee antes de gastar: en el panel la pueden haber descartado o cambiado durante la pasada. */
async function releer(d, offers, estado) {
  if (!d.auto) return offers;
  const actual = new Map((await pendientes(d, estado)).map((o) => [o.id, o]));
  return offers.flatMap((o) => actual.get(o.id) ?? []);
}

/** Anota el intento. Devuelve las que siguen en `estado`; las demás no se procesan. */
async function intentar(d, offers, estado) {
  d.beat?.();
  if (!d.auto) return offers;
  const claimed = [];
  for (const o of offers) {
    anotarIntento(o, d.now());
    if (await d.update(o.id, estado, { intentos: o.intentos, proximoIntento: o.proximoIntento })) claimed.push(o);
  }
  return claimed;
}

/** Las que agotaron los intentos se muestran como fallidas sin esperar. Solo toca la fecha. */
async function cerrar(d, offers, estado) {
  if (!d.auto) return;
  for (const o of offers.filter((o) => o.intentos >= MAX_INTENTOS)) {
    await d.update(o.id, estado, { proximoIntento: new Date(d.now()).toISOString() });
  }
}

/** Tope diario del worker. A mano no hay tope. */
const hayCupo = (d) => !d.auto || d.quota.take();

const lotes = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

export async function puntuar(d) {
  const pending = await pendientes(d, "nueva");
  const failed = [];
  if (!pending.length) return { done: 0, failed };
  const profile = d.profile();
  // Las que ya fallaron van solas y al final, para que una mala no arrastre a las demás.
  const retried = d.auto ? pending.filter((o) => o.intentos) : [];
  const batches = [...lotes(pending.filter((o) => !retried.includes(o)), LOTE), ...lotes(retried, 1)];
  let done = 0;
  let seen = 0;
  let streak = 0;
  for (const planned of batches) {
    seen += planned.length;
    let batch = await releer(d, planned, "nueva");
    if (!batch.length) continue;
    if (!hayCupo(d)) return { done, failed, aborted: true, capped: true };
    try {
      batch = await intentar(d, batch, "nueva");
      if (!batch.length) continue;
      const results = await d.scoreOffers(d.config.modeloPuntaje, profile, batch);
      const omitted = [];
      for (const o of batch) {
        const r = results.find((x) => x.id === o.id);
        if (!r) omitted.push(o);
        else if (await d.update(o.id, "nueva", { puntaje: r.puntaje, motivo: r.motivo }, { to: "puntuada", remove: CONTADORES })) done++;
      }
      if (d.auto && omitted.length) {
        failed.push(new Error("respuesta incompleta"));
        await cerrar(d, omitted, "nueva");
      }
      streak = 0;
    } catch (e) {
      failed.push(e);
      await cerrar(d, batch, "nueva");
      streak++;
    }
    d.log(`Puntuadas ${seen}/${pending.length}`);
    if (d.auto && streak >= MAX_SEGUIDAS) return { done, failed, aborted: true };
  }
  return { done, failed };
}

export async function preparar(d) {
  const failed = [];
  const queue = (await pendientes(d, "puntuada"))
    .filter((o) => porPreparar(o, d.config.puntajeMinimo))
    .sort((a, b) => Number(wanted(b)) - Number(wanted(a)) || b.puntaje - a.puntaje)
    .slice(0, d.config.porTanda);
  if (!queue.length) return { done: 0, failed };
  const profile = d.profile();
  const openings = await d.openings();
  let done = 0;
  let streak = 0;
  for (const planned of queue) {
    const [offer] = await releer(d, [planned], "puntuada");
    if (!offer) continue;
    // Un borrador guardado ya está pagado: no gasta cupo.
    if (!offer.borrador && !hayCupo(d)) return { done, failed, capped: true };
    d.onPrepare?.(offer);
    try {
      if (!(await intentar(d, [offer], "puntuada")).length) continue;
      let draft = offer.borrador;
      if (!draft) {
        draft = await d.writeApplication(d.config.modeloRedaccion, profile, offer, openings);
        if (!(await d.update(offer.id, "puntuada", { borrador: draft }))) continue;
      }
      const pdf = await d.buildPdf(profile, offer.id, draft);
      // El CV primero: si falla, la oferta sigue `puntuada` y se vuelve a preparar.
      if (!(await d.saveCv(offer.id, pdf))) continue;
      const ready = { asunto: draft.asunto, mensaje: draft.mensaje, resumen: draft.resumen, pdf };
      if (!(await d.update(offer.id, "puntuada", ready, { to: "lista", remove: [...CONTADORES, "borrador"] }))) continue;
      openings.push(draft.mensaje.slice(0, 90));
      done++;
      streak = 0;
    } catch (e) {
      failed.push(e);
      d.onFail?.(e);
      await cerrar(d, [offer], "puntuada");
      if (d.auto && ++streak >= MAX_SEGUIDAS) return { done, failed, aborted: true };
    }
  }
  return { done, failed };
}

/** Sin datos personales: los mensajes de error pueden traer rutas o texto de la oferta. */
export const causa = (e) => String(e?.message).match(/^(claude falló \(código \w+\)|respuesta incompleta|Falta DATABASE_URL)/)?.[0] ?? String(e?.code ?? e?.name ?? "Error");

/** Una pasada del worker. Sin nada pendiente no lee el perfil ni llama a la IA. */
export async function pasada(d, { search = false } = {}) {
  const started = d.now();
  if (search || d.searchDue(started)) {
    try {
      d.searchTry(started);
      await buscar(d);
      d.searchDone(started);
    } catch (e) {
      d.log(`La búsqueda falló (${causa(e)}).`);
    }
    d.beat?.();
  }
  const scored = await puntuar(d);
  const prepared = scored.aborted ? { done: 0, failed: [] } : await preparar(d);
  const failed = [...scored.failed, ...prepared.failed];
  if (scored.capped || prepared.capped) d.log("Tope diario de llamadas a la IA alcanzado: sigue mañana.");
  if (scored.done || prepared.done || failed.length) {
    d.log(`Puntuadas ${scored.done}, preparadas ${prepared.done}, fallas ${failed.length}${failed.length ? ` (${[...new Set(failed.map(causa))].join(", ")})` : ""}.`);
  }
}
