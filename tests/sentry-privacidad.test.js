// tests/sentry-privacidad.test.js — S6 (auditoría 12/12): con Sentry 11, que
// por defecto junta mucho más que la 10, Gypi sigue sin mandar datos
// personales, cuerpos de pedidos ni datos de la base.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DATOS_SENTRY, OPCIONES_SENTRY } from "../app/lib/sentryPrivacidad.js";

test("Sentry 11 instalado", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const v = (pkg.dependencies["@sentry/nextjs"] || "").replace(/^[^\d]*/, "");
  assert.ok(Number(v.split(".")[0]) >= 11, `@sentry/nextjs ${v}`);
});

test("dataCollection: todo apagado", () => {
  for (const [k, v] of Object.entries(DATOS_SENTRY)) {
    if (Array.isArray(v)) assert.deepEqual(v, [], k);
    else if (v && typeof v === "object") for (const [k2, v2] of Object.entries(v)) assert.equal(v2, false, `${k}.${k2}`);
    else assert.equal(v, false, k);
  }
  for (const k of ["userInfo", "cookies", "httpHeaders", "httpBodies", "urlQueryParams", "genAI", "databaseQueryData", "stackFrameVariables"]) {
    assert.ok(k in DATOS_SENTRY, `fija ${k}`);
  }
  assert.equal(OPCIONES_SENTRY.attachStacktrace, false);
});

test("las tres configuraciones de Sentry usan las opciones de privacidad", () => {
  for (const f of ["sentry.client.config.ts", "sentry.server.config.ts", "sentry.edge.config.ts"]) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    assert.match(src, /\.\.\.OPCIONES_SENTRY/, f);
    assert.doesNotMatch(src, /sendDefaultPii|enableLogs/, `${f}: opciones que la 11 sacó`);
  }
});

test("next.config: sin opciones que Sentry 11 sacó", () => {
  const src = readFileSync(new URL("../next.config.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /hideSourceMaps/);
  assert.match(src, /sourcemaps: \{ delete: true \}/);
});

test("next.config: withSentryConfig desde @sentry/nextjs/config (en la 11 ya no sale del paquete principal)", () => {
  const src = readFileSync(new URL("../next.config.mjs", import.meta.url), "utf8");
  assert.match(src, /import \{ withSentryConfig \} from "@sentry\/nextjs\/config";/);
});
