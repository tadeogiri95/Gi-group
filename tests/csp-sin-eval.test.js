// tests/csp-sin-eval.test.js — S3 de la auditoría del 28/11: en producción la
// CSP no permite 'unsafe-eval' (un script inyectado no puede usar eval ni
// new Function); en desarrollo sí, porque lo usa la recarga en caliente.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";

const { proxy } = await import("../proxy.ts");
const entornoOriginal = process.env.NODE_ENV;
after(() => { process.env.NODE_ENV = entornoOriginal; });

function scriptSrc() {
  const res = proxy(new NextRequest("https://gypi.app/"));
  const csp = res.headers.get("Content-Security-Policy");
  return csp.split(";").map((p) => p.trim()).find((p) => p.startsWith("script-src"));
}

test("CSP en producción — scripts solo propios y sin 'unsafe-eval'", () => {
  process.env.NODE_ENV = "production";
  const s = scriptSrc();
  assert.match(s, /^script-src 'self'/);
  assert.doesNotMatch(s, /'unsafe-eval'/);
  // 03/12: solo WebAssembly (el lector de códigos para iPhone), no eval()
  assert.match(s, /'wasm-unsafe-eval'/);
});

test("CSP en desarrollo — mantiene 'unsafe-eval' para next dev", () => {
  process.env.NODE_ENV = "development";
  assert.match(scriptSrc(), /'unsafe-eval'/);
});

test("CSP — sigue sin objetos ni iframes y sin ser embebida", () => {
  process.env.NODE_ENV = "production";
  const csp = proxy(new NextRequest("https://gypi.app/")).headers.get("Content-Security-Policy");
  for (const regla of ["object-src 'none'", "frame-src 'none'", "frame-ancestors 'none'", "base-uri 'self'"]) assert.ok(csp.includes(regla), regla);
});
