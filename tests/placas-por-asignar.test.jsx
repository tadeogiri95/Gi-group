// tests/placas-por-asignar.test.jsx — Placas cortadas sin OT (03/12): el
// operario registra el consumo sin OT y la oficina lo asigna según las piezas
// escaneadas en Corte (avance del corte × necesidad − lo ya asignado).
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import {
  esPorAsignar, etapaCorte, espesorDe, parecido, placaDelMaterial, avanceCorte, necesidadesPorOt,
  asignadoPorOt, repartirPorAsignar, placasPorAsignar, partirCortes, claveMaterial,
} from "../app/lib/placasPorAsignar.js";
import { faltaOtRetiro, notasSinOt, MOTIVOS_SIN_OT } from "../app/lib/movimientosStock.js";
import { placasPorAsignarBody } from "../app/lib/schemas.ts";
import { opcionesBoton } from "../app/lib/menuGestion.js";
import { reglasPieza } from "../app/lib/piezas.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/stock/placas/route.js");
const { default: PlacasPorAsignar } = await import("../app/components/PlacasPorAsignar.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const BLANCA = { sku: "1.1.1.1", nombre: "MELAMINA BLANCA 18 MM", unidad: "UN", division: "MADERA", familia: "Placas, chapas, mallas y paneles", activo: true };
const GRAFITO = { sku: "1.1.1.2", nombre: "MELAMINA GRAFITO 18 MM", unidad: "UN", division: "MADERA", familia: "Placas, chapas, mallas y paneles", activo: true };
const FONDO = { sku: "1.1.4.1", nombre: "FIBROPLUS BLANCO 3 MM", unidad: "UN", division: "MADERA", familia: "Placas, chapas, mallas y paneles", activo: true };
const NOTA = "Sin OT: Placas por asignar · 10 placas de 1 tipo; se asignan a las OT con los escaneos de Corte";

// ─── Reglas ───

test("por asignar — motivo válido para el retiro sin OT, pero no se ofrece en la lista", () => {
  assert.equal(faltaOtRetiro("consumo", null, "Placas por asignar"), false);
  assert.equal(MOTIVOS_SIN_OT.includes("Placas por asignar"), false);
  assert.match(notasSinOt("x", "Placas por asignar"), /^Sin OT: Placas por asignar · x$/);
  assert.equal(esPorAsignar({ tipo: "consumo", ot: null, notas: NOTA }), true);
  assert.equal(esPorAsignar({ tipo: "consumo", ot: "M-1", notas: NOTA }), false);
  assert.equal(esPorAsignar({ tipo: "consumo", ot: null, notas: NOTA, anulado: true }), false);
  assert.equal(esPorAsignar({ tipo: "consumo", ot: null, notas: "Sin OT: Uso general del taller" }), false);
});

test("etapa de corte — la que se llama Corte o Seccionado; si no, la primera que no es por lados", () => {
  const reglas = reglasPieza([
    { codigo: 2, nombre: "Canto", orden: 2, por_pieza: true, columna_pieza: "L1A, L1B" },
    { codigo: 1, nombre: "Seccionado", orden: 1, por_pieza: true },
  ]);
  assert.equal(etapaCorte(reglas).codigo, 1);
  assert.equal(etapaCorte(reglasPieza([{ codigo: 5, nombre: "Uno", por_pieza: true }])).codigo, 5);
  assert.equal(etapaCorte([]), null);
});

test("placa del material — espesor y palabras; primero las necesidades de la OT, después lo recordado, después el catálogo", () => {
  assert.equal(espesorDe("MELAMINA SOBRE MDF 18MM BLANCO"), 18);
  assert.equal(espesorDe("MDF 18 BLANCO"), 18);
  assert.equal(espesorDe("BLANCO"), null);
  assert.equal(parecido("MDF 18 BLANCO", GRAFITO), 0);
  assert.equal(parecido("MDF 15 BLANCO", BLANCA), -1, "otro espesor");
  // La OT necesita las dos melaminas: gana la del color
  assert.deepEqual(placaDelMaterial({ material: "MDF 18MM BLANCA", deLaOt: [BLANCA, GRAFITO] }).sku, BLANCA.sku);
  // Una sola placa de ese espesor en la OT: esa, aunque no diga el color
  assert.equal(placaDelMaterial({ material: "MDF 18MM", deLaOt: [BLANCA, FONDO] }).sku, BLANCA.sku);
  // Empate en la OT: lo recordado decide
  const empate = placaDelMaterial({ material: "MELAMINA 18", deLaOt: [BLANCA, GRAFITO] });
  assert.equal(empate.sku, null);
  assert.equal(empate.opciones.length, 2);
  const rec = new Map([[claveMaterial("Melamina 18"), GRAFITO.sku]]);
  assert.deepEqual(placaDelMaterial({ material: "MELAMINA 18", deLaOt: [BLANCA, GRAFITO], recordados: rec }), { sku: GRAFITO.sku, por: "recordado", opciones: [BLANCA, GRAFITO] });
  // Sin nada en la OT: el único del catálogo que se parece
  assert.equal(placaDelMaterial({ material: "GRAFITO 18", catalogo: [BLANCA, GRAFITO, FONDO] }).por, "unico");
  assert.equal(placaDelMaterial({ material: "ROBLE 18", catalogo: [BLANCA, GRAFITO] }).sku, null);
});

test("avance — m² de piezas escaneadas en Corte sobre el total de ese material; sin medidas, por piezas", () => {
  const piezas = [
    { id: 1, ot: "A", material: "BLANCA", l1: 1000, l2: 500 },
    { id: 2, ot: "A", material: "BLANCA", l1: 1000, l2: 500 },
    { id: 3, ot: "A", material: "BLANCA", l1: 1000, l2: 1000 },
    { id: 4, ot: "A", material: "OTRO", l1: 100, l2: 100 },
    { id: 5, ot: "B", material: "BLANCA", l1: null, l2: null },
    { id: 6, ot: "B", material: "BLANCA", l1: 500, l2: 500 },
  ];
  const av = avanceCorte({ piezas, cortadas: new Set([1, 3, 5]), skuDe: (ot, m) => (m === "BLANCA" ? "S" : null) });
  assert.equal(av.get("A|S").avance, 0.75);
  assert.equal(av.get("A|S").m2, 2);
  assert.equal(av.get("B|S").avance, 0.5, "una sin medidas: por piezas");
  assert.equal(av.size, 2, "el material sin placa no cuenta");
});

test("necesidades — último cambio de Gypi manda; obras terminadas no; asignado = retiros menos devoluciones", () => {
  const nec = necesidadesPorOt(
    [{ ot: "A", sku: "S", cantidad: 6 }, { ot: "A", sku: "S", cantidad: 4 }, { ot: "B", sku: "S", cantidad: 3 }, { ot: "C", sku: "S", cantidad: 9, obra_terminada: true }],
    [{ ot: "B", sku: "S", cantidad: 5, created_at: "2026-12-01" }],
  );
  assert.equal(nec.get("A").get("S"), 10);
  assert.equal(nec.get("B").get("S"), 5);
  assert.equal(nec.has("C"), false);
  const asig = asignadoPorOt([{ ot: "A", sku: "S", tipo: "consumo", cantidad: 3 }, { ot: "A", sku: "S", tipo: "devolucion", cantidad: 1 }, { ot: "A", sku: "S", tipo: "consumo", cantidad: 9, anulado: true }, { ot: null, sku: "S", tipo: "consumo", cantidad: 5 }]);
  assert.equal(asig.get("A|S"), 2);
  assert.equal(asig.size, 1);
});

test("reparto — si alcanza, a cada OT lo que le falta y el resto espera; si no, según lo que le falta", () => {
  assert.deepEqual(repartirPorAsignar(10, [{ falta: 3 }, { falta: 2.25 }]), [3, 2.3]);
  assert.deepEqual(repartirPorAsignar(4, [{ falta: 6 }, { falta: 2 }]), [3, 1]);
  assert.deepEqual(repartirPorAsignar(1, [{ falta: 1 }, { falta: 1 }, { falta: 1 }]), [0.4, 0.3, 0.3]);
  assert.deepEqual(repartirPorAsignar(5, [{ falta: 0 }]), [0]);
  assert.deepEqual(repartirPorAsignar(0, [{ falta: 2 }]), [0]);
});

test("por placa — le toca = necesidad × avance; falta = le toca − ya asignado", () => {
  const nec = new Map([["A", new Map([["S", 10]])], ["B", new Map([["S", 4]])], ["C", new Map([["S", 2]])]]);
  const avance = new Map([
    ["A|S", { avance: 0.4, cortadas: 4, piezas: 10 }],
    ["B|S", { avance: 1, cortadas: 2, piezas: 2 }],
  ]);
  const [p] = placasPorAsignar({
    porAsignar: [{ id: 2, sku: "S", cantidad: 5, fecha: "2026-12-02" }, { id: 1, sku: "S", cantidad: 3, fecha: "2026-12-01" }],
    necesidades: nec, asignado: new Map([["A|S", 1]]), avance,
  });
  assert.equal(p.porAsignar, 8);
  assert.deepEqual(p.cortes.map((c) => c.id), [1, 2], "el corte más viejo primero");
  // A: 10 × 40 % = 4, ya tiene 1 → falta 3. B: 4 × 100 % = 4 → falta 4. C: sin piezas en Gypi
  assert.deepEqual(p.renglones.map((r) => [r.ot, r.leToca, r.falta, r.propuesta]), [["B", 4, 4, 4], ["A", 4, 3, 3]]);
  assert.equal(p.sobra, 1);
  assert.deepEqual(p.sinEscaneos, ["C"]);
});

test("asignar — cada corte se reparte entre las OT (el más viejo primero) y lo que sobra queda por asignar con su fecha", () => {
  const c1 = { id: 1, cantidad: 3, fecha: "2026-12-01" };
  const c2 = { id: 2, cantidad: 5, fecha: "2026-12-02" };
  const r = partirCortes([c2, c1], [{ ot: "B", cantidad: 4 }, { ot: "A", cantidad: 2.5 }]);
  assert.deepEqual(r.nuevos.map((n) => [n.corte.id, n.ot, n.cantidad]), [[1, "B", 3], [2, "B", 1], [2, "A", 2.5]]);
  assert.deepEqual(r.resto.map((x) => [x.corte.id, x.cantidad]), [[2, 1.5]]);
  assert.match(partirCortes([c1], [{ ot: "A", cantidad: 4 }]).error, /más de lo que hay/);
  assert.ok(partirCortes([c1], []).error);
});

test("migración 224 — tabla con RLS por empresa; menú solo para la oficina", () => {
  const sql = readFileSync(new URL("../supabase/migrations/224_placa_articulos.sql", import.meta.url), "utf8");
  assert.match(sql, /create table if not exists public\.placa_articulos/);
  assert.match(sql, /placa_articulos enable row level security/);
  assert.match(sql, /revoke all on public\.placa_articulos from anon/);
  assert.match(sql, /do \$mig\$/);
  const empresa = { modulos: null };
  assert.ok(opcionesBoton("inventario", empresa, { rol: "gerencial" }).some((o) => o.id === "placas-por-asignar"));
  assert.equal(opcionesBoton("inventario", empresa, { rol: "operativo" }).some((o) => o.id === "placas-por-asignar"), false);
  assert.equal(placasPorAsignarBody.safeParse({ accion: "asignar", sku: "1.1", renglones: [{ ot: "A", cantidad: -1 }] }).success, false);
  assert.equal(placasPorAsignarBody.safeParse({ accion: "elegir", material: "MDF 18", sku: "1.1" }).success, true);
});

// ─── Ruta ───

async function token(rol = "gerencial") {
  return (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
}
const pedir = (t, body) => new Request("http://localhost/api/stock/placas", body
  ? { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: JSON.stringify(body) }
  : { headers: { Authorization: `Bearer ${t}` } });

const CORTES = [
  { id: 11, sku: BLANCA.sku, nombre: BLANCA.nombre, unidad: "UN", division: "MADERA", cantidad: 6, fecha: "2026-12-01", notas: NOTA, empleado_id: EMP, legajo: 3, empleado_nombre: "Juan", tipo: "consumo", ot: null, anulado: false },
  { id: 12, sku: BLANCA.sku, nombre: BLANCA.nombre, unidad: "UN", division: "MADERA", cantidad: 4, fecha: "2026-12-02", notas: NOTA, empleado_id: EMP, legajo: 3, empleado_nombre: "Juan", tipo: "consumo", ot: null, anulado: false },
];

function mockRuta({ cortes = CORTES, anulan = null, recordadosFalla = false } = {}) {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/etapas?"), respond: () => ({ status: 200, body: [{ codigo: 1, nombre: "Corte", orden: 1, por_pieza: true }, { codigo: 2, nombre: "Canto", orden: 2, por_pieza: true, columna_pieza: "L1A" }] }) },
    { match: (u) => u.includes("/rest/v1/necesidades_stock?") && u.includes("select=ot,sku,cantidad"), respond: () => ({ status: 200, body: [{ ot: "M-1", sku: BLANCA.sku, cantidad: 10 }, { ot: "M-2", sku: BLANCA.sku, cantidad: 4 }] }) },
    { match: (u) => u.includes("/rest/v1/necesidades_stock?"), respond: () => ({ status: 200, body: [{ ot: "M-1", sku: BLANCA.sku }, { ot: "M-1", sku: GRAFITO.sku }, { ot: "M-2", sku: BLANCA.sku }] }) },
    { match: (u) => u.includes("/rest/v1/necesidades_cambios?"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/articulos_stock?"), respond: () => ({ status: 200, body: [BLANCA, GRAFITO, FONDO] }) },
    { match: (u) => u.includes("/rest/v1/placa_articulos?") && !recordadosFalla, respond: (u, o) => {
      if (o?.method === "POST") { escrito.push({ url: u, body: JSON.parse(o.body) }); return { status: 201, body: [] }; }
      return { status: 200, body: [] };
    } },
    { match: (u) => u.includes("/rest/v1/placa_articulos?"), respond: () => ({ status: 404, body: { code: "42P01", message: "relation \"public.placa_articulos\" does not exist" } }) },
    { match: (u) => u.includes("/rest/v1/piezas_ot?"), respond: () => ({ status: 200, body: [
      { id: 1, ot: "M-1", material: "MDF 18MM BLANCO", l1: 1000, l2: 1000 },
      { id: 2, ot: "M-1", material: "MDF 18MM BLANCO", l1: 1000, l2: 1000 },
      { id: 3, ot: "M-1", material: "MELAMINA 18", l1: 1000, l2: 1000 },
      { id: 4, ot: "M-2", material: "MDF 18MM BLANCO", l1: 500, l2: 500 },
    ] }) },
    { match: (u) => u.includes("/rest/v1/pasos_pieza?"), respond: (u) => { assert.match(u, /etapa=eq\.1/); return { status: 200, body: [{ pieza_id: 1 }, { pieza_id: 4 }] }; } },
    { match: (u) => u.includes("/rest/v1/proyectos?"), respond: () => ({ status: 200, body: [{ ot: "M-1" }, { ot: "M-2" }] }) },
    {
      match: (u) => u.includes("/rest/v1/movimientos_stock"),
      respond: (u, o) => {
        if (o?.method === "POST") { escrito.push({ url: u, body: JSON.parse(o.body) }); return { status: 201, body: [] }; }
        if (o?.method === "PATCH") { escrito.push({ url: u, body: JSON.parse(o.body), patch: true }); return { status: 200, body: (anulan || cortes).map((c) => ({ id: c.id })) }; }
        if (u.includes("ot=is.null")) return { status: 200, body: cortes };
        return { status: 200, body: [{ ot: "M-2", sku: BLANCA.sku, cantidad: 1, tipo: "consumo" }] };
      },
    },
  ]);
  return escrito;
}

test("/api/stock/placas GET — por placa, el reparto según los escaneos de Corte; los materiales sin placa", async () => {
  mockRuta();
  const res = await api.GET(pedir(await token()));
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.equal(d.placas.length, 1);
  const [p] = d.placas;
  assert.equal(p.porAsignar, 10);
  assert.equal(p.articulo.nombre, BLANCA.nombre);
  // M-1: 1 de 2 m² de MDF 18 BLANCO → 50 % de 10 = 5. M-2: 100 % de 4 = 4, ya tiene 1 → 3
  assert.deepEqual(p.renglones.map((r) => [r.ot, r.avance, r.leToca, r.asignado, r.falta, r.propuesta]), [["M-1", 0.5, 5, 0, 5, 5], ["M-2", 1, 4, 1, 3, 3]]);
  assert.equal(p.sobra, 2);
  assert.deepEqual(p.cortes.map((c) => [c.cantidad, c.fecha, c.empleado]), [[6, "2026-12-01", "Juan"], [4, "2026-12-02", "Juan"]]);
  // "MELAMINA 18" en M-1 puede ser la blanca o la grafito: la elige la oficina
  assert.deepEqual(d.materiales.map((m) => [m.ot, m.material, m.opciones.length]), [["M-1", "MELAMINA 18", 2]]);
  assert.equal(d.falta224, false);
});

test("/api/stock/placas — solo la oficina; sin la 224 avisa pero calcula", async () => {
  mockRuta();
  assert.equal((await api.GET(pedir(await token("operativo")))).status, 403);
  mockRuta({ recordadosFalla: true });
  const d = await (await api.GET(pedir(await token()))).json();
  assert.equal(d.falta224, true);
  assert.equal(d.placas.length, 1);
  mockRuta({ recordadosFalla: true });
  assert.equal((await api.POST(pedir(await token(), { accion: "elegir", material: "MELAMINA 18", sku: GRAFITO.sku }))).status, 409);
});

test("/api/stock/placas POST asignar — anula los por asignar y crea los consumos con OT; el resto sigue por asignar", async () => {
  const escrito = mockRuta();
  const res = await api.POST(pedir(await token(), { accion: "asignar", sku: BLANCA.sku, renglones: [{ ot: "M-1", cantidad: 5 }, { ot: "M-2", cantidad: 3 }] }));
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.deepEqual([d.asignado, d.quedan, d.ots], [8, 2, ["M-1", "M-2"]]);
  const patch = escrito.find((x) => x.patch);
  assert.match(patch.url, /id=in\.\(11,12\)/);
  assert.equal(patch.body.anulado, true);
  const filas = escrito.find((x) => x.url.includes("movimientos_stock") && !x.patch).body;
  assert.deepEqual(filas.map((f) => [f.ot, f.cantidad, f.fecha]), [["M-1", 5, "2026-12-01"], ["M-2", 1, "2026-12-01"], ["M-2", 2, "2026-12-02"], [null, 2, "2026-12-02"]]);
  assert.equal(filas[0].empleado_nombre, "Juan", "queda quién cortó");
  assert.match(filas[0].notas, /asignadas con los escaneos de Corte/);
  assert.equal(filas[3].notas, NOTA, "lo que sobra sigue por asignar");
});

test("/api/stock/placas POST — más de lo que hay, OT que no existe u otro que ya asignó", async () => {
  mockRuta();
  assert.equal((await api.POST(pedir(await token(), { accion: "asignar", sku: BLANCA.sku, renglones: [{ ot: "M-1", cantidad: 11 }] }))).status, 400);
  mockRuta();
  assert.equal((await api.POST(pedir(await token(), { accion: "asignar", sku: BLANCA.sku, renglones: [{ ot: "M-9", cantidad: 1 }] }))).status, 404);
  const escrito = mockRuta({ anulan: [CORTES[0]] });
  assert.equal((await api.POST(pedir(await token(), { accion: "asignar", sku: BLANCA.sku, renglones: [{ ot: "M-1", cantidad: 1 }] }))).status, 409);
  const patches = escrito.filter((x) => x.patch);
  assert.equal(patches.length, 2, "se vuelve atrás lo que se llegó a anular");
  assert.equal(patches[1].body.anulado, false);
  assert.equal(escrito.some((x) => !x.patch && x.url.includes("movimientos_stock")), false);
});

test("/api/stock/placas POST elegir — recuerda la placa del material", async () => {
  const escrito = mockRuta();
  assert.equal((await api.POST(pedir(await token(), { accion: "elegir", material: "Melamina 18", sku: GRAFITO.sku }))).status, 200);
  const rec = escrito.find((x) => x.url.includes("placa_articulos"));
  assert.match(rec.url, /on_conflict=empresa_id,material/);
  assert.deepEqual([rec.body[0].material, rec.body[0].sku], ["MELAMINA 18", GRAFITO.sku]);
});

// ─── Pantalla ───

test("pantalla — muestra el reparto propuesto, deja cambiarlo y asigna", async () => {
  const enviados = [];
  global.fetch = async (url, opts = {}) => {
    if (opts.method === "POST") {
      enviados.push(JSON.parse(opts.body));
      return new Response(JSON.stringify({ ok: true, asignado: 6, quedan: 4, ots: ["M-1", "M-2"] }), { status: 200 });
    }
    return new Response(JSON.stringify({
      placas: enviados.length ? [] : [{
        sku: BLANCA.sku, articulo: { sku: BLANCA.sku, nombre: BLANCA.nombre, unidad: "UN" }, porAsignar: 10, sobra: 2,
        cortes: [{ id: 11, cantidad: 10, fecha: "2026-12-01", empleado: "Juan" }],
        renglones: [{ ot: "M-1", avance: 0.5, cortadas: 1, piezas: 2, necesidad: 10, leToca: 5, asignado: 0, falta: 5, propuesta: 5 }, { ot: "M-2", avance: 1, cortadas: 1, piezas: 1, necesidad: 4, leToca: 4, asignado: 1, falta: 3, propuesta: 3 }],
        sinEscaneos: ["M-3"],
      }],
      materiales: [{ ot: "M-1", material: "MELAMINA 18", opciones: [{ sku: BLANCA.sku, nombre: BLANCA.nombre }, { sku: GRAFITO.sku, nombre: GRAFITO.nombre }] }],
      catalogo: [],
    }), { status: 200 });
  };
  render(<PlacasPorAsignar />);
  await screen.findByText(BLANCA.nombre);
  assert.ok(screen.getByText("¿Qué placa es cada material?"));
  assert.ok(screen.getByText(/También la necesita la OT M-3/));
  const m1 = screen.getByLabelText(`${BLANCA.nombre} para la OT M-1`);
  assert.equal(m1.value, "5");
  assert.ok(screen.getByText(/Asignás 8 de 10 UN; el resto \(2\) espera/));
  // Más de lo que hay: no deja
  fireEvent.change(m1, { target: { value: "8" } });
  assert.ok(screen.getByText(/Suman 11: hay solo 10 por asignar/));
  assert.equal(screen.getByRole("button", { name: "Asignar" }).disabled, true);
  fireEvent.change(m1, { target: { value: "3" } });
  fireEvent.click(screen.getByRole("button", { name: "Asignar" }));
  await waitFor(() => assert.equal(enviados.length, 1));
  assert.deepEqual(enviados[0], { accion: "asignar", sku: BLANCA.sku, renglones: [{ ot: "M-1", cantidad: 3 }, { ot: "M-2", cantidad: 3 }] });
  await screen.findByText(/asignadas a las OT M-1, M-2; quedan 4 por asignar/);
  assert.ok(await screen.findByText("No hay placas por asignar."));
});
