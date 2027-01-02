// tests/escaneo-ot-modulo-pieza.test.jsx — Auditoría para empleados (02/01):
// casos reales en que el escaneo confundía OT, módulo y pieza.
//   E1: módulo que se llama solo con un número ("1-FONDO" → módulo "1"): su
//       etiqueta "M-7659-1" se escribe igual que una OT hija.
//   E2: pieza y módulo con el mismo nombre en la OT ("PUERTA"): la etiqueta
//       dice lo mismo, se pregunta.
//   E3: la etiqueta de la OT en Escanear piezas dice que es la de la OT.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { cleanup, render, fireEvent, screen, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { pasoPiezaBody } from "../app/lib/schemas.ts";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/piezas/paso/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const ETAPAS = [{ codigo: 2, nombre: "Armado", por_pieza: true }];
const token = async () => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol: "operativo" })).token;
const req = async (body) => new Request("http://localhost/api/piezas/paso", {
  method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` }, body: JSON.stringify(body),
});
const pz = (ot, id, nombre, modulo) => ({ id, ot, nombre, modulo, unidad: 1, de: 1, etapas: [2] });

/** Las OT de la base que cumplen el filtro de PostgREST (eq, in o los ilike de buscarOtReal). */
function otsDelFiltro(url, ots) {
  const u = decodeURIComponent(url);
  const eq = u.match(/[?&]ot=eq\.([^&]+)/)?.[1];
  if (eq) return ots.filter((o) => o === eq);
  const lista = u.match(/[?&]ot=in\.\(([^)]*)\)/)?.[1];
  if (lista) return ots.filter((o) => lista.split(",").map((x) => x.replace(/"/g, "")).includes(o));
  const ilikes = [...u.matchAll(/ot\.ilike\.([^,)]+)/g)].map((m) => new RegExp(`^${m[1].replace(/\*/g, ".*").replace(/_/g, ".")}$`, "i"));
  if (ilikes.length) return ots.filter((o) => ilikes.some((r) => r.test(o)));
  return [];
}

function mock(ots, piezas) {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ timezone: "America/Argentina/Buenos_Aires", plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/proyectos?"), respond: (u) => ({ status: 200, body: otsDelFiltro(u, ots).map((ot) => ({ ot, estado: "activo" })) }) },
    { match: (u) => u.includes("/rest/v1/etapas?"), respond: () => ({ status: 200, body: ETAPAS }) },
    {
      match: (u, o) => u.includes("/rest/v1/piezas_ot?") && (!o?.method || o.method === "GET"),
      respond: (u) => {
        const d = decodeURIComponent(u);
        if (d.includes("etapas=cs.")) return { status: 200, body: [{ id: 1 }], headers: { "content-range": "0-0/30" } };
        const deLaOt = otsDelFiltro(u, [...new Set(piezas.map((p) => p.ot))]);
        const nombre = d.match(/[?&]nombre=eq\.([^&]+)/)?.[1];
        const modulo = d.match(/[?&]modulo=eq\.([^&]+)/)?.[1];
        let r = d.includes("&or=") ? piezas.filter((p) => deLaOt.includes(p.ot)) : piezas.filter((p) => !/[?&]ot=/.test(d) || deLaOt.includes(p.ot));
        if (nombre) r = r.filter((p) => p.nombre === nombre);
        if (modulo) r = r.filter((p) => p.modulo === modulo);
        return { status: 200, body: r };
      },
    },
    {
      match: (u, o) => u.includes("/rest/v1/pasos_pieza") && (!o?.method || o.method === "GET"),
      respond: (u) => (u.includes("requerida=eq.true") ? { status: 200, body: [{ id: 1 }], headers: { "content-range": "0-0/5" } } : { status: 200, body: [] }),
    },
    { match: (u) => /\/rest\/v1\/(pausas_ot|avance_etapas|lados_pieza)/.test(u) && !u.includes("on_conflict"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u, o) => /\/rest\/v1\/(pasos_pieza|avance_etapas)/.test(u) && ["POST", "PATCH", "DELETE"].includes(o?.method),
      respond: (u, o) => { escrito.push({ url: decodeURIComponent(u), body: o.body ? JSON.parse(o.body) : null }); return { status: 201, body: [] }; },
    },
  ]);
  return escrito;
}
const anotadas = (escrito) => escrito.filter((x) => x.url.includes("pasos_pieza")).flatMap((x) => (Array.isArray(x.body) ? x.body : [x.body])).map((p) => p.pieza_id).sort();

test("E1: la etiqueta de un módulo que se llama con un número (M-7659-1) pasa sus piezas en Armado", async () => {
  const escrito = mock(["M-7659"], [pz("M-7659", 1, "1-FONDO", "1"), pz("M-7659", 2, "1-LATERAL", "1"), pz("M-7659", 3, "2-FONDO", "2")]);
  const res = await api.POST(await req({ accion: "escanear", codigo: "M-7659-1", etapa: 2 }));
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.deepEqual({ ot: d.modulo.ot, nombre: d.modulo.nombre, nuevas: d.modulo.nuevas }, { ot: "M-7659", nombre: "1", nuevas: 2 });
  assert.deepEqual(anotadas(escrito), [1, 2]);
});

test("E1: una pieza que se llama solo con un número sigue siendo la pieza (M7541-32)", async () => {
  const escrito = mock(["M-7541"], [pz("M-7541", 7, "32", null)]);
  const d = await (await api.POST(await req({ accion: "escanear", codigo: "M7541-32", etapa: 2 }))).json();
  assert.equal(d.pieza.nombre, "32");
  assert.deepEqual(anotadas(escrito), [7]);
});

test("E2: pieza y módulo con el mismo nombre: pregunta, y anota lo que elige el operario", async () => {
  const piezas = [pz("M-7895", 1, "PUERTA", null), pz("M-7895", 2, "PUERTA-1", "PUERTA"), pz("M-7895", 3, "PUERTA-2", "PUERTA")];
  let escrito = mock(["M-7895"], piezas);
  let d = await (await api.POST(await req({ accion: "escanear", codigo: "M-7895-PUERTA", etapa: 2 }))).json();
  assert.deepEqual(d.elegirTipo, { pieza: "PUERTA", modulo: "PUERTA", piezas: 2 });
  assert.equal(anotadas(escrito).length, 0);

  escrito = mock(["M-7895"], piezas);
  d = await (await api.POST(await req({ accion: "escanear", codigo: "M-7895-PUERTA", etapa: 2, como: "modulo" }))).json();
  assert.equal(d.modulo.nombre, "PUERTA");
  assert.deepEqual(anotadas(escrito), [2, 3]);

  escrito = mock(["M-7895"], piezas);
  d = await (await api.POST(await req({ accion: "escanear", codigo: "M-7895-PUERTA", etapa: 2, como: "pieza" }))).json();
  assert.equal(d.pieza.nombre, "PUERTA");
  assert.deepEqual(anotadas(escrito), [1]);
});

test("E2: el QR que dice PIEZA no pregunta (no hay duda)", async () => {
  const escrito = mock(["M-7895"], [pz("M-7895", 1, "PUERTA", null), pz("M-7895", 2, "PUERTA-1", "PUERTA")]);
  const d = await (await api.POST(await req({ accion: "escanear", codigo: "OT M-7895 - PIEZA - PUERTA", etapa: 2 }))).json();
  assert.equal(d.elegirTipo, undefined);
  assert.deepEqual(anotadas(escrito), [1]);
});

test("E3: la etiqueta de la OT dice que es la de la OT, en todas sus formas", async () => {
  mock(["M-7932", "M-7932-232"], [pz("M-7932", 1, "GB2P-31", "GB2P")]);
  for (const [codigo, ot] of [["M-7932", "M-7932"], ["OT M-7932", "M-7932"], ["M-7932_232", "M-7932-232"], ["M-7932-232", "M-7932-232"]]) {
    const res = await api.POST(await req({ accion: "escanear", codigo, etapa: 2 }));
    assert.equal(res.status, 400, codigo);
    const d = await res.json();
    assert.equal(d.etiquetaDeOt, ot, codigo);
    assert.match(d.error, new RegExp(`Esa es la etiqueta de la OT ${ot}\\. Acá se escanea la etiqueta de la pieza o del módulo`));
  }
});

test("E3: un código que no es de nada sigue con el mensaje de siempre", async () => {
  mock(["M-7932"], []);
  const d = await (await api.POST(await req({ accion: "escanear", codigo: "hola", etapa: 2 }))).json();
  assert.match(d.error, /no es de una pieza ni de un módulo/);
});

test("pasoPiezaBody — como solo pieza o modulo", () => {
  assert.equal(pasoPiezaBody.safeParse({ accion: "escanear", codigo: "M-1-A", etapa: 2, como: "modulo" }).success, true);
  assert.equal(pasoPiezaBody.safeParse({ accion: "escanear", codigo: "M-1-A", etapa: 2, como: "ot" }).success, false);
});

// ─── Pantalla ───

test("Escanear piezas — la pregunta pieza o módulo y el botón Es el módulo", async () => {
  const { default: EscanearPiezas } = await import("../app/components/EscanearPiezas.jsx");
  const enviados = [];
  global.fetch = createFetchMock([
    {
      match: (u) => u.includes("/api/piezas/paso"),
      respond: (u, o) => {
        const b = JSON.parse(o.body);
        enviados.push(b);
        if (!b.como) return { status: 200, body: { ok: false, elegirTipo: { pieza: "PUERTA", modulo: "PUERTA", piezas: 2 }, pieza: { id: 1, ot: "M-7895", nombre: "PUERTA", unidad: 1, de: 1 } } };
        return { status: 200, body: { ok: true, ya: false, modulo: { ot: "M-7895", nombre: "PUERTA", piezas: 2, nuevas: 2, requeridas: 2 }, etapa: 2, etapaNombre: "Armado", progreso: null, etapaTerminada: null } };
      },
    },
    { match: () => true, respond: () => ({ status: 200, body: [] }) },
  ]);
  render(<EscanearPiezas usuario={{ id: EMP, empresa_id: E }} etapas={[{ codigo: 2, nombre: "Armado", por_pieza: true, activa: true }]} codigoInicial="M-7895-PUERTA" onClose={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: /Armado/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Anotar en Armado" }));
  await screen.findByText(/hay una pieza y un módulo que se llaman PUERTA/);
  fireEvent.click(screen.getByRole("button", { name: "Es el módulo (2 piezas)" }));
  await screen.findByText(/Módulo PUERTA listo en Armado/);
  await waitFor(() => assert.equal(enviados.at(-1).como, "modulo"));
});
