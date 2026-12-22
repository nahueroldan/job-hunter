// Una pasada: busca si toca (días hábiles 9, 14 y 19), puntúa y prepara. Con --buscar busca igual.
import { scoreOffers, writeApplication } from "./ai.js";
import { buildPdf } from "./cv.js";
import { lock } from "./lock.js";
import { causa, pasada } from "./pipeline.js";
import { dailyQuota, searchMark } from "./schedule.js";
import { search } from "./sources.js";
import { insert, load, loadPending, openings, readJson, ROOT, saveCv, update } from "./store.js";

const log = (text) => console.log(`${new Date().toISOString()} ${text}`);
let held;
// launchd manda SIGTERM al descargar el agente o cerrar sesión.
process.once("SIGTERM", () => {
  held?.release();
  process.exit(143);
});
try {
  held = lock(`${ROOT}data/worker.lock`);
  if (held) {
    const config = readJson("config.json");
    await pasada(
      {
        auto: true,
        now: Date.now,
        config,
        log,
        beat: held.beat,
        profile: () => readJson("profile.json"),
        load: () => loadPending(config.puntajeMinimo),
        loadAll: load,
        openings,
        ...searchMark(`${ROOT}data/search.json`),
        quota: dailyQuota(`${ROOT}data/ai-calls.json`, config.llamadasPorDia),
        insert,
        update,
        saveCv,
        search,
        scoreOffers,
        writeApplication,
        buildPdf,
      },
      { search: process.argv.includes("--buscar") },
    );
  }
} catch (e) {
  log(`La pasada falló: ${causa(e)}`);
  process.exitCode = 1;
} finally {
  held?.release();
}
