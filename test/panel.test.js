import assert from "node:assert/strict";
import { test } from "node:test";
import { isAllowed, verifiedEmail } from "../src/lib/auth.ts";
import { reject } from "../src/lib/guard.ts";
import { addOffer, applyAction, safeHref } from "../src/lib/offers.ts";

const url = new URL("https://panel.test/");
const db = (email) => ({ query: async () => (email ? [{ email }] : []) });
const call = (over = {}) =>
  reject({ request: new Request(url), url, routePattern: "/", cookie: () => "token", db: db("yo@x.com"), allowlist: "yo@x.com", ...over });
const post = (origin) => new Request(url, { method: "POST", headers: origin ? { origin } : {} });

test("solo entra una sesión de la allowlist", async () => {
  assert.equal(await call(), null);
  assert.equal((await call({ cookie: () => undefined })).status, 302);
  assert.equal((await call({ db: db(null) })).status, 302);
  assert.equal((await call({ allowlist: "otra@x.com" })).status, 302);
  assert.equal((await call({ allowlist: "" })).status, 302);
  assert.equal((await call({ db: null })).status, 302);
  assert.equal((await call({ routePattern: "/api/cv", cookie: () => undefined })).status, 302);
  assert.equal(await call({ routePattern: "/api/auth/login", cookie: () => undefined }), null);
});

test("los POST exigen el mismo origen y sesión", async () => {
  assert.equal(await call({ request: post(url.origin) }), null);
  assert.equal((await call({ request: post("https://otro.test") })).status, 403);
  assert.equal((await call({ request: post() })).status, 403);
  assert.equal((await call({ request: post(url.origin), cookie: () => undefined })).status, 401);
});

test("el id_token exige emisor, audiencia, vigencia y email verificado", () => {
  const claims = { iss: "https://accounts.google.com", aud: "id", exp: 2e9, email: "Yo@x.com", email_verified: true };
  assert.equal(verifiedEmail(claims, "id", new Date()), "yo@x.com");
  for (const bad of [{ iss: "x" }, { aud: "otro" }, { exp: 1 }, { email_verified: false }, { email: "" }]) {
    assert.equal(verifiedEmail({ ...claims, ...bad }, "id", new Date()), null);
  }
  assert.equal(isAllowed("yo@x.com", undefined), false);
});

test("acciones desconocidas no tocan la base y solo se enlazan URLs web", async () => {
  const fail = { query: async () => assert.fail("no debe consultar") };
  assert.equal(await applyAction(fail, "1", "borrar", null), "invalida");
  assert.equal(await applyAction(fail, "1", "toString", null), "invalida");
  assert.equal(await applyAction({ query: async () => [] }, "no", "enviada", null), "no_encontrada");
  assert.equal(await addOffer(fail, { titulo: " ", empresa: "x", url: "", descripcion: "y" }), false);
  assert.equal(safeHref("javascript:alert(1)"), null);
  assert.equal(safeHref("https://a.com"), "https://a.com");
});
