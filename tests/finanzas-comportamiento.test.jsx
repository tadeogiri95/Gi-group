// tests/finanzas-comportamiento.test.jsx — Budget 2027, parte 3 (13/12):
// cada rubro de costo del Estado de Resultados se marca Variable o Fijo.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { comportamientoDe, validarComportamiento, marcasCompletas, rubroDe, esRubroCosto, RUBROS_COSTO, VARIABLES_DE_ENTRADA } from "../app/lib/finanzasComportamiento.js";
import { configResultados } from "../app/lib/finanzasResultados.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/resultados/route.js");
const { default: FinanzasResultados } = await import("../app/components/FinanzasResultados.jsx");

const E = "12121212-1212-1212-1212-121212121212";
const EMP = "34343434-3434-3434-3434-343434343434";

test("valores de entrada: los variables del Budget; mano de obra directa fija", () => {
  assert.equal(comportamientoDe("CMV_MAT"), "V");
  assert.equal(comportamientoDe("CMV_TER"), "V");
  assert.equal(comportamientoDe("IMP_CI"), "V");
  assert.equal(comportamientoDe("IMP_DEB"), "V");
  assert.equal(comportamientoDe("FIN_COM_BAN"), "V", "con detalle, va por su rubro");
  assert.equal(comportamientoDe("CMV_MOD"), "F");
  assert.equal(comportamientoDe("GO_ADM_SUE"), "F");
  assert.equal(rubroDe("go_adm_sue"), "GO_ADM");
  // No se marcan: ingresos, intereses ganados ni ganancias
  for (const c of ["ING_ENT", "ING_NC", "FIN_RENTA", "IMP_GAN", "IMP_IVA", "", null]) assert.equal(comportamientoDe(c), null, String(c));
  assert.equal(esRubroCosto("GO_MUL"), true);
  assert.ok(VARIABLES_DE_ENTRADA.every((c) => RUBROS_COSTO.some((r) => r.clave === c)));
});

test("lo guardado manda; solo se guarda lo que cambia", () => {
  assert.equal(comportamientoDe("CMV_TER", { CMV_TER: "F" }), "F");
  assert.equal(comportamientoDe("GO_COM", { GO_COM: "V" }), "V");
  assert.deepEqual(validarComportamiento({ CMV_MAT: "V", CMV_TER: "F", GO_COM: "V", ING_ENT: "V", OTRO: "F" }), { comportamiento: { CMV_TER: "F", GO_COM: "V" } });
  assert.match(validarComportamiento({ CMV_MAT: "X" }).error, /Variable o Fijo/);
  assert.ok(validarComportamiento([]).error);
  assert.deepEqual(validarComportamiento(null), { comportamiento: {} });
  const m = marcasCompletas({ GO_ADM: "V" });
  assert.equal(m.GO_ADM, "V");
  assert.equal(m.CMV_MAT, "V");
  assert.equal(Object.keys(m).length, RUBROS_COSTO.length);
  // configResultados lo conserva (para que guardar otra cosa no lo borre)
  assert.deepEqual(configResultados({ comportamiento: { CMV_TER: "F", MAL: 3 } }).comportamiento, { CMV_TER: "F" });
  assert.equal("comportamiento" in configResultados({}), false);
});

const token = async (rol) => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;

test("/api/finanzas/resultados — guardar Variable/Fijo sin tocar el resto", async () => {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u) => u.includes("/rest/v1/config_sistema"),
      respond: (u, o) => {
        if (o?.method === "POST" || o?.method === "PATCH") { escrito.push(JSON.parse(o.body)); return { status: 201, body: [] }; }
        return { status: 200, body: [{ valor: { materiales_pct: 35, ponderador: {}, comportamiento: { GO_COM: "V" } } }] };
      },
    },
  ]);
  const post = async (body) => api.POST(new Request("http://localhost/api/finanzas/resultados", { method: "POST", headers: { Authorization: `Bearer ${await token("gerencial")}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }));
  assert.equal((await post({ accion: "config", comportamiento: { CMV_TER: "F", CMV_MAT: "V" } })).status, 200);
  assert.deepEqual(escrito[0].valor, { materiales_pct: 35, ponderador: {}, comportamiento: { CMV_TER: "F" } });
  assert.equal((await post({ accion: "config", comportamiento: { CMV_TER: "?" } })).status, 400);
  // Guardar el % de materiales deja la marca como estaba
  assert.equal((await post({ accion: "config", materiales_pct: 30 })).status, 200);
  assert.deepEqual(escrito[1].valor.comportamiento, { GO_COM: "V" });
  // Volver a los de entrada: se borra
  assert.equal((await post({ accion: "config", comportamiento: { CMV_MAT: "V" } })).status, 200);
  assert.equal("comportamiento" in escrito[2].valor, false);
});

const ESTADO = {
  meses: ["2027-01"],
  filas: [
    { tipo: "seccion", id: "ING", nombre: "Ingresos por entregas", valores: [1000], total: 1000 },
    { tipo: "grupo", id: "ING_ING_ENT", seccion: "ING", rubro: "ING_ENT", nombre: "Entregas", valores: [1000], total: 1000 },
    { tipo: "linea", id: "a", seccion: "ING", origen: "ING", grupo: "ENT", linea: "ING_ENT", nombre: "Entregas Generales", valores: [1000], total: 1000 },
    { tipo: "seccion", id: "CMV", nombre: "Costo de ventas", valores: [700], total: 700 },
    { tipo: "grupo", id: "CMV_CMV_MAT", seccion: "CMV", rubro: "CMV_MAT", nombre: "Materiales", valores: [400], total: 400 },
    { tipo: "linea", id: "b", seccion: "CMV", origen: "CMV", grupo: "MAT", linea: "CMV_MAT", nombre: "Costo de materiales", valores: [400], total: 400 },
    { tipo: "grupo", id: "CMV_CMV_MOD", seccion: "CMV", rubro: "CMV_MOD", nombre: "Mano de obra directa", valores: [300], total: 300 },
    { tipo: "linea", id: "c", seccion: "CMV", origen: "CMV", grupo: "MOD", linea: "CMV_MOD_SUE", nombre: "Sueldos de planta", valores: [300], total: 300 },
    { tipo: "seccion", id: "ADM", nombre: "Gastos de administración", valores: [50], total: 50 },
    { tipo: "linea", id: "d", seccion: "ADM", origen: "GO", grupo: "XYZ", linea: "GO_XYZ", nombre: "Gasto sin rubro conocido", valores: [50], total: 50 },
  ],
  config: { materiales_pct: 30, ponderador: {}, comportamiento: { CMV_MAT: "F" } },
  clasificado: true, sin_linea: [], hay_entregas: true, para_revisar: 0,
};

test("FinanzasResultados — marca de cada rubro y el cuadro ⚙ Variable / Fijo", async () => {
  const pedidos = [];
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (opts.method === "POST" && u.startsWith("/api/finanzas/resultados")) pedidos.push(JSON.parse(opts.body));
    if (u.startsWith("/api/finanzas/resultados")) return new Response(JSON.stringify(opts.method === "POST" ? { ok: true } : ESTADO), { status: 200 });
    return new Response(JSON.stringify({ ok: true, sin_link: true }), { status: 200 });
  };
  render(<FinanzasResultados />);
  await screen.findByText("Sueldos de planta");
  const marca = (texto) => screen.getByText(texto).closest("td").textContent;
  assert.match(marca("Materiales"), /· fijo$/, "lo guardado manda");
  assert.match(marca("Mano de obra directa"), /· fijo$/);
  assert.doesNotMatch(marca("Entregas"), /variable|fijo/);
  assert.doesNotMatch(marca("Sueldos de planta"), /variable|fijo/, "la marca va en el rubro, no se repite");
  assert.doesNotMatch(marca("Gasto sin rubro conocido"), /variable|fijo/);

  fireEvent.click(screen.getByRole("button", { name: "⚙ Variable / Fijo" }));
  const grupo = await screen.findByRole("group", { name: "Materiales: variable o fijo" });
  fireEvent.click(grupo.querySelector("button"));
  const ter = screen.getByRole("group", { name: "Trabajos de terceros: variable o fijo" });
  fireEvent.click([...ter.querySelectorAll("button")].find((b) => b.textContent === "Fijo"));
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => assert.equal(pedidos.length, 1));
  assert.equal(pedidos[0].accion, "config");
  assert.equal(pedidos[0].comportamiento.CMV_MAT, "V");
  assert.equal(pedidos[0].comportamiento.CMV_TER, "F");
  assert.equal(pedidos[0].comportamiento.CMV_MOD, "F");
});
