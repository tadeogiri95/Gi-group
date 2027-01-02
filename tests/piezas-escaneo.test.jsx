// tests/piezas-escaneo.test.jsx — Órdenes de Producción, parte 18: el
// operario escanea cada pieza en Corte, Canto, CNC y Corte especial; cuando
// pasan todas, la etapa de la OT queda terminada (26/12: ya no lleva firma).
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import {
  etapasSalteadas, avancePiezas, textoAvancePiezas, mensajeEscaneo, reglasPieza, nombresEtapas,
  leerQrPieza, textoQrPiezaRenglon, htmlEtiquetasPiezas,
} from "../app/lib/piezas.js";
import { pasoPiezaBody } from "../app/lib/schemas.ts";
import { autorizar } from "../app/lib/dataPolicy.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => { cleanup(); try { localStorage.clear(); } catch { /* sin almacenamiento */ } });

const { default: EscanearPiezas } = await import("../app/components/EscanearPiezas.jsx");
const { default: PiezasOt } = await import("../app/components/PiezasOt.jsx");
const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/piezas/paso/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const OTRO = "33333333-3333-3333-3333-333333333333";

// Etapas como las del mapa de procesos de la fábrica; las cuatro primeras se
// escanean por pieza (Configuración → Etapas, migración 112)
const ETAPAS = [
  { id: "e1", codigo: 1, nombre: "Corte", orden: 1, por_pieza: true, icon: "🪚" },
  { id: "e2", codigo: 2, nombre: "Canto", orden: 2, por_pieza: true, columna_pieza: "Canto, L1A, L1B, L2A, L2B", icon: "Hammer" },
  { id: "e3", codigo: 3, nombre: "Procesos", orden: 3, por_pieza: true, columna_pieza: "FF, RAN, CAL" },
  { id: "e4", codigo: 4, nombre: "Corte especial", orden: 4, por_pieza: true, columna_pieza: "Corte 45" },
  { id: "e5", codigo: 5, nombre: "Armado", orden: 5 },
];
const NOMBRES = nombresEtapas(ETAPAS);

// ─── Reglas ───

test("etapas — se escanean por pieza las que la empresa marcó, en su orden y con su nombre", () => {
  const reglas = reglasPieza(ETAPAS);
  assert.deepEqual(reglas.map((r) => [r.codigo, r.nombre, r.icon]), [[1, "Corte", "🪚"], [2, "Canto", null], [3, "Procesos", null], [4, "Corte especial", null]]);
  assert.deepEqual(reglasPieza([{ ...ETAPAS[1], activa: false }, ETAPAS[4]]), [], "dadas de baja o sin marcar no");
  // Otra empresa, otros nombres
  const otra = [{ codigo: 7, nombre: "Plegado", por_pieza: true }, { codigo: 8, nombre: "Pintura", por_pieza: true }];
  assert.equal(mensajeEscaneo({ ok: true, requerida: true, pieza: { nombre: "P", ot: "1", de: 1 }, etapa: 8, faltan: [7], progreso: null }, nombresEtapas(otra)).texto,
    "Pieza P pasó por Pintura, pero no tiene escaneo de Plegado.");
  // Sin los nombres, usa el que manda el servidor
  assert.equal(mensajeEscaneo({ ok: true, requerida: true, pieza: { nombre: "P", ot: "1", de: 1 }, etapa: 8, etapaNombre: "Pintura", faltan: [], progreso: null }).texto, "Pieza P pasó por Pintura.");
});

test("migración 112 — etapas por pieza de cada empresa; los tipos viejos pasan a códigos", () => {
  const sql = readFileSync(new URL("../supabase/migrations/112_etapas_por_pieza.sql", import.meta.url), "utf8");
  assert.match(sql, /alter table public\.etapas add column if not exists por_pieza boolean not null default false/);
  assert.match(sql, /alter table public\.etapas add column if not exists columna_pieza text/);
  assert.match(sql, /when 'canto' then 'Canto, L1A, L1B, L2A, L2B'/);
  assert.match(sql, /alter table public\.piezas_ot rename column ruta to etapas/);
  assert.match(sql, /alter table public\.pasos_pieza add constraint pasos_pieza_pieza_id_etapa_key unique \(pieza_id, etapa\)/);
  assert.match(sql, /alter table public\.etapas drop column if exists tipo_pieza/);
  assert.match(sql, /udt_name = '_text'/, "idempotente: solo convierte si sigue siendo texto");
  assert.match(sql, /^do \$mig\$$/m, "todo en un solo bloque: el editor de Supabase no lo puede partir");
  assert.equal((sql.match(/\$mig\$/g) || []).length, 2);
});

test("avance — etapas salteadas, piezas que faltan por etapa y texto", () => {
  const pieza = { id: 1, etapas: [1, 2, 3] };
  assert.deepEqual(etapasSalteadas(pieza, 3, [{ etapa: 1 }]), [2]);
  assert.deepEqual(etapasSalteadas(pieza, 3, [{ etapa: 1 }, { etapa: 2 }]), []);
  assert.deepEqual(etapasSalteadas(pieza, 1, []), []);
  assert.deepEqual(etapasSalteadas({ etapas: [1, 3] }, 3, [{ etapa: 1 }]), [], "si no lleva canto, no falta");
  assert.deepEqual(etapasSalteadas(pieza, 4, []), [], "una etapa que no le toca no tiene anteriores");

  const piezas = [pieza, { id: 2, etapas: [1, 2] }, { id: 3, etapas: [1] }];
  const avance = avancePiezas(piezas, [{ pieza_id: 1, etapa: 1 }, { pieza_id: 2, etapa: 1 }, { pieza_id: 3, etapa: 2 }], [1, 2, 3, 4]);
  assert.deepEqual(avance.map((a) => [a.codigo, a.total, a.pasaron]), [[1, 3, 2], [2, 2, 0], [3, 1, 0]], "un escaneo en una etapa que no le toca no cuenta");
  assert.deepEqual(avance[0].faltan.map((p) => p.id), [3]);
  assert.equal(textoAvancePiezas(avance, NOMBRES), "Corte 2 de 3 · Canto 0 de 2 · Procesos 0 de 1");
  assert.equal(textoAvancePiezas(avancePiezas([{ id: 1, etapas: [9] }], []), NOMBRES), "Etapa 9 0 de 1", "una etapa borrada");
});

test("mensaje — verde, ya estaba, salteó una etapa, no le toca, etapa terminada y error", () => {
  const base = { ok: true, pieza: { id: 7, ot: "M-7495", nombre: "M.izq-11", unidad: 2, de: 2 }, etapa: 2, requerida: true, faltan: [], progreso: { pasaron: 38, total: 51 } };
  assert.deepEqual(mensajeEscaneo(base, NOMBRES), { tono: "verde", texto: "Pieza M.izq-11 del módulo M.izq (2 de 2) pasó por Canto.", detalle: "Canto: 38 de 51 piezas de la OT M-7495." });
  assert.equal(mensajeEscaneo({ ...base, pieza: { ...base.pieza, de: 1 } }, NOMBRES).texto, "Pieza M.izq-11 del módulo M.izq pasó por Canto.");
  assert.equal(mensajeEscaneo({ ...base, ya: true, progreso: null }, NOMBRES).texto, "Pieza M.izq-11 del módulo M.izq (2 de 2) ya estaba escaneada en Canto.");
  const salteo = mensajeEscaneo({ ...base, etapa: 3, faltan: [1, 2] }, NOMBRES);
  assert.equal(salteo.tono, "amarillo");
  assert.equal(salteo.texto, "Pieza M.izq-11 del módulo M.izq (2 de 2) pasó por Procesos, pero no tiene escaneo de Corte ni Canto.");
  const noToca = mensajeEscaneo({ ...base, etapa: 4, requerida: false, progreso: null }, NOMBRES);
  assert.match(noToca.texto, /no pasa por esa etapa/);
  assert.equal(noToca.detalle, null);
  const fin = mensajeEscaneo({ ...base, progreso: { pasaron: 51, total: 51 }, etapaTerminada: { codigo: 2, nombre: "Canto" } }, NOMBRES);
  assert.match(fin.detalle, /Canto: 51 de 51 .* ✅ Pasaron todas: la etapa Canto quedó terminada\./);
  assert.deepEqual(mensajeEscaneo({ ok: false, error: "Esa pieza ya no está" }), { tono: "rojo", texto: "Esa pieza ya no está", detalle: null });
});

test("esquema y permisos — escanear o deshacer; los escaneos solo se leen por /api/data", () => {
  assert.ok(pasoPiezaBody.safeParse({ accion: "escanear", codigo: "OT M-7495 - PIEZA - 7", etapa: 2 }).success);
  assert.ok(pasoPiezaBody.safeParse({ accion: "escanear", codigo: "7", etapa: 3, op_id: "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b", momento: "2026-10-15T10:00:00-03:00" }).success);
  assert.ok(!pasoPiezaBody.safeParse({ accion: "escanear", codigo: "7", etapa: "canto" }).success);
  assert.ok(!pasoPiezaBody.safeParse({ accion: "escanear", codigo: "7", etapa: 0 }).success);
  assert.ok(!pasoPiezaBody.safeParse({ accion: "escanear", codigo: "7", etapa: 1, empleado_id: OTRO }).success);
  assert.ok(pasoPiezaBody.safeParse({ accion: "deshacer", pieza_id: 7, etapa: 1 }).success);
  assert.equal(autorizar("pasos_pieza", "GET", { rol: "operativo" }).ok, true);
  for (const m of ["POST", "PATCH", "DELETE"]) assert.equal(autorizar("pasos_pieza", m, { rol: "gerencial" }).ok, false, m);
});

test("migración 110 — escaneos por pieza y etapa, con RLS y borrado en cascada", () => {
  const sql = readFileSync(new URL("../supabase/migrations/110_pasos_pieza.sql", import.meta.url), "utf8");
  assert.match(sql, /create table if not exists public\.pasos_pieza/);
  assert.match(sql, /pieza_id\s+bigint not null references public\.piezas_ot\(id\) on delete cascade/);
  assert.match(sql, /unique \(pieza_id, etapa\)/);
  assert.match(sql, /alter table public\.pasos_pieza enable row level security/);
  assert.match(sql, /using \(empresa_id = \(current_setting\('request\.jwt\.claims', true\)::json->>'eid'\)::uuid\)/);
  assert.match(sql, /grant select, insert, update, delete on public\.pasos_pieza to authenticated/);
  assert.match(sql, /grant usage, select on sequence public\.pasos_pieza_id_seq to authenticated/);
  assert.doesNotMatch(sql, /to anon/);
  assert.match(sql, /^begin;$/m);
  assert.match(sql, /^commit;$/m);
});

// ─── Servidor ───

async function token(rol = "operativo", empleadoId = EMP) {
  return (await signAccessToken({ empleadoId, empresaId: E, legajo: 7, rol })).token;
}

function req(body, t) {
  return new Request("http://localhost/api/piezas/paso", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: JSON.stringify(body),
  });
}

const PIEZA = { id: 7, ot: "M-7495", nombre: "M.izq-11", unidad: 2, de: 2, etapas: [1, 2, 3] };

let leidas = [];
function mock({ pieza = PIEZA, pasos = [], total = 51, pasaron = 38, avance = [], paso = null, falla = null, etapas = ETAPAS, sin112 = false, renglon = null, hechos = [], modulo = [], lados = [], ultimo = null, proyecto = { ot: "M-7495" } } = {}) {
  const escrito = [];
  leidas = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ timezone: "America/Argentina/Buenos_Aires", plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    {
      match: (u) => u.includes("/rest/v1/etapas?"),
      respond: (u) => {
        if (sin112) return { status: 400, body: { code: "42703", message: "column etapas.por_pieza does not exist" } };
        const codigo = Number(u.match(/codigo=eq\.(\d+)/)?.[1]);
        return { status: 200, body: etapas.filter((e) => e.codigo === codigo) };
      },
    },
    { match: (u) => u.includes("/rest/v1/proyectos?"), respond: () => ({ status: 200, body: [proyecto] }) },
    {
      match: (u, o) => u.includes("/rest/v1/piezas_ot?") && (!o?.method || o.method === "GET"),
      respond: (u) => {
        leidas.push(u);
        if (u.includes("order=unidad.asc")) return { status: 200, body: renglon || [] };
        if (u.includes("&modulo=eq.")) return { status: 200, body: modulo };
        if (falla) return { status: 404, body: { code: "PGRST205", message: falla } };
        if (u.includes("etapas=cs.")) return { status: 200, body: [{ id: 1 }], headers: { "content-range": `0-0/${total}` } };
        return { status: 200, body: pieza ? [pieza] : [] };
      },
    },
    {
      match: (u, o) => u.includes("/rest/v1/pasos_pieza") && (!o?.method || o.method === "GET"),
      respond: (u) => {
        if (u.includes("requerida=eq.true")) return { status: 200, body: [{ id: 1 }], headers: { "content-range": `0-0/${pasaron}` } };
        if (u.includes("select=id,empleado_id,created_at")) return { status: 200, body: paso ? [paso] : [] };
        if (u.includes("pieza_id=in.")) return { status: 200, body: hechos.map((id) => ({ pieza_id: id })) };
        return { status: 200, body: pasos };
      },
    },
    { match: (u, o) => u.includes("/rest/v1/avance_etapas") && (!o?.method || o.method === "GET"), respond: () => ({ status: 200, body: avance }) },
    {
      // Canto por lados (209): un escaneo por lado
      match: (u, o) => u.includes("/rest/v1/lados_pieza?") && (!o?.method || o.method === "GET"),
      respond: (u) => {
        if (u.includes("order=created_at.desc")) return { status: 200, body: ultimo ? [ultimo] : [] };
        return { status: 200, body: lados.map((id) => ({ pieza_id: id })) };
      },
    },
    {
      match: (u, o) => /\/rest\/v1\/(pasos_pieza|avance_etapas|lados_pieza)/.test(u) && ["POST", "PATCH", "DELETE"].includes(o?.method),
      respond: (u, o) => {
        escrito.push({ metodo: o.method, url: u, body: o.body ? JSON.parse(o.body) : null, prefer: o.headers?.Prefer });
        return { status: 201, body: [] };
      },
    },
  ]);
  return escrito;
}

test("/api/piezas/paso — escanear: anota la pieza con quién, devuelve el avance de la etapa", async () => {
  const escrito = mock();
  const res = await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - PIEZA - 7", etapa: 2 }, await token()));
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.deepEqual(data, {
    ok: true, ya: false, pieza: { id: 7, ot: "M-7495", nombre: "M.izq-11", unidad: 2, de: 2 }, etapa: 2, etapaNombre: "Canto", requerida: true,
    faltan: [1], progreso: { pasaron: 38, total: 51 }, etapaTerminada: null,
  });
  assert.equal(escrito.length, 1);
  assert.match(escrito[0].url, /pasos_pieza\?on_conflict=pieza_id,etapa$/);
  assert.match(escrito[0].prefer, /resolution=ignore-duplicates/);
  assert.equal(escrito[0].body.empresa_id, E);
  assert.equal(escrito[0].body.ot, "M-7495");
  assert.equal(escrito[0].body.pieza_id, 7);
  assert.equal(escrito[0].body.empleado_id, EMP);
  assert.equal(escrito[0].body.requerida, true);
  assert.ok(Math.abs(Date.parse(escrito[0].body.created_at) - Date.now()) < 5000);
});

test("QR de pieza armado en la planilla de Excel — nombre + cuál de la cantidad", () => {
  assert.equal(textoQrPiezaRenglon("M-7495", "M.izq-11"), "OT M-7495 - PIEZA - M.izq-11");
  assert.deepEqual(leerQrPieza("OT M-7495 - PIEZA - M.izq-11"), { ot: "M-7495", nombre: "M.izq-11" }, "el mismo QR para todas las unidades");
  assert.deepEqual(leerQrPieza("OT M-7495 - PIEZA - M.izq-11 - 2 DE 2"), { ot: "M-7495", nombre: "M.izq-11", unidad: 2, de: 2 });
  assert.deepEqual(leerQrPieza("ot m-7495 - pieza - 2.AL1P - 11  -  1 de 3"), { ot: "m-7495", nombre: "2.AL1P - 11", unidad: 1, de: 3 });
  // La etiqueta de Gypi sigue igual
  assert.deepEqual(leerQrPieza("OT M-7495 - PIEZA - 1234"), { ot: "M-7495", id: 1234 });
  for (const malo of ["OT M-7495 - PIEZA - M.izq-11 - 3 DE 2", "OT M-7495 - PIEZA - M.izq-11 - 0 DE 2", "OT M-7495 - PIEZA - "]) {
    assert.equal(leerQrPieza(malo), null, malo);
  }
});

test("/api/piezas/paso — escanear el QR de la planilla busca la pieza por OT, nombre y unidad", async () => {
  const escrito = mock();
  const res = await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - PIEZA - M.izq-11 - 2 DE 2", etapa: 2 }, await token()));
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.pieza.id, 7);
  assert.equal(data.ya, false);
  const busqueda = leidas.find((u) => u.includes("nombre=eq."));
  assert.ok(busqueda, "busca por nombre");
  assert.match(busqueda, /ot=eq\.M-7495/);
  assert.match(busqueda, /nombre=eq\.M\.izq-11/);
  assert.match(busqueda, /unidad=eq\.2/);
  assert.match(busqueda, new RegExp(`empresa_id=eq\\.${E}`));
  assert.equal(escrito[0].body.pieza_id, 7);

  mock({ pieza: null });
  const no = await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - PIEZA - M.izq-99 - 1 DE 1", etapa: 2 }, await token()));
  assert.equal(no.status, 404);
  assert.match((await no.json()).error, /no tiene la pieza M\.izq-99 \(1 de 1\)/);
});

test("/api/piezas/paso — el mismo QR para las 7 unidades: cada escaneo anota la siguiente que falta", async () => {
  const renglon = [1, 2, 3].map((u) => ({ ...PIEZA, id: 20 + u, nombre: "LAT-1", unidad: u, de: 3 }));
  let escrito = mock({ renglon, hechos: [21] });
  let res = await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - PIEZA - LAT-1", etapa: 2 }, await token()));
  assert.equal(res.status, 200);
  let data = await res.json();
  assert.equal(data.pieza.id, 22, "la 1 ya estaba: anota la 2");
  assert.deepEqual(data.conteo, { pasaron: 2, de: 3 });
  assert.equal(escrito[0].body.pieza_id, 22);
  const busqueda = leidas.find((u) => u.includes("order=unidad.asc"));
  assert.match(busqueda, /ot=eq\.M-7495/);
  assert.match(busqueda, /nombre=eq\.LAT-1/);
  assert.equal(mensajeEscaneo(data, NOMBRES).texto, "Pieza LAT-1 del módulo LAT: 2 de 3 en Canto, pero no tiene escaneo de Corte.");
  assert.equal(mensajeEscaneo({ ...data, faltan: [] }, NOMBRES).texto, "Pieza LAT-1 del módulo LAT: 2 de 3 en Canto.");

  // Con las 3 anotadas avisa y no escribe nada
  escrito = mock({ renglon, hechos: [21, 22, 23] });
  data = await (await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - PIEZA - LAT-1", etapa: 2 }, await token()))).json();
  assert.equal(data.ya, true);
  assert.deepEqual(data.conteo, { pasaron: 3, de: 3 });
  assert.equal(escrito.length, 0);
  assert.equal(mensajeEscaneo(data, NOMBRES).texto, "Pieza LAT-1 del módulo LAT: ya pasaron las 3 por Canto.");

  // Un nombre que es solo un número ("11"): si no hay pieza N° 11 en la OT, se busca por nombre
  const once = [1, 2].map((u) => ({ ...PIEZA, id: 30 + u, nombre: "11", unidad: u, de: 2 }));
  mock({ pieza: null, renglon: once });
  data = await (await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - PIEZA - 11", etapa: 2 }, await token()))).json();
  assert.equal(data.pieza.id, 31);
  assert.deepEqual(data.conteo, { pasaron: 1, de: 2 });

  mock({ renglon: [] });
  res = await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - PIEZA - NO-EXISTE", etapa: 2 }, await token()));
  assert.equal(res.status, 404);
  assert.match((await res.json()).error, /no tiene la pieza NO-EXISTE/);

  // Código de barras del módulo, (OT)-(Módulo) (07/11): no es una pieza, pasan todas las del módulo
  const delModulo = [1, 2, 3].map((n) => ({ id: 60 + n, ot: "M-7495", etapas: [2] }));
  escrito = mock({ renglon: [], modulo: delModulo });
  data = await (await api.POST(req({ accion: "escanear", codigo: "M7495-GB2P", etapa: 2 }, await token()))).json();
  assert.equal(data.ok, true);
  assert.deepEqual([data.modulo.nombre, data.modulo.nuevas], ["GB2P", 3]);
  assert.equal(escrito[0].body.length, 3);
});

test("etiquetas de Gypi — todas las unidades de una pieza llevan el mismo QR", async () => {
  const piezas = [1, 2].map((u) => ({ id: 40 + u, nombre: "LAT-1", unidad: u, de: 2, etapas: [] }));
  const html = await htmlEtiquetasPiezas({ ot: "M-7495", piezas, tamano: { ancho: 50, alto: 30 } });
  const qrs = html.match(/<svg[\s\S]*?<\/svg>/g);
  assert.equal(qrs.length, 2);
  assert.equal(qrs[0], qrs[1]);
  assert.match(html, /Cant\. 2/);
});

test("/api/piezas/paso — la última pieza termina la etapa de la OT (si no estaba firmada)", async () => {
  let escrito = mock({ pasos: [{ etapa: 1 }, { etapa: 2 }], total: 51, pasaron: 51 });
  let res = await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - PIEZA - 7", etapa: 3 }, await token()));
  let data = await res.json();
  assert.deepEqual(data.etapaTerminada, { codigo: 3, nombre: "Procesos" });
  const avance = escrito.find((x) => x.url.includes("avance_etapas"));
  assert.equal(avance.metodo, "POST");
  assert.equal(avance.body.etapa, 3);
  assert.equal(avance.body.estado, "terminada");
  assert.equal(avance.body.terminada_por, EMP);
  assert.equal(avance.body.ot, "M-7495");

  escrito = mock({ pasos: [{ etapa: 1 }, { etapa: 2 }], pasaron: 51, avance: [{ id: 1, estado: "aprobada" }] });
  res = await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - PIEZA - 7", etapa: 3 }, await token()));
  data = await res.json();
  assert.ok(data.etapaTerminada);
  assert.equal(escrito.filter((x) => x.url.includes("avance_etapas")).length, 0, "una etapa firmada no se toca");
});

test("/api/piezas/paso — etapas de otra empresa; una etapa que no se escanea por pieza; falta la 112", async () => {
  const otra = [{ codigo: 7, nombre: "Plegado", por_pieza: true }, { codigo: 8, nombre: "Pintura", por_pieza: true }, { codigo: 9, nombre: "Embalaje" }];
  let escrito = mock({ pieza: { ...PIEZA, etapas: [7, 8] }, pasos: [{ etapa: 7 }], pasaron: 51, etapas: otra });
  let data = await (await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - PIEZA - 7", etapa: 8 }, await token()))).json();
  assert.equal(data.etapaNombre, "Pintura");
  assert.deepEqual(data.etapaTerminada, { codigo: 8, nombre: "Pintura" });
  assert.equal(escrito.find((x) => x.url.includes("avance_etapas")).body.etapa, 8);

  escrito = mock({ etapas: otra });
  let res = await api.POST(req({ accion: "escanear", codigo: "7", etapa: 9 }, await token()));
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /ya no se escanea por pieza/);
  res = await api.POST(req({ accion: "escanear", codigo: "7", etapa: 99 }, await token()));
  assert.equal(res.status, 400);
  assert.equal(escrito.length, 0);

  mock({ sin112: true });
  res = await api.POST(req({ accion: "escanear", codigo: "7", etapa: 1 }, await token()));
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /migración 112/);
});

test("/api/piezas/paso — ya escaneada, etapa que no le toca, número a mano y hora de la cola sin señal", async () => {
  let escrito = mock({ pasos: [{ etapa: 2, created_at: "2026-10-15T12:00:00Z" }] });
  let data = await (await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - PIEZA - 7", etapa: 2 }, await token()))).json();
  assert.equal(data.ya, true);
  assert.equal(escrito.length, 0);

  escrito = mock();
  data = await (await api.POST(req({ accion: "escanear", codigo: "7", etapa: 4 }, await token()))).json();
  assert.equal(data.ok, true);
  assert.equal(data.requerida, false);
  assert.equal(data.progreso, null);
  assert.equal(escrito[0].body.requerida, false);

  const hace = new Date(Date.now() - 3600000).toISOString();
  escrito = mock();
  await api.POST(req({ accion: "escanear", codigo: "7", etapa: 1, op_id: "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b", momento: hace }, await token()));
  assert.equal(escrito[0].body.created_at, hace);
  escrito = mock();
  await api.POST(req({ accion: "escanear", codigo: "7", etapa: 1, momento: "2026-01-01T00:00:00Z" }, await token()));
  assert.ok(Math.abs(Date.parse(escrito[0].body.created_at) - Date.now()) < 5000, "una hora vieja no se cree");
});

test("/api/piezas/paso — código que no es de pieza, pieza de otra OT o borrada, falta la migración", async () => {
  let escrito = mock();
  let res = await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - BULTO 1 DE 4", etapa: 1 }, await token()));
  assert.equal(res.status, 400);
  res = await api.POST(req({ accion: "escanear", codigo: "OT M-9999 - PIEZA - 7", etapa: 1 }, await token()));
  assert.equal(res.status, 404);
  assert.equal(escrito.length, 0);
  mock({ pieza: null });
  res = await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - PIEZA - 7", etapa: 1 }, await token()));
  assert.equal(res.status, 404);
  assert.match((await res.json()).error, /Reimprimí su etiqueta/);
  // Número escrito a mano que no existe: se avisa que revise el número
  mock({ pieza: null });
  res = await api.POST(req({ accion: "escanear", codigo: "9999", etapa: 1 }, await token()));
  assert.equal(res.status, 404);
  assert.match((await res.json()).error, /No hay ninguna pieza con el N° 9999/);
  mock({ falla: 'Could not find the table "public.piezas_ot"' });
  res = await api.POST(req({ accion: "escanear", codigo: "7", etapa: 1 }, await token()));
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /migración 110/);
});

test("/api/piezas/paso — deshacer: el mismo operario hasta 30 minutos; después, solo gestión", async () => {
  const reciente = { id: 99, empleado_id: EMP, created_at: new Date(Date.now() - 60000).toISOString() };
  let escrito = mock({ paso: reciente });
  let res = await api.POST(req({ accion: "deshacer", pieza_id: 7, etapa: 2 }, await token()));
  assert.equal(res.status, 200);
  assert.equal(escrito[0].metodo, "DELETE");
  assert.match(escrito[0].url, new RegExp(`pasos_pieza\\?id=eq\\.99&empresa_id=eq\\.${E}$`));

  escrito = mock({ paso: reciente });
  res = await api.POST(req({ accion: "deshacer", pieza_id: 7, etapa: 2 }, await token("operativo", OTRO)));
  assert.equal(res.status, 403);
  escrito = mock({ paso: { ...reciente, created_at: new Date(Date.now() - 3600000).toISOString() } });
  res = await api.POST(req({ accion: "deshacer", pieza_id: 7, etapa: 2 }, await token()));
  assert.equal(res.status, 403);
  assert.equal(escrito.length, 0);
  res = await api.POST(req({ accion: "deshacer", pieza_id: 7, etapa: 2 }, await token("gerencial", OTRO)));
  assert.equal(res.status, 200);
  assert.equal(escrito[0].metodo, "DELETE");
});

// ─── Pantalla del operario ───

function mockPantalla(responder) {
  const pedidos = [];
  global.fetch = async (url, opts = {}) => {
    if (String(url).includes("/api/piezas/paso")) {
      const body = JSON.parse(opts.body);
      pedidos.push(body);
      const { status = 200, data } = responder(body);
      return new Response(JSON.stringify(data), { status });
    }
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  };
  return pedidos;
}

const USUARIO = { id: EMP, rol: "operativo" };

test("operario — con una tarea de Canto en curso, la etapa ya viene elegida; anota y muestra en verde", async () => {
  const pedidos = mockPantalla((b) => ({
    data: b.accion === "deshacer" ? { ok: true } : {
      ok: true, ya: false, pieza: { id: 7, ot: "M-7495", nombre: "M.izq-11", unidad: 1, de: 2 }, etapa: b.etapa, requerida: true, faltan: [], progreso: { pasaron: 3, total: 51 }, etapaTerminada: null,
    },
  }));
  render(<EscanearPiezas usuario={USUARIO} etapas={ETAPAS} tareaActiva={{ etapa: 2 }} onClose={() => {}} />);
  assert.equal(screen.getByRole("button", { name: "Canto" }).getAttribute("aria-pressed"), "true");
  fireEvent.change(screen.getByLabelText("Número de la pieza"), { target: { value: "N° 7" } });
  fireEvent.click(screen.getByText("Anotar"));
  await waitFor(() => assert.ok(screen.getByText("Pieza M.izq-11 del módulo M.izq (1 de 2) pasó por Canto.")));
  assert.ok(screen.getByText("Canto: 3 de 51 piezas de la OT M-7495."));
  assert.equal(pedidos[0].accion, "escanear");
  assert.equal(pedidos[0].codigo, "7");
  assert.equal(pedidos[0].etapa, 2);
  assert.ok(pedidos[0].op_id, "lleva op_id por si se manda desde la cola");

  fireEvent.click(screen.getByText("Deshacer"));
  await waitFor(() => assert.ok(screen.getByText("Deshecho: Pieza M.izq-11 del módulo M.izq (1 de 2) pasó por Canto.")));
  assert.deepEqual(pedidos[1], { accion: "deshacer", pieza_id: 7, etapa: 2 });
});

test("operario — ve los botones con los nombres de su empresa", async () => {
  const pedidos = mockPantalla((b) => ({
    data: { ok: true, ya: false, pieza: { id: 7, ot: "M-7495", nombre: "M.izq-11", unidad: 1, de: 1 }, etapa: b.etapa, requerida: true, faltan: [], progreso: { pasaron: 3, total: 51 }, etapaTerminada: null },
  }));
  const propias = [
    { codigo: 7, nombre: "Seccionadora", activa: true, por_pieza: true, icon: "🪚" },
    { codigo: 8, nombre: "Canteado", activa: true, por_pieza: true },
    { codigo: 9, nombre: "Armado", activa: true },
  ];
  render(<EscanearPiezas usuario={USUARIO} etapas={propias} tareaActiva={{ etapa: 8 }} onClose={() => {}} />);
  assert.equal(screen.getByRole("button", { name: "Canteado" }).getAttribute("aria-pressed"), "true");
  assert.ok(screen.getByRole("button", { name: "🪚 Seccionadora" }));
  assert.equal(screen.queryByRole("button", { name: "Armado" }), null);
  fireEvent.change(screen.getByLabelText("Número de la pieza"), { target: { value: "7" } });
  fireEvent.click(screen.getByText("Anotar"));
  await waitFor(() => assert.ok(screen.getByText("Pieza M.izq-11 del módulo M.izq pasó por Canteado.")));
  assert.equal(pedidos[0].etapa, 8);
});

test("operario — sin etapa elegida pide elegirla; avisos en amarillo y errores en rojo; recuerda la etapa", async () => {
  mockPantalla((b) => (b.codigo === "8"
    ? { status: 404, data: { error: "Esa pieza ya no está en la OT (puede que se haya vuelto a pegar la planilla). Reimprimí su etiqueta." } }
    : { data: { ok: true, ya: true, pieza: { id: 7, ot: "M-7495", nombre: "11", unidad: 1, de: 1 }, etapa: b.etapa, requerida: true, faltan: [], progreso: null } }));
  render(<EscanearPiezas usuario={USUARIO} etapas={ETAPAS} onClose={() => {}} />);
  assert.ok(screen.getByText(/Elegí la etapa y escaneá las etiquetas de las piezas\./));
  assert.equal(screen.queryAllByLabelText("Número de la pieza").length, 0);
  fireEvent.click(screen.getByRole("button", { name: "Procesos" }));
  fireEvent.change(screen.getByLabelText("Número de la pieza"), { target: { value: "7" } });
  fireEvent.click(screen.getByText("Anotar"));
  await waitFor(() => assert.ok(screen.getByText("Pieza 11 ya estaba escaneada en Procesos.")));
  assert.match(screen.getByText("Pieza 11 ya estaba escaneada en Procesos.").closest("li").className, /amber/);
  assert.equal(screen.queryAllByText("Deshacer").length, 0);
  fireEvent.change(screen.getByLabelText("Número de la pieza"), { target: { value: "8" } });
  fireEvent.click(screen.getByText("Anotar"));
  await waitFor(() => assert.ok(screen.getByText(/Reimprimí su etiqueta/)));
  assert.match(screen.getByText(/Reimprimí su etiqueta/).closest("li").className, /red/);
  cleanup();
  render(<EscanearPiezas usuario={USUARIO} etapas={ETAPAS} onClose={() => {}} />);
  assert.equal(screen.getByRole("button", { name: "Procesos" }).getAttribute("aria-pressed"), "true", "la próxima vez ya viene elegida");
});

// ─── Avance en 🧩 Piezas ───

test("piezas de la OT — avance por etapa y 'las que faltan en'", async () => {
  const piezas = [
    { id: 1, nombre: "M.izq-11", modulo: "M.izq", unidad: 1, de: 2, renglon: 0, etapas: [1, 2] },
    { id: 2, nombre: "M.izq-11", modulo: "M.izq", unidad: 2, de: 2, renglon: 0, etapas: [1, 2] },
    { id: 3, nombre: "1-FONDO", modulo: "1", unidad: 1, de: 1, renglon: 1, etapas: [1] },
  ];
  const pasos = [{ pieza_id: 1, etapa: 1 }, { pieza_id: 2, etapa: 1 }, { pieza_id: 3, etapa: 1 }, { pieza_id: 1, etapa: 2 }];
  global.fetch = async (url, opts = {}) => {
    const b = String(opts.body || "");
    const data = b.includes("etapas?empresa_id") ? ETAPAS : b.includes("pasos_pieza") ? pasos : piezas;
    return new Response(JSON.stringify({ data }), { status: 200 });
  };
  render(<PiezasOt proyecto={{ ot: "M-7495" }} empresaId={E} onClose={() => {}} />);
  await waitFor(() => assert.ok(screen.getByText("Escaneadas: Corte 3 de 3 · Canto 1 de 2")));
  assert.ok(screen.getByText("Canto 1/2"));
  fireEvent.change(screen.getByLabelText("Ver"), { target: { value: "2" } });
  assert.ok(screen.getByText(/M\.izq-11/));
  assert.equal(screen.queryAllByText(/1-FONDO/).length, 0);
  fireEvent.change(screen.getByLabelText("Ver"), { target: { value: "1" } });
  assert.ok(screen.getByText("✅ Pasaron todas por Corte."));
});

// ─── Canto por lados (25/11, Tadeo; migración 209) ───

test("canto por lados — de la planilla sale cuántos lados con canto tiene cada pieza (E y COLOR distintos de 0)", async () => {
  const { leerPiezas, expandirPiezas, etapaPorLados, escaneosPorPieza } = await import("../app/lib/piezas.js");
  const tsv = [
    ["PANEL", "MATERIAL", "MEDIDAS", "", "", "L1 A", "", "", "L1 B", "", "L2 A", "", "L2 B", ""],
    ["", "", "L1", "L2", "CANT.", "E", "COLOR", "L2", "E", "COLOR", "E", "COLOR", "E", "COLOR"],
    ["A-1", "MDF 18", "500", "300", "4", "0.45-", "BLANCO", "0", "0", "0", "0.45-", "BLANCO", "2", "GRAFITO"],
    ["A-2", "MDF 18", "400", "300", "2", "0.45-", "0", "VER PLANO", "0", "0", "0", "0", "0", "0"],
    ["A-3", "MDF 18", "400", "200", "1", "2", "BLANCO", "0", "0", "0", "0", "0", "0", "0"],
  ].map((f) => f.join("\t")).join("\n");
  const reglas = reglasPieza(ETAPAS);
  assert.equal(reglas.find((r) => r.codigo === 2).porLados, true, "Canto tiene L1A…L2B entre sus columnas");
  assert.equal(reglas.find((r) => r.codigo === 1).porLados, false);
  const v = leerPiezas(tsv, reglas);
  assert.deepEqual(v.renglones.map((r) => [r.nombre, r.lados, r.etapas.includes(2)]), [
    ["A-1", 3, true],
    ["A-2", 0, false], // E sin COLOR (y un "VER PLANO" en otra columna) no es canto
    ["A-3", 1, true],
  ]);
  assert.equal(v.sinColumna.some((r) => r.codigo === 2), false);
  assert.deepEqual(expandirPiezas(v.renglones).filter((p) => p.nombre === "A-1").map((p) => p.lados), [3, 3, 3, 3]);
  assert.equal(etapaPorLados(["Canto", "L1 A"]), true);
  assert.equal(etapaPorLados(["FF", "RAN"]), false);
  assert.equal(escaneosPorPieza({ lados: 3 }, true), 3);
  assert.equal(escaneosPorPieza({ lados: 3 }, false), 1, "en otra etapa se escanea una vez");
  assert.equal(escaneosPorPieza({ lados: null }, true), 1, "pieza leída antes de la 209: una vez");
  // Planilla sin los lados: nada cambia
  const sinLados = leerPiezas("PANEL\tL1\tL2\tCANT.\nB-1\t300\t200\t2", reglas);
  assert.equal(sinLados.renglones[0].lados, null);
  // El esquema acepta los lados al guardar
  const { piezasBody } = await import("../app/lib/schemas.ts");
  assert.equal(piezasBody.safeParse({ accion: "cargar", ot: "M-7495", renglones: v.renglones }).success, true);
});

test("canto por lados — 4 piezas de 3 lados: cada escaneo es un lado y la pieza pasa con el tercero (12 en total)", async () => {
  const renglon = [1, 2, 3, 4].map((u) => ({ ...PIEZA, id: 20 + u, nombre: "A-1", unidad: u, de: 4, etapas: [1, 2], lados: 3 }));
  // Primer escaneo: un lado, la pieza todavía no pasó
  let escrito = mock({ renglon, hechos: [] });
  let data = await (await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - PIEZA - A-1", etapa: 2 }, await token()))).json();
  assert.equal(data.ok, true);
  assert.equal(data.pieza.id, 21);
  assert.deepEqual(data.lados, { lado: 1, de: 3, hechos: 1, total: 12 });
  assert.deepEqual(data.conteo, { pasaron: 0, de: 4 });
  assert.equal(data.progreso, null);
  assert.equal(escrito.length, 1);
  assert.match(escrito[0].url, /lados_pieza$/);
  assert.deepEqual([escrito[0].body.pieza_id, escrito[0].body.etapa, escrito[0].body.empleado_id], [21, 2, EMP]);
  let m = mensajeEscaneo({ ...data, faltan: [] }, NOMBRES);
  assert.equal(m.tono, "verde");
  assert.equal(m.texto, "Pieza A-1 del módulo A: unidad 1 de 4, lado 1 de 3 en Canto.");
  assert.equal(m.detalle, "Van 1 de 12 lados (0 de 4 piezas completas).");

  // Tercer lado: la pieza queda pegada (pasos_pieza) y cuenta para el avance
  escrito = mock({ renglon, hechos: [], lados: [21, 21] });
  data = await (await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - PIEZA - A-1", etapa: 2 }, await token()))).json();
  assert.deepEqual(data.lados, { lado: 3, de: 3, hechos: 3, total: 12 });
  assert.deepEqual(data.conteo, { pasaron: 1, de: 4 });
  assert.deepEqual(data.progreso, { pasaron: 38, total: 51 });
  assert.deepEqual(escrito.map((x) => x.url.replace(/.*\/rest\/v1\//, "")), ["lados_pieza", "pasos_pieza?on_conflict=pieza_id,etapa"]);
  assert.equal(escrito[1].body.pieza_id, 21);
  m = mensajeEscaneo({ ...data, faltan: [] }, NOMBRES);
  assert.equal(m.texto, "Pieza A-1 del módulo A: unidad 1 de 4, lado 3 de 3 en Canto.");
  assert.match(m.detalle, /^✔ Pieza completa\. Van 3 de 12 lados \(1 de 4 piezas completas\)\. Canto: 38 de 51 piezas/);

  // Con la primera pegada sigue con la segunda: 3 + 1 lados hechos y este
  mock({ renglon, hechos: [21], lados: [21, 21, 21, 22] });
  data = await (await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - PIEZA - A-1", etapa: 2 }, await token()))).json();
  assert.equal(data.pieza.id, 22);
  assert.deepEqual(data.lados, { lado: 2, de: 3, hechos: 5, total: 12 });

  // En Corte (sin lados) se sigue escaneando una vez por pieza
  escrito = mock({ renglon, hechos: [] });
  data = await (await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - PIEZA - A-1", etapa: 1 }, await token()))).json();
  assert.equal(data.lados, undefined);
  assert.deepEqual(escrito.map((x) => x.url.replace(/.*\/rest\/v1\//, "")), ["pasos_pieza?on_conflict=pieza_id,etapa"]);
});

test("canto por lados — deshacer saca el último lado (y la pieza deja de estar completa)", async () => {
  const reciente = { id: 99, empleado_id: EMP, created_at: new Date(Date.now() - 60000).toISOString() };
  const lado = { id: 501, empleado_id: EMP, created_at: new Date(Date.now() - 60000).toISOString() };
  let escrito = mock({ paso: reciente, ultimo: lado });
  let res = await api.POST(req({ accion: "deshacer", pieza_id: 21, etapa: 2 }, await token()));
  assert.equal(res.status, 200);
  assert.deepEqual(escrito.map((x) => [x.metodo, x.url.replace(/.*\/rest\/v1\//, "")]), [
    ["DELETE", `pasos_pieza?id=eq.99&empresa_id=eq.${E}`],
    ["DELETE", `lados_pieza?id=eq.501&empresa_id=eq.${E}`],
  ]);
  // Un lado suelto (la pieza no estaba completa)
  escrito = mock({ ultimo: lado });
  res = await api.POST(req({ accion: "deshacer", pieza_id: 21, etapa: 2 }, await token()));
  assert.equal(res.status, 200);
  assert.deepEqual(escrito.map((x) => x.url.replace(/.*\/rest\/v1\//, "")), [`lados_pieza?id=eq.501&empresa_id=eq.${E}`]);
  // El lado de otro operario: solo gestión
  escrito = mock({ ultimo: { ...lado, empleado_id: OTRO } });
  res = await api.POST(req({ accion: "deshacer", pieza_id: 21, etapa: 2 }, await token()));
  assert.equal(res.status, 403);
  assert.equal(escrito.length, 0);
});

test("migración 209 — lados por pieza y escaneo de cada lado, con RLS; el chequeo de la base la conoce", async () => {
  const sql = readFileSync(new URL("../supabase/migrations/209_canto_por_lados.sql", import.meta.url), "utf8");
  assert.match(sql, /alter table public\.piezas_ot add column if not exists lados smallint/);
  assert.match(sql, /create table if not exists public\.lados_pieza/);
  assert.match(sql, /references public\.piezas_ot\(id\) on delete cascade/);
  assert.match(sql, /alter table public\.lados_pieza enable row level security/);
  assert.match(sql, /grant usage, select on sequence public\.lados_pieza_id_seq to authenticated/);
  assert.match(sql, /^do \$mig\$$/m);
  const { MIGRACIONES } = await import("../app/lib/esquemaMigraciones.js");
  assert.deepEqual(MIGRACIONES.find((x) => x.n === 209)?.tablas, { piezas_ot: ["lados"], lados_pieza: [] });
});

// ─── Escaneos de otra OT por error (27/11, Tadeo) ───

test("otra OT — de qué OT es cada código, y si es otra que la que se trabaja", async () => {
  const { otsDelCodigo, esDeOtraOt, otCanonica } = await import("../app/lib/piezas.js");
  assert.deepEqual(otsDelCodigo("OT M-7495 - PIEZA - LAT-1"), ["M-7495"]);
  assert.deepEqual(otsDelCodigo("OT M-7495 - MODULO - M.izq"), ["M-7495"]);
  assert.deepEqual(otsDelCodigo("M7819-GB2P-11"), ["M-7819"]);
  assert.deepEqual(otsDelCodigo("M7498-36-GB2P-11"), ["M-7498-36", "M-7498"], "con sub-OT, las dos lecturas");
  assert.deepEqual(otsDelCodigo("M7541-32"), ["M-7541"], "pieza que se llama con un número");
  assert.deepEqual(otsDelCodigo("7"), [], "el N° escrito a mano no dice la OT");
  assert.deepEqual(otsDelCodigo("cualquier cosa"), []);
  assert.equal(otCanonica("m7819"), "M-7819");

  assert.equal(esDeOtraOt(["M-7900"], "M-7961"), true);
  assert.equal(esDeOtraOt(["M-7961"], "m7961"), false, "la misma OT escrita distinto");
  assert.equal(esDeOtraOt(["M-7498-36", "M-7498"], "M-7498"), false, "sub-OT de la que se trabaja");
  assert.equal(esDeOtraOt(["M-7498"], "M-7498-36"), false);
  assert.equal(esDeOtraOt(["M-74"], "M-7498"), true, "no confunde un número con el comienzo de otro");
  assert.equal(esDeOtraOt(["M-7900"], null), false, "sin OT en curso no frena");
  assert.equal(esDeOtraOt([], "M-7961"), false, "sin saber la OT del código no frena");
});

test("otra OT — la cámara solo toma el código del recuadro del medio", async () => {
  const { codigosEnMira } = await import("../app/components/EscanerCodigo.jsx");
  const caja = (x, y) => ({ x: x - 10, y: y - 10, width: 20, height: 20 });
  const codigos = [
    { rawValue: "centro", boundingBox: caja(320, 240) },
    { rawValue: "borde", boundingBox: caja(30, 240) },
    { rawValue: "abajo", boundingBox: caja(320, 470) },
    { rawValue: "sin lugar" },
  ];
  assert.deepEqual(codigosEnMira(codigos, 640, 480).map((c) => c.rawValue), ["centro", "sin lugar"]);
  assert.equal(codigosEnMira(codigos, 0, 0).length, 4, "sin el tamaño del cuadro, todos");
});

test("otra OT — aviso amarillo si la OT ya está cerrada o terminada en la planilla", async () => {
  mock({ proyecto: { ot: "M-7495", estado: "cerrado" } });
  let data = await (await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - PIEZA - 7", etapa: 1 }, await token()))).json();
  assert.equal(data.ok, true, "se anota igual");
  assert.equal(data.otCerrada, "cerrada");
  let m = mensajeEscaneo(data, NOMBRES);
  assert.equal(m.tono, "amarillo");
  assert.match(m.detalle, /La OT M-7495 ya está cerrada\. Quedó anotado; si fue sin querer, tocá Deshacer\./);

  mock({ proyecto: { ot: "M-7495", estado: "activo", terminado_planilla: true } });
  data = await (await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - PIEZA - 7", etapa: 1 }, await token()))).json();
  assert.equal(data.otCerrada, "terminada");
  assert.match(mensajeEscaneo(data, NOMBRES).detalle, /figura terminada en la planilla/);

  mock({ proyecto: { ot: "M-7495", estado: "activo" } });
  data = await (await api.POST(req({ accion: "escanear", codigo: "OT M-7495 - PIEZA - 7", etapa: 1 }, await token()))).json();
  assert.equal(data.otCerrada, undefined);
  assert.equal(mensajeEscaneo(data, NOMBRES).tono, "verde");
});

/** Cámara de mentira: cada cuadro de la cola trae los códigos que "ve". */
function camaraFalsa(cuadros) {
  window.BarcodeDetector = class {
    static async getSupportedFormats() { return ["qr_code"]; }
    async detect() { return (cuadros.shift() || []).map((rawValue) => ({ rawValue })); }
  };
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [] }) } });
}

test("otra OT — con una tarea de la OT M-7961, una etiqueta de la M-7900 pregunta antes de anotarse", async () => {
  const pedidos = mockPantalla((b) => ({
    data: { ok: true, ya: false, pieza: { id: 9, ot: "M-7900", nombre: "LAT-1", unidad: 1, de: 1 }, etapa: b.etapa, requerida: true, faltan: [], progreso: null, etapaTerminada: null },
  }));
  camaraFalsa([["OT M-7900 - PIEZA - LAT-1"]]);
  try {
    render(<EscanearPiezas usuario={USUARIO} etapas={ETAPAS} tareaActiva={{ etapa: 2, codigo_proyecto: "M-7961" }} onClose={() => {}} />);
    assert.ok(screen.getByText("OT M-7961"));
    await waitFor(() => assert.ok(screen.getByText("Esta etiqueta es de la OT M-7900 y estás con la M-7961. ¿La anoto igual?")), { timeout: 2000 });
    assert.equal(pedidos.length, 0, "no se anotó sola");
    // "No": se descarta sin anotar
    fireEvent.click(screen.getByText("No"));
    assert.equal(screen.queryByText(/¿La anoto igual\?/), null);
    assert.equal(pedidos.length, 0);
  } finally {
    delete window.BarcodeDetector;
  }
});

test("otra OT — 'Sí, anotar' la anota y pasa a ser la OT en curso; dos etiquetas juntas no se anotan", async () => {
  const pedidos = mockPantalla((b) => ({
    data: { ok: true, ya: false, pieza: { id: 9, ot: "M-7900", nombre: "LAT-1", unidad: 1, de: 1 }, etapa: b.etapa, requerida: true, faltan: [], progreso: null, etapaTerminada: null },
  }));
  camaraFalsa([["OT M-7900 - PIEZA - LAT-1", "OT M-7961 - PIEZA - TAPA"], [], ["OT M-7900 - PIEZA - LAT-1"]]);
  try {
    render(<EscanearPiezas usuario={USUARIO} etapas={ETAPAS} tareaActiva={{ etapa: 2, codigo_proyecto: "M-7961" }} onClose={() => {}} />);
    await waitFor(() => assert.ok(screen.getByText("Hay más de una etiqueta en el recuadro: apuntá a una sola.")), { timeout: 2000 });
    await waitFor(() => assert.ok(screen.getByText("Sí, anotar")), { timeout: 2000 });
    assert.equal(pedidos.length, 0);
    fireEvent.click(screen.getByText("Sí, anotar"));
    await waitFor(() => assert.ok(screen.getByText("Pieza LAT-1 del módulo LAT pasó por Canto.")));
    assert.equal(pedidos.length, 1);
    assert.equal(pedidos[0].codigo, "OT M-7900 - PIEZA - LAT-1");
    assert.ok(screen.getByText("OT M-7900"), "ahora trabaja con la M-7900");
  } finally {
    delete window.BarcodeDetector;
  }
});

test("otra OT — sin tarea en curso, la primera pieza anotada marca la OT", async () => {
  mockPantalla((b) => ({
    data: { ok: true, ya: false, pieza: { id: 7, ot: "M-7495", nombre: "M.izq-11", unidad: 1, de: 1 }, etapa: b.etapa, requerida: true, faltan: [], progreso: null, etapaTerminada: null },
  }));
  render(<EscanearPiezas usuario={USUARIO} etapas={ETAPAS} tareaActiva={{ etapa: 1 }} onClose={() => {}} />);
  assert.ok(screen.getByText("La primera pieza que escanees marca la OT en curso."));
  fireEvent.change(screen.getByLabelText("Número de la pieza"), { target: { value: "7" } });
  fireEvent.click(screen.getByText("Anotar"));
  await waitFor(() => assert.ok(screen.getByText("OT M-7495")));
  fireEvent.click(screen.getByText("Cambiar"));
  assert.ok(screen.getByText("La primera pieza que escanees marca la OT en curso."));
});
