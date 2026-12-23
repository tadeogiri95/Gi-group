// tests/operario-celular-arreglos.test.js — Parte 1 de la mejora del operario
// en el celular (03/12): margen arriba en el iPhone, el aviso de
// notificaciones según el celular, sin relleno sobrante, ventanas sin doble
// margen, Anular pregunta antes, ingreso sin parpadeo y Mis viajes con ✕.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

mock.module("../app/lib/push.js", {
  namedExports: {
    requestPushPermission: async () => ({ ok: false }),
    renovarTokenPush: async () => ({ ok: false }),
    onForegroundMessage: () => {},
    isPushSupported: () => false,
    getPushPermissionStatus: () => "default",
    registerSW: () => {},
  },
});
const { pasosDesbloquear } = await import("../app/components/PushManager.jsx");

const leer = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("notificaciones bloqueadas: el candado solo en el navegador; instalada y iPhone, desde el celular", () => {
  assert.match(pasosDesbloquear(), /candado al lado de la dirección/);
  assert.match(pasosDesbloquear({ instalada: true, sistema: "android" }), /ícono de Gypi → Información de la app → Notificaciones/);
  assert.doesNotMatch(pasosDesbloquear({ instalada: true, sistema: "android" }), /candado/);
  assert.match(pasosDesbloquear({ instalada: true, sistema: "ios" }), /Ajustes del iPhone → Notificaciones → Gypi/);
});

test("el Inicio del operario y Mis viajes quedan abajo de la hora del iPhone", () => {
  assert.match(leer("app/components/screens/HomeEmp.jsx"), /g-fade-in safe-top/);
  assert.match(leer("app/components/MisViajes.jsx"), /safe-top flex items-center/);
  assert.match(leer("app/components/PushManager.jsx"), /safe-top-margen/);
  assert.match(leer("app/globals.css"), /\.safe-top-margen \{ margin-top: max\(8px, env\(safe-area-inset-top\)\)/);
});

test("pantallas del operario sin el relleno de cuando la barra flotaba", () => {
  for (const p of ["HomeEmp", "MiCuentaScreen", "MisSolicitudesScreen", "DocumentosScreen", "InstalacionesScreen", "HistorialFichajesScreen"]) {
    assert.doesNotMatch(leer(`app/components/screens/${p}.jsx`), /pb-\[1[12]0px\]/, p);
  }
});

test("ventanas: el contenido no suma otro margen al de la ventana", () => {
  assert.match(leer("app/globals.css"), /\.modal-cuerpo > \.p-4 \{ padding-left: 0; padding-right: 0; padding-top: 0; \}/);
});

test("Retirar material: Anular pregunta antes", () => {
  assert.match(leer("app/components/RetirarMaterial.jsx"), /const anular = async \(mov\) => \{[\s\S]{0,120}await confirmar\(/);
});

test("ingreso: la primera pasada muestra la ruedita, igual que el servidor", () => {
  assert.match(leer("app/[slug]/HomeContent.jsx"), /if \(!montado \|\| \(!init && !isDemo\)/);
});

test("Mis viajes: la ✕ de las demás ventanas, no un botón Cerrar distinto", () => {
  const s = leer("app/components/MisViajes.jsx");
  assert.match(s, /onClick=\{onClose\} aria-label="Cerrar"/);
  assert.doesNotMatch(s, /g-btn g-btn-secondary" onClick=\{onClose\}>Cerrar</);
});
