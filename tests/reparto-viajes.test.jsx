// tests/reparto-viajes.test.jsx — 28/12, cambio 9 del plan de integración: el
// Reparto del día arma los viajes de Logística (sin cargarlos dos veces).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { MARCA_REPARTO, esDelReparto, notasViaje, paradasDeCuadrilla, planViajes, textoViajes } from "../app/lib/repartoViajes.js";
import { avisosReparto } from "../app/lib/repartoAvisos.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/reparto/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const JUAN = "22222222-2222-4222-8222-222222222222";
const PEDRO = "33333333-3333-4333-8333-333333333333";
const FECHA = "2099-01-05";
const PROYECTOS = [
  { id: 1, ot: "7801", obra: "Casa Maipú", cliente: "Pérez", direccion: "Maipú 100", lat: -33.7, lng: -61.9 },
  { id: 2, ot: "7802", obra: "Casa Maipú", cliente: "Pérez", direccion: "Maipú 100", lat: null, lng: null },
  { id: 3, ot: "7900", obra: "Torre Norte", cliente: "Gómez", direccion: "", lat: null, lng: null },
];
const c = (extra = {}) => ({ vehiculo_id: 7, chofer_id: PEDRO, personas: [PEDRO, JUAN], ots: ["7801", "7802", "7900"], notas: null, orden: 0, ...extra });

test("paradasDeCuadrilla: una parada por obra con sus OT, dirección y pin", () => {
  const p = paradasDeCuadrilla(c(), PROYECTOS);
  assert.deepEqual(p.map((x) => [x.orden, x.nombre, x.ots, x.direccion, x.lat, x.accion, x.lugar_id]), [
    [1, "Casa Maipú", ["7801", "7802"], "Maipú 100", -33.7, "entregar", null],
    [2, "Torre Norte", ["7900"], null, null, "entregar", null],
  ]);
  assert.deepEqual(paradasDeCuadrilla(c({ ots: ["9999"] }), PROYECTOS), [], "OT que no existe: sin parada");
});

test("planViajes: crea, actualiza el que no salió, deja el que salió y cancela el que ya no tiene obras", () => {
  const nuestro = (id, numero, vehiculo_id, estado = "planificado") => ({ id, numero, vehiculo_id, estado, notas: MARCA_REPARTO });
  const viajes = [
    nuestro(10, 50, 7),
    nuestro(11, 51, 8, "en_camino"),
    nuestro(12, 52, 9),
    { id: 13, numero: 53, vehiculo_id: 7, estado: "planificado", notas: "Lo cargó Pedro" }, // a mano: no se toca
  ];
  const cuadrillas = [c(), c({ vehiculo_id: 8, ots: ["7900"] }), c({ vehiculo_id: 6, chofer_id: null, ots: ["7900"], notas: "Llevar escalera" }), c({ vehiculo_id: null, ots: ["7801"] }), c({ vehiculo_id: 5, ots: [] })];
  const plan = planViajes({ fecha: FECHA, cuadrillas, viajes, proyectos: PROYECTOS });
  assert.deepEqual(plan.cambiar.map((x) => [x.id, x.fila.chofer_id, x.paradas.length]), [[10, PEDRO, 2]]);
  assert.deepEqual(plan.salieron, [{ id: 11, numero: 51 }]);
  assert.deepEqual(plan.crear.map((x) => [x.fila.vehiculo_id, x.fila.tipo, x.fila.fecha, x.fila.chofer_id, x.fila.notas]), [[6, "distribucion", FECHA, null, `${MARCA_REPARTO}: Llevar escalera`]]);
  assert.deepEqual(plan.cancelar, [{ id: 12, numero: 52 }]);
  assert.ok(esDelReparto({ notas: notasViaje({ notas: "x" }) }));
  assert.equal(esDelReparto({ notas: "Lo cargó Pedro" }), false);
  assert.equal(textoViajes({ creados: [54], cambiados: [50], cancelados: [52], salieron: [51] }),
    "🚚 Viajes en Logística: nuevo el N° 54; actualizado el N° 50; cancelado el N° 52; el N° 51 ya salió y no se tocó.");
  assert.equal(textoViajes({ pasado: true }), "");
});

test("avisosReparto: el viaje que armó el reparto no es un choque; uno cargado a mano sí", () => {
  const base = { fecha: FECHA, vehiculos: [{ id: 7, patente: "AB123CD" }], gente: new Map() };
  const viaje = { id: 1, numero: 5, fecha: FECHA, estado: "planificado", vehiculo_id: 7, chofer_id: PEDRO };
  const choque = (v) => avisosReparto([{ ...c(), clave: "v7" }], { ...base, viajes: [v] }).filter((a) => a.clave.startsWith("viaje-"));
  assert.equal(choque({ ...viaje, notas: MARCA_REPARTO }).length, 0);
  assert.equal(choque({ ...viaje, notas: "a mano" }).length, 1);
});

// ─── /api/reparto ───

function mockRuta({ viajes = [] } = {}) {
  const escrito = [];
  let numero = 40;
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/vehiculos"), respond: () => ({ status: 200, body: [{ id: 7 }] }) },
    { match: (u) => u.includes("/rest/v1/empleados?id=eq."), respond: () => ({ status: 200, body: [{ nombre: "Tadeo Giri", apodo: "Tadeo" }] }) },
    { match: (u) => u.includes("/rest/v1/empleados"), respond: () => ({ status: 200, body: [{ id: JUAN }, { id: PEDRO }] }) },
    { match: (u) => u.includes("/rest/v1/proyectos"), respond: () => ({ status: 200, body: PROYECTOS }) },
    {
      match: (u) => /\/rest\/v1\/(reparto_cuadrillas|logistica_viajes|logistica_paradas)/.test(u),
      respond: (u, o) => {
        const tabla = u.match(/rest\/v1\/(\w+)/)[1];
        const body = o.body ? JSON.parse(o.body) : null;
        if (!o.method || o.method === "GET") {
          if (u.includes("order=numero.desc")) return { status: 200, body: [{ numero }] };
          return { status: 200, body: tabla === "logistica_viajes" ? viajes : [] };
        }
        escrito.push({ tabla, metodo: o.method, url: u, body });
        if (o.method === "DELETE") return { status: 204 };
        if (tabla === "logistica_viajes" && o.method === "POST") { numero = body.numero; return { status: 201, body: [{ id: 100 + numero, ...body }] }; }
        if (o.method === "PATCH") return { status: 200, body: [{ id: 1, ...body }] };
        return { status: 201, body: [].concat(body).map((b, i) => ({ id: i + 1, ...b })) };
      },
    },
  ]);
  return escrito;
}
const token = async () => (await signAccessToken({ empleadoId: JUAN, empresaId: E, legajo: 7, rol: "gerencial" })).token;
const pedir = async (body) => api.POST(new Request("http://localhost/api/reparto", {
  method: "POST", headers: { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
}));

test("/api/reparto — al guardar arma el viaje del vehículo con sus paradas; al volver a guardar lo actualiza", async () => {
  let escrito = mockRuta();
  let res = await pedir({ fecha: FECHA, cuadrillas: [c()] });
  let d = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(d.viajes, { creados: [41], cambiados: [], cancelados: [], salieron: [] });
  const viaje = escrito.find((x) => x.tabla === "logistica_viajes");
  assert.deepEqual([viaje.body.numero, viaje.body.tipo, viaje.body.vehiculo_id, viaje.body.chofer_id, viaje.body.estado, viaje.body.empresa_id], [41, "distribucion", 7, PEDRO, "planificado", E]);
  const paradas = escrito.find((x) => x.tabla === "logistica_paradas").body;
  assert.deepEqual(paradas.map((p) => [p.viaje_id, p.orden, p.nombre, p.ots]), [[141, 1, "Casa Maipú", ["7801", "7802"]], [141, 2, "Torre Norte", ["7900"]]]);

  escrito = mockRuta({ viajes: [{ id: 141, numero: 41, estado: "planificado", vehiculo_id: 7, chofer_id: PEDRO, notas: MARCA_REPARTO }] });
  d = await (await pedir({ fecha: FECHA, cuadrillas: [c({ chofer_id: JUAN, ots: ["7900"] })] })).json();
  assert.deepEqual(d.viajes.cambiados, [41]);
  assert.deepEqual(escrito.filter((x) => x.tabla !== "reparto_cuadrillas").map((x) => [x.tabla, x.metodo]), [["logistica_viajes", "PATCH"], ["logistica_paradas", "DELETE"], ["logistica_paradas", "POST"]]);
  assert.equal(escrito.find((x) => x.metodo === "PATCH").body.chofer_id, JUAN);

  // Un día que ya pasó: los viajes no se tocan
  escrito = mockRuta();
  d = await (await pedir({ fecha: "2020-01-01", cuadrillas: [c()] })).json();
  assert.equal(d.viajes.pasado, true);
  assert.ok(!escrito.some((x) => x.tabla.startsWith("logistica")));
});
