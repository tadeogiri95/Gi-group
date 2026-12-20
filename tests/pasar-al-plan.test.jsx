// tests/pasar-al-plan.test.jsx — A1 del manual de gerencia (20/12): del
// presupuesto aprobado al Plan de trabajo (renglón por tramos de columnas, la
// OT sigue naciendo en la planilla) y el presupuesto queda ligado a su OT.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { letraColumna, leerHojaPlan, renglonPlan, tramosPlan, descripcionPresupuesto } from "../app/lib/pasarAlPlan.js";
import { ajustesDe } from "../app/lib/presupuestos.js";

if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/presupuestos/route.js");
const { default: PasarAlPlan, textoVinculo } = await import("../app/components/PasarAlPlan.jsx");

const CSV = [
  ",NUMERO SIGUIENTE,7933,,,",
  ",,,,,",
  "OT,CLIENTE,PROYECTO / OBRA,DIVISION,DESCRIPCION,ENTREGA,TOTAL,PRECIO,PRESUPUESTO",
  "7932,Pérez,Casa,Muebles,Cocina,1/12/2026,=H4*1,1000,P-2026-1",
].join("\n");

test("columnas — A, Z, AA, AE", () => {
  assert.deepEqual([0, 25, 26, 30].map(letraColumna), ["A", "Z", "AA", "AE"]);
});

test("hoja — títulos de la fila con OT y el NUMERO SIGUIENTE de arriba", () => {
  const h = leerHojaPlan(CSV);
  assert.equal(h.titulos[0], "OT");
  assert.equal(h.titulos.length, 9);
  assert.equal(h.siguiente, "7933");
  assert.deepEqual(leerHojaPlan("a,b\n1,2"), { titulos: [], siguiente: null });
});

test("renglón — cada dato en su columna y de a tramos seguidos (no pisa fórmulas)", () => {
  const { titulos } = leerHojaPlan(CSV);
  const r = renglonPlan(titulos, { ot: "7933", cliente: "Ana\tLópez", descripcion: "Cocina / Vestidor", precio: 1234567.8, codigo: "P-2026-230" });
  assert.deepEqual(r.map((c) => [c.letra, c.valor]), [["A", "7933"], ["B", "Ana López"], ["E", "Cocina / Vestidor"], ["H", "1234567,80"], ["I", "P-2026-230"]]);
  const t = tramosPlan(r);
  assert.deepEqual(t.map((x) => [x.nombre, x.texto]), [["Columnas A a B", "7933\tAna López"], ["Columna E", "Cocina / Vestidor"], ["Columnas H a I", "1234567,80\tP-2026-230"]]);
  assert.equal(descripcionPresupuesto([{ nombre: "Cocina" }, { nombre: " Cocina " }, { nombre: "Vestidor" }, {}]), "Cocina / Vestidor");
});

test("ajustes — la OT ligada se conserva solo si es válida", () => {
  assert.equal(ajustesDe({ ot: "7932", ot_at: "2026-12-20T10:00:00Z" }).ot, "7932");
  assert.equal(ajustesDe({ ot: "<script>" }).ot, undefined);
  assert.equal("ot" in ajustesDe({}), false);
});

// ─── API ───
const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
async function pedido(metodo, body) {
  const { token } = await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 1, rol: "gerencial" });
  return api[metodo](new Request("http://localhost/api/presupuestos", { method: metodo, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }));
}
function mock({ estado = "aprobado", ajustes = {}, link = "https://docs.google.com/spreadsheets/d/e/x/pub?output=csv", proyecto = null } = {}) {
  const escritos = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.startsWith("https://docs.google.com/"), respond: () => ({ status: 200, body: CSV, headers: { "content-type": "text/csv" } }) },
    { match: (u) => u.includes("/rest/v1/empresa?id=eq.") && !u.includes("email_verificado"), respond: () => ({ status: 200, body: [{ plan_activo: "planta_40", plan_vence: "2099-01-01", addons: [] }] }) },
    { match: (u) => u.includes("/rest/v1/empleados?id=eq."), respond: () => ({ status: 200, body: [{ id: EMP, nombre: "Dueño", rol: "gerencial" }] }) },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: () => ({ status: 200, body: link ? [{ valor: { url: link } }] : [] }) },
    { match: (u) => u.includes("/rest/v1/proyectos?"), respond: () => ({ status: 200, body: proyecto ? [proyecto] : [] }) },
    { match: (u) => u.includes("/rest/v1/costos_empresa"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u) => u.includes("/rest/v1/presupuestos"),
      respond: (u, o) => {
        if (o?.method === "PATCH" || o?.method === "POST") { const b = JSON.parse(o.body); escritos.push({ metodo: o.method, url: decodeURIComponent(u), body: b }); return { status: 200, body: [{ id: 7, ...b }] }; }
        return { status: 200, body: [{ id: 7, codigo: "P-2026-230", anio: 2026, numero: 230, version: 1, cliente: "Ana", estado, items: [{ id: "a", nombre: "Cocina", cantidad: 1, materiales: [], precio_manual: 1000 }], ajustes }] };
      },
    },
    { match: (u) => /\/rest\/v1\/[a-z_]+\?/.test(u), respond: () => ({ status: 200, body: [] }) },
  ]);
  return escritos;
}

test("API — sin aprobar no pasa; aprobado trae títulos, siguiente y datos; ligar guarda la OT", async () => {
  mock({ estado: "enviado" });
  assert.equal((await pedido("POST", { accion: "plan_renglon", id: 7 })).status, 409);
  mock();
  let res = await pedido("POST", { accion: "plan_renglon", id: 7 });
  const d = await res.json();
  assert.equal(res.status, 200, JSON.stringify(d));
  assert.equal(d.titulos[0], "OT");
  assert.equal(d.siguiente, "7933");
  assert.equal(d.datos.codigo, "P-2026-230");
  assert.equal(d.datos.descripcion, "Cocina");
  const escritos = mock({ proyecto: { ot: "7933", cliente: "Ana" } });
  res = await pedido("POST", { accion: "ligar_ot", id: 7, ot: "7933" });
  const l = await res.json();
  assert.equal(l.ot, "7933");
  assert.equal(l.en_plan.ot, "7933");
  const patch = escritos.find((x) => x.metodo === "PATCH");
  assert.equal(patch.body.ajustes.ot, "7933");
  assert.ok(patch.url.includes(`empresa_id=eq.${E}`));
  assert.equal((await pedido("POST", { accion: "ligar_ot", id: 7, ot: "<x>" })).status, 400);
});

test("API — sin link del Plan avisa y da los datos sueltos", async () => {
  mock({ link: null });
  const d = await (await pedido("POST", { accion: "plan_renglon", id: 7 })).json();
  assert.deepEqual(d.titulos, []);
  assert.match(d.aviso, /Planillas conectadas/);
});

test("API — guardar no borra la OT ligada (aunque el navegador no la mande)", async () => {
  const escritos = mock({ ajustes: { ot: "7933", ot_at: "2026-12-20T10:00:00Z" } });
  const res = await pedido("PATCH", { id: 7, cliente: "Ana", fecha: "2026-12-20", items: [], ajustes: { rentabilidad: 80 } });
  assert.equal(res.status, 200);
  assert.equal(escritos.find((x) => x.metodo === "PATCH").body.ajustes.ot, "7933");
});

test("pantalla — textos del vínculo y el renglón por tramos para copiar", async () => {
  assert.match(textoVinculo(null), /Todavía no pasó/);
  assert.match(textoVinculo("7933", { ot: "7933" }), /ya está en el Plan de trabajo ✓/);
  assert.match(textoVinculo("7933", false), /Todavía no aparece/);
  render(<PasarAlPlan id={7} aprobado={false} />);
  assert.ok(screen.getByText(/Cuando el cliente lo apruebe/));
  cleanup();
  const { titulos } = leerHojaPlan(CSV);
  global.fetch = async () => Response.json({ ok: true, titulos, siguiente: "7933", datos: { cliente: "Ana", descripcion: "Cocina", precio: 1000, codigo: "P-2026-230" } });
  render(<PasarAlPlan id={7} aprobado />);
  fireEvent.click(screen.getByRole("button", { name: "📋 Pasar al Plan de trabajo" }));
  const tramos = await screen.findByRole("list", { name: "Tramos para pegar" });
  assert.match(tramos.textContent, /Columnas A a B/);
  assert.match(tramos.textContent, /H · PRECIO: 1000,00/);
  assert.equal(screen.getByLabelText(/Número de OT/).value, "7933");
  assert.ok(screen.getByRole("button", { name: "Listo: ligar el presupuesto a la OT 7933" }));
});
