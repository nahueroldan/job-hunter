import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const HORAS = [19, 14, 9];

/** Última franja de búsqueda (días hábiles, hora local) que ya empezó. */
export function lastSlot(now) {
  const day = new Date(now);
  for (;;) {
    if (day.getDay() % 6 !== 0) {
      for (const hour of HORAS) {
        const slot = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour).getTime();
        if (slot <= now) return slot;
      }
    }
    day.setDate(day.getDate() - 1);
    day.setHours(23, 59, 59, 999);
  }
}

const INTENTOS_POR_FRANJA = 3;

function state(path) {
  const read = () => {
    try {
      return JSON.parse(readFileSync(path, "utf8")) ?? {};
    } catch (e) {
      if (e.code !== "ENOENT" && e.name !== "SyntaxError") throw e;
      return {};
    }
  };
  const write = (value) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(value));
  };
  return { read, write };
}

/** Búsqueda de la franja: hasta 3 intentos, y queda hecha solo si termina bien. */
export function searchMark(path) {
  const { read, write } = state(path);
  return {
    searchDue: (now) => {
      const { slot, tries, done } = read();
      const current = lastSlot(now);
      return slot !== current || (!done && tries < INTENTOS_POR_FRANJA);
    },
    searchTry: (now) => {
      const { slot, tries, done } = read();
      const current = lastSlot(now);
      write(slot === current ? { slot, tries: tries + 1, done } : { slot: current, tries: 1 });
    },
    searchDone: (now) => write({ ...read(), slot: lastSlot(now), done: true }),
  };
}

/** Tope de llamadas a la IA por día local. `take` devuelve false si ya no queda. */
export function dailyQuota(path, limit, now = Date.now) {
  const { read, write } = state(path);
  return {
    take: () => {
      const day = new Date(now()).toDateString();
      const saved = read();
      const used = saved.day === day ? saved.used : 0;
      if (used >= limit) return false;
      write({ day, used: used + 1 });
      return true;
    },
  };
}
