// tests/avisos-celular-registro.test.jsx — Avisos al celular (Tadeo, 23/12):
// ningún celular quedaba anotado porque la propia app bloqueaba la conexión
// con Firebase, y el que se perdía no volvía a anotarse.
import "./helpers/domSetup.js";
import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { NextRequest } from "next/server";

let tokenFirebase = "tok-1";
let escuchas = [];
mock.module("firebase/app", { namedExports: { initializeApp: () => ({}), getApps: () => [] } });
mock.module("firebase/messaging", {
  namedExports: {
    getMessaging: () => ({}),
    isSupported: async () => true,
    onMessage: (_m, cb) => { escuchas.push(cb); },
    getToken: async () => { if (tokenFirebase instanceof Error) throw tokenFirebase; return tokenFirebase; },
  },
});

let permiso = "granted";
let pedidos = 0;
window.Notification = global.Notification = {
  get permission() { return permiso; },
  requestPermission: async () => { pedidos++; return permiso; },
};
window.PushManager = function PushManagerNavegador() {};
Object.defineProperty(navigator, "serviceWorker", {
  configurable: true,
  value: { register: async () => ({ scope: "/" }), ready: Promise.resolve({ active: true }) },
});

const push = await import("../app/lib/push.js");
const { default: PushManager, CLAVE_AVISO_CERRADO } = await import("../app/components/PushManager.jsx");
const { proxy } = await import("../proxy.ts");
const { prepararBodyPost } = await import("../app/lib/dataPolicy.js");

let llamadas = [];
let filas = [];
let estado = 200;
beforeEach(() => {
  localStorage.clear();
  llamadas = []; filas = []; estado = 200; permiso = "granted"; pedidos = 0; tokenFirebase = "tok-1"; escuchas = [];
  global.fetch = async (_url, opts) => {
    const cuerpo = JSON.parse(opts.body);
    llamadas.push(cuerpo);
    const data = cuerpo.method === "GET" ? filas : [];
    return new Response(JSON.stringify(estado === 200 ? { ok: true, data } : { error: "No se pudo" }), { status: estado });
  };
});
afterEach(cleanup);
const metodos = () => llamadas.map((l) => l.method);

test("la app deja conectar con todas las direcciones de Google que usa Firebase para anotar un celular", () => {
  const usadas = new Set();
  for (const paquete of ["messaging", "installations"]) {
    const dir = `node_modules/@firebase/${paquete}/dist/esm`;
    for (const f of readdirSync(dir).filter((x) => /\.js$/.test(x))) {
      for (const [, host] of readFileSync(`${dir}/${f}`, "utf8").matchAll(/['"`](https:\/\/[a-z]+\.googleapis\.com)\/v1['"`]/g)) usadas.add(host);
    }
  }
  assert.ok(usadas.size >= 2, [...usadas].join());
  const csp = proxy(new NextRequest("https://gypi.app/")).headers.get("Content-Security-Policy");
  const conexiones = csp.split(";").find((p) => p.includes("connect-src")).trim().split(" ");
  for (const host of usadas) assert.ok(conexiones.includes(host), `falta ${host}`);
});

test("con permiso ya dado, abrir la app anota el celular sin volver a preguntar", async () => {
  render(<PushManager legajo={7} />);
  await waitFor(() => assert.deepEqual(metodos(), ["GET", "POST"]));
  assert.deepEqual(llamadas[1].body, { legajo: 7, token: "tok-1" });
  assert.equal(pedidos, 0);
});

test("una vez por día; al día siguiente renueva la fecha del que ya estaba", async () => {
  await push.renovarTokenPush(7);
  await push.renovarTokenPush(7);
  assert.deepEqual(metodos(), ["GET", "POST"]);
  filas = [{ id: 1 }];
  await push.renovarTokenPush(7, new Date(Date.now() + 86400000));
  assert.deepEqual(metodos(), ["GET", "POST", "GET", "PATCH"]);
});

test("otra persona en el mismo celular se anota aunque sea el mismo día", async () => {
  await push.renovarTokenPush(7);
  await push.renovarTokenPush(8);
  assert.equal(llamadas.at(-1).body.legajo, 8);
});

test("sin permiso no anota nada ni pregunta solo", async () => {
  permiso = "default";
  assert.equal((await push.renovarTokenPush(7)).ok, false);
  assert.equal(llamadas.length + pedidos, 0);
});

test("si el servidor no lo guarda, no lo da por anotado y reintenta", async () => {
  estado = 500;
  assert.equal((await push.renovarTokenPush(7)).ok, false);
  estado = 200;
  assert.equal((await push.renovarTokenPush(7)).ok, true);
});

test("tocar Activar y que falle: lo dice y deja probar de nuevo", async () => {
  permiso = "default";
  render(<PushManager legajo={7} />);
  const boton = await screen.findByRole("button", { name: "Activar" });
  permiso = "granted";
  tokenFirebase = new Error("bloqueado");
  fireEvent.click(boton);
  assert.match((await screen.findByRole("alert")).textContent, /No se pudo activar/);
  tokenFirebase = "tok-2";
  fireEvent.click(screen.getByRole("button", { name: "Activar" }));
  await waitFor(() => assert.ok(!screen.queryByText("Activá las notificaciones")));
  assert.equal(llamadas.at(-1).body.token, "tok-2");
});

test("haber cerrado el cartel no apaga los avisos que llegan con la app abierta", async () => {
  localStorage.setItem(CLAVE_AVISO_CERRADO, String(Date.now()));
  render(<PushManager legajo={7} />);
  // La escucha se engancha después de cargar Firebase, y puede llegar tarde la
  // de un cartel de otra prueba: se manda a todas hasta que esta pantalla lo muestre
  await waitFor(() => {
    act(() => escuchas.forEach((cb) => cb({ notification: { title: "Cheque por vencer", body: "Mañana" } })));
    assert.ok(screen.queryByText("Cheque por vencer"));
  });
});

test("cerrar sesión borra este celular; sin nada anotado no llama", async () => {
  await push.olvidarTokenPush();
  assert.equal(llamadas.length, 0);
  await push.renovarTokenPush(7);
  await push.olvidarTokenPush();
  assert.deepEqual(llamadas.at(-1), { method: "DELETE", path: "push_tokens?legajo=eq.7&token=eq.tok-1" });
  assert.equal(localStorage.getItem(push.CLAVE_TOKEN_PUSH), null);
});

test("el superadmin entrando como otra persona no anota su celular", () => {
  const propio = { col: "legajo", value: 7 };
  assert.equal(prepararBodyPost("push_tokens", { token: "x" }, { legajo: 7, imp: true }, propio).status, 403);
  assert.equal(prepararBodyPost("push_tokens", { token: "x" }, { legajo: 7 }, propio).body.legajo, 7);
});
