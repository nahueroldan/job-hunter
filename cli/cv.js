import { execFile } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";
import { ROOT } from "./store.js";

const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Las habilidades pedidas van primero. Lo que no está en el perfil se ignora. */
export function orderSkills(skills, highlighted) {
  const rank = (s) => {
    const i = highlighted.indexOf(s);
    return i === -1 ? highlighted.length : i;
  };
  return Object.entries(skills).map(([group, items]) => [group, [...items].sort((a, b) => rank(a) - rank(b))]);
}

// Formato apto ATS: una columna, sin tablas ni íconos, títulos estándar.
export function renderCv(profile, { resumen, destacadas = [] } = {}) {
  const jobs = profile.experiencia
    .map(
      (e) => `<h3>${esc(e.puesto)} - ${esc(e.empresa)}</h3><p class="d">${esc(e.periodo)}</p>
<ul>${e.logros.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`,
    )
    .join("");
  const skills = orderSkills(profile.habilidades, destacadas)
    .map(([g, items]) => `<p><b>${esc(g)}:</b> ${items.map(esc).join(", ")}</p>`)
    .join("");
  return `<!doctype html><html lang="es"><meta charset="utf-8"><title>CV ${esc(profile.nombre)}</title>
<style>@page{size:A4;margin:16mm}body{font:10.5pt/1.4 Arial,Helvetica,sans-serif;color:#111}
h1{font-size:18pt;margin:0}h2{font-size:12pt;border-bottom:1px solid #999;margin:14px 0 6px}
h3{font-size:10.5pt;margin:8px 0 0;break-after:avoid}p{margin:2px 0}.d{color:#555}ul{margin:3px 0;padding-left:18px}</style>
<h1>${esc(profile.nombre)}</h1><p>${esc(profile.titulo)}</p>
<p>${[profile.ubicacion, profile.telefono, profile.email, profile.linkedin].map(esc).join(" | ")}</p>
<h2>Perfil profesional</h2><p>${esc(resumen || profile.resumen)}</p>
<h2>Experiencia profesional</h2>${jobs}
<h2>Habilidades técnicas</h2>${skills}
<h2>Formación académica</h2>${profile.formacion.map((f) => `<p>${esc(f)}</p>`).join("")}</html>`;
}

export async function buildPdf(profile, offerId, tailoring) {
  const dir = `${ROOT}data/cv/${offerId.replace(/[^\w-]/g, "_")}`;
  mkdirSync(dir, { recursive: true });
  const html = `${dir}/cv.html`;
  const pdf = `${dir}/CV ${profile.nombre}.pdf`;
  writeFileSync(html, renderCv(profile, tailoring));
  await promisify(execFile)(CHROME, ["--headless", "--disable-gpu", "--no-pdf-header-footer", `--print-to-pdf=${pdf}`, `file://${encodeURI(html)}`], { timeout: 60000 });
  if (!existsSync(pdf)) throw new Error("Chrome no generó el PDF");
  return pdf;
}
