// tests/ot-planilla-vieja.test.jsx — Escanear las OT en curso con planillas
// técnicas viejas (03/12, Tadeo): la planilla trae la OT sin la letra
// ("7749-17") y el Plan escribe las hijas con ceros ("M-7408-004"). Gypi
// corta el código con la lista real de OT: el número de la hija nunca se lee
// como parte del módulo o de la pieza.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { cleanup } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { numeroOt, claveOt, patronesOt, elegirOt, leerBarrasPieza } from "../app/lib/codigoBarras.js";
import { otsDelCodigo, esDeOtraOt } from "../app/lib/piezas.js";
import { otDelQr } from "../app/lib/escaneoCarga.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

test("numeroOt — sin letra, sin ceros en la hija, con - o _", () => {
  for (const t of ["M-7749-17", "7749-17", "m7749_017", " M-7749 - 17 "]) assert.equal(numeroOt(t), "7749-17", t);
  assert.equal(numeroOt("M-7408-004"), "7408-4");
  assert.equal(numeroOt("M-7932"), "7932");
  assert.equal(numeroOt("7932"), "7932");
  assert.equal(numeroOt("M-7932-GB2P"), null);
  assert.equal(claveOt("7749-17"), claveOt("M-7749-17"));
  assert.equal(claveOt("M-7408-4"), claveOt("M-7408-004"));
  assert.notEqual(claveOt("M-7749-17"), claveOt("M-7749-18"));
});

test("patronesOt y elegirOt — buscar la OT en la base escrita de cualquier forma", () => {
  assert.deepEqual(patronesOt("7408-4"), ["*7408_4", "*7408_04", "*7408_004"]);
  assert.deepEqual(patronesOt("M-7749-17"), ["*7749_17", "*7749_017"]);
  assert.deepEqual(patronesOt("7932"), ["*7932"]);
  assert.deepEqual(patronesOt("GB2P"), []);
  // El "*" de adelante también trae otras OT: se filtran por número
  assert.equal(elegirOt("7749-17", ["M-17749-17", "M-7749-17"]), "M-7749-17");
  assert.equal(elegirOt("7408-4", ["M-7408-004"]), "M-7408-004");
  assert.equal(elegirOt("7932", ["M-7932-12", "M-17932"]), null);
  // Con letra, primero la de esa letra
  assert.equal(elegirOt("A-7749", ["M-7749", "A-7749"]), "A-7749");
});

test("código de una planilla vieja sin la letra — primero la OT hija, después la madre", () => {
  assert.deepEqual(leerBarrasPieza("7749-17-AL3P(A)-11"), [
    { ot: "7749-17", nombre: "AL3P(A)-11" },
    { ot: "7749", nombre: "17-AL3P(A)-11" },
  ]);
  // Carga y Ver PDF encuentran la OT de Gypi aunque el código no tenga la M
  assert.equal(otDelQr("7749-17-AL3P(A)-11", [{ ot: "M-7749" }, { ot: "M-7749-17" }]), "M-7749-17");
  assert.equal(otDelQr("7408-04-GB2P-31", [{ ot: "M-7408-004" }]), "M-7408-004");
  // No avisa "es de otra OT" por la letra o los ceros
  assert.equal(esDeOtraOt(otsDelCodigo("7749-17-AL3P(A)-11"), "M-7749-17"), false);
  assert.equal(esDeOtraOt(otsDelCodigo("7408-04-GB2P-31"), "M-7408-004"), false);
  assert.equal(esDeOtraOt(otsDelCodigo("7749-17-AL3P(A)-11"), "M-7932"), true);
});

// ─── Servidor ───

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/piezas/paso/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const token = async () => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol: "operativo" })).token;
const req = (body, t) => new Request("http://localhost/api/piezas/paso", {
  method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: JSON.stringify(body),
});

/** Gypi tiene la OT como "M-7749-17"; la planilla vieja la escribe "7749-17". */
function mock({ otsGypi = ["M-7749", "M-7749-17", "M-17749-17"], piezasOt = [] } = {}) {
  const pedidos = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ timezone: "America/Argentina/Buenos_Aires", plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    {
      match: (u) => u.includes("/rest/v1/proyectos?"),
      respond: (u) => {
        const d = decodeURIComponent(u);
        pedidos.push(d);
        if (d.includes("select=estado")) return { status: 200, body: [] };
        // Búsqueda exacta: no está escrita así
        if (!d.includes("or=")) return { status: 200, body: [] };
        const pats = [...d.matchAll(/ot\.ilike\.\*([\d_]+)/g)].map((m) => new RegExp(`${m[1].replace(/_/g, ".")}$`));
        return { status: 200, body: otsGypi.filter((o) => pats.some((p) => p.test(o))).map((ot) => ({ ot })) };
      },
    },
    { match: (u) => u.includes("/rest/v1/etapas?"), respond: () => ({ status: 200, body: [{ codigo: 1, nombre: "Corte", por_pieza: true, activa: true }] }) },
    {
      match: (u, o) => u.includes("/rest/v1/piezas_ot?") && (!o?.method || o.method === "GET"),
      respond: (u) => {
        const d = decodeURIComponent(u);
        pedidos.push(d);
        if (d.includes("etapas=cs.")) return { status: 200, body: [{ id: 1 }], headers: { "content-range": "0-0/10" } };
        if (d.includes("or=")) return { status: 200, body: [] };
        const filtroOt = d.match(/&ot=(eq\.[^&]+|in\.\([^)]*\))/)?.[1] || "";
        const esLaOt = (ot) => filtroOt === `eq.${ot}` || filtroOt.includes(`"${ot}"`);
        return { status: 200, body: piezasOt.filter((p) => esLaOt(p.ot) && (!d.includes("nombre=eq.") || d.includes(`nombre=eq.${p.nombre}&`))) };
      },
    },
    {
      match: (u, o) => u.includes("/rest/v1/pasos_pieza") && (!o?.method || o.method === "GET"),
      respond: (u) => (u.includes("requerida=eq.true") ? { status: 200, body: [{ id: 1 }], headers: { "content-range": "0-0/1" } } : { status: 200, body: [] }),
    },
    { match: (u) => /\/rest\/v1\/(avance_etapas|pausas_ot)/.test(u), respond: () => ({ status: 200, body: [] }) },
    { match: (u, o) => u.includes("/rest/v1/pasos_pieza") && o?.method === "POST", respond: () => ({ status: 201, body: [] }) },
  ]);
  return { pedidos };
}

const PIEZA = { id: 50, ot: "M-7749-17", nombre: "AL3P(A)-11", unidad: 1, de: 12, etapas: [1], modulo: "AL3P(A)" };

test("/api/piezas/paso — '7749-17-AL3P(A)-11' anota la pieza AL3P(A)-11 de la OT M-7749-17", async () => {
  const { pedidos } = mock({ piezasOt: [PIEZA] });
  const res = await api.POST(req({ accion: "escanear", codigo: "7749-17-AL3P(A)-11", etapa: 1 }, await token()));
  const data = await res.json();
  assert.equal(res.status, 200, JSON.stringify(data));
  assert.equal(data.pieza.ot, "M-7749-17");
  assert.equal(data.pieza.nombre, "AL3P(A)-11");
  // Nunca buscó la pieza "17-AL3P(A)-11" en la madre: la hija ya la tenía
  assert.ok(!pedidos.some((u) => u.includes("nombre=eq.17-AL3P(A)-11")));
});

test("/api/piezas/paso — la hija con ceros en el Plan (M-7408-004) y '7408-4' en la etiqueta", async () => {
  mock({ otsGypi: ["M-7408", "M-7408-004"], piezasOt: [{ ...PIEZA, ot: "M-7408-004", nombre: "GB2P-31" }] });
  const res = await api.POST(req({ accion: "escanear", codigo: "M7408-4-GB2P-31", etapa: 1 }, await token()));
  const data = await res.json();
  assert.equal(res.status, 200, JSON.stringify(data));
  assert.equal(data.pieza.ot, "M-7408-004");
});

test("/api/piezas/paso — si la hija no tiene la pieza, prueba la madre", async () => {
  mock({ otsGypi: ["M-7749"], piezasOt: [{ ...PIEZA, ot: "M-7749", nombre: "17-AL3P(A)-11" }] });
  const res = await api.POST(req({ accion: "escanear", codigo: "7749-17-AL3P(A)-11", etapa: 1 }, await token()));
  const data = await res.json();
  assert.equal(res.status, 200, JSON.stringify(data));
  assert.equal(data.pieza.ot, "M-7749");
});

// A4 (auditoría 04/12): buscarOtReal (app/lib/otReal.js) con la etiqueta
// vieja de OT hija y pieza solo número que no se leía (7408-234-32).
const { buscarOtReal } = await import("../app/lib/otReal.js");

test("buscarOtReal — exacta, por número (sin letra, con ceros) y desde las piezas", async () => {
  const opts = {};
  // Exacta: la base la tiene tal cual
  global.fetch = createFetchMock([{ match: (u) => u.includes("/rest/v1/proyectos?") && !u.includes("or="), respond: () => ({ status: 200, body: [{ ot: "M-7408-234" }] }) }]);
  assert.equal(await buscarOtReal(E, "M-7408-234", opts), "M-7408-234");
  // Por número: "7408-4" → "M-7408-004" (y no "M-17408-004")
  mock({ otsGypi: ["M-17408-004", "M-7408-004"] });
  assert.equal(await buscarOtReal(E, "7408-4", opts), "M-7408-004");
  // No está en proyectos pero sí en las piezas pegadas
  global.fetch = createFetchMock([
    { match: (u) => u.includes("/rest/v1/proyectos?"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/piezas_ot?"), respond: () => ({ status: 200, body: [{ ot: "M-7408_234" }] }) },
  ]);
  assert.equal(await buscarOtReal(E, "7408-234", opts), "M-7408_234");
  // Vacío o sin forma de OT
  assert.equal(await buscarOtReal(E, "", opts), null);
  global.fetch = createFetchMock([{ match: () => true, respond: () => ({ status: 200, body: [] }) }]);
  assert.equal(await buscarOtReal(E, "GB2P", opts), null);
});

test("/api/piezas/paso — '7408-234-32' anota la pieza 32 de la OT hija M-7408-234", async () => {
  const { pedidos } = mock({ otsGypi: ["M-7408", "M-7408-234"], piezasOt: [{ ...PIEZA, id: 77, ot: "M-7408-234", nombre: "32", modulo: null }] });
  const res = await api.POST(req({ accion: "escanear", codigo: "7408-234-32", etapa: 1 }, await token()));
  const data = await res.json();
  assert.equal(res.status, 200, JSON.stringify(data));
  assert.equal(data.pieza.ot, "M-7408-234");
  assert.equal(data.pieza.nombre, "32");
  assert.ok(!pedidos.some((u) => u.includes("nombre=eq.234-32")));
});

test("/api/piezas/paso — '7408-234-32' en la madre si la hija no tiene la pieza", async () => {
  mock({ otsGypi: ["M-7408"], piezasOt: [{ ...PIEZA, id: 78, ot: "M-7408", nombre: "234-32", modulo: null }] });
  const res = await api.POST(req({ accion: "escanear", codigo: "7408-234-32", etapa: 1 }, await token()));
  const data = await res.json();
  assert.equal(res.status, 200, JSON.stringify(data));
  assert.equal(data.pieza.ot, "M-7408");
});
