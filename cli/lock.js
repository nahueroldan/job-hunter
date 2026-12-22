import { mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

// Cada paso (IA más PDF) tarda como mucho 5 minutos y renueva el lock.
const VENCE = 15 * 60000;

/** Lock de archivo. Devuelve null si otra pasada está en curso. */
export function lock(path, expires = VENCE) {
  const owner = `${process.pid}-${Math.random()}`;
  mkdirSync(dirname(path), { recursive: true });
  const take = () => {
    try {
      writeFileSync(path, owner, { flag: "wx" });
      return true;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      return false;
    }
  };
  if (!take()) {
    if (Date.now() - statSync(path).mtimeMs < expires) return null;
    rmSync(path, { force: true });
    if (!take()) return null;
  }
  const mine = () => {
    try {
      return readFileSync(path, "utf8") === owner;
    } catch {
      return false;
    }
  };
  return {
    beat: () => mine() && utimesSync(path, new Date(), new Date()),
    release: () => mine() && rmSync(path),
  };
}
