import assert from "node:assert/strict";
import { test } from "node:test";
import { orderSkills, renderCv } from "../cli/cv.js";
import { findEmail, rejectReason, stripHtml } from "../cli/sources.js";
import { readJson } from "../cli/store.js";

const config = readJson("config.json");
const now = Date.now();
const job = (over) => ({ remote_modality: "fully_remote", countries: ["Remote"], lang: "es", published_at: now / 1000, ...over });

test("filtra por ubicación", () => {
  assert.equal(rejectReason(job(), config, now), null);
  assert.equal(rejectReason(job({ remote_modality: "remote_local", countries: ["Chile"] }), config, now), "ubicación");
  assert.equal(rejectReason(job({ remote_modality: "hybrid", countries: ["Argentina"] }), config, now), null);
  assert.equal(rejectReason(job({ remote_modality: "hybrid", countries: ["Remote"] }), config, now), "ubicación");
  assert.equal(rejectReason(job({ remote_modality: "no_remote", countries: ["Argentina"] }), config, now), "ubicación");
});

test("filtra inglés, seniority y antigüedad", () => {
  assert.equal(rejectReason(job({ lang: "en" }), config, now), "inglés");
  assert.equal(rejectReason(job({ seniority: { data: { attributes: { name: "Junior" } } } }), config, now), "seniority");
  assert.equal(rejectReason(job({ published_at: now / 1000 - 90 * 86400 }), config, now), "antigua");
});

test("limpia HTML y encuentra mails", () => {
  assert.equal(stripHtml("<ul><li>A &amp; B</li><li>C</li></ul>"), "A & B\nC");
  assert.equal(findEmail("Mandá tu CV a rrhh@empresa.com.ar."), "rrhh@empresa.com.ar");
  assert.equal(findEmail("sin mail"), null);
});

test("el CV reordena habilidades sin agregar ninguna y escapa HTML", () => {
  const [[, items]] = orderSkills({ F: ["a", "b", "c"] }, ["c", "inventada"]);
  assert.deepEqual(items, ["c", "a", "b"]);
  const html = renderCv(readJson("profile.example.json"), { resumen: "<script>", destacadas: ["Rust"] });
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(!html.includes("Rust") && !html.includes("<table"));
});
