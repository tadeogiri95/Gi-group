// tests/administracion-contable.test.jsx — P1 del manual de gerencia (20/12),
// parte 1: el rol "Administración contable" (migración 248). Una persona de
// Administración que el titular tilda carga facturas, gastos y cobros en
// Finanzas; no paga, no ajusta ni corrige lo de otros.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { jwtVerify } from "jose";
import { cleanup } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";
afterEach(() => cleanup());

const { accesoDe, esContable, puedeSerContable } = await import("../app/lib/accesos.js");
const { invalidarCacheAccesos, esContableSesion } = await import("../app/lib/accesosServidor.js");
const { invalidarCachePlan } = await import("../app/lib/planEnforcement.js");
const { opcionesBoton } = await import("../app/lib/menuGestion.js");
const { MIGRACIONES } = await import("../app/lib/esquemaMigraciones.js");
const { firmarPaseSupabase } = await import("../app/lib/supabaseUsuario.js");
const { accionContable, sacaPlata, PANTALLAS_CONTABLE } = await import("../app/lib/finanzasContable.js");
const { signAccessToken } = await import("../app/lib/jwt.ts");
const apiAccesos = await import("../app/api/accesos/route.js");
const apiOperaciones = await import("../app/api/finanzas/operaciones/route.js");
const apiClientes = await import("../app/api/finanzas/clientes/route.js");
const apiProveedores = await import("../app/api/finanzas/proveedores/route.js");
const apiPagos = await import("../app/api/finanzas/pagos/route.js");
const apiBanco = await import("../app/api/finanzas/banco/route.js");
const apiTesoreria = await import("../app/api/finanzas/tesoreria/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const TITULAR = "22222222-2222-4222-8222-222222222222";
const ANA = "44444444-4444-4444-8444-444444444444";
const SUPER = "55555555-5555-4555-8555-555555555555";
const GENTE = [
  { id: TITULAR, nombre: "Tadeo", legajo: 1, rol: "gerencial", solo_su_division: false },
  { id: ANA, nombre: "Ana", legajo: 3, rol: "administrativo", solo_su_division: false },
  { id: SUPER, nombre: "Sergio", legajo: 4, rol: "administrativo", solo_su_division: true },
];

function base(filas) {
  invalidarCachePlan(E);
  invalidarCacheAccesos(E);
  const guardado = [];
  global.fetch = createFetchMock([
    {
      match: (u) => u.includes("/rest/v1/accesos_personas"),
      respond: (u, o) => {
        if (o.method === "POST") {
          const fila = JSON.parse(o.body);
          guardado.push(fila);
          const i = filas.findIndex((f) => f.empleado_id === fila.empleado_id);
          if (i >= 0) filas[i] = { ...filas[i], ...fila }; else filas.push(fila);
          return { status: 201 };
        }
        return { status: 200, body: filas };
      },
    },
    { match: (u) => u.includes("select=plan_activo,plan_vence"), respond: () => ({ status: 200, body: [{ plan_activo: "pro" }] }) },
    { match: (u) => u.includes("select=addons"), respond: () => ({ status: 200, body: [{ addons: [] }] }) },
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/empleados?empresa_id=") && u.includes("rol=in."), respond: () => ({ status: 200, body: GENTE }) },
    ...authPassHandlers(),
  ]);
  return guardado;
}
const TITULAR_FILA = { empleado_id: TITULAR, es_titular: true, puede_configurar: true, modulos_ocultos: [] };
const token = async (id, rol) => (await signAccessToken({ empleadoId: id, empresaId: E, legajo: 1, rol })).token;
const pedido = async (url, id, rol, method = "POST", body) => new Request(`http://localhost${url}`, {
  method, headers: { Authorization: `Bearer ${await token(id, rol)}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
});

test("reglas — solo Administración puede ser contable; ve Finanzas aunque esté en la lista de ocultos", () => {
  assert.equal(puedeSerContable("administrativo"), true);
  assert.equal(puedeSerContable("gerencial"), false);
  const a = accesoDe({ rol: "administrativo", fila: { puede_configurar: false, modulos_ocultos: ["finanzas", "compras"], finanzas_carga: true } });
  assert.deepEqual(a, { titular: false, puede_configurar: false, ocultos: ["compras"], contable: true });
  assert.equal(accesoDe({ rol: "operativo", fila: { finanzas_carga: true } }).contable, false);
  assert.equal(accesoDe({ rol: "administrativo", fila: { modulos_ocultos: ["finanzas"] } }).ocultos.includes("finanzas"), true, "sin el tilde, Finanzas sigue oculta");
  assert.equal(esContable({ acceso: { contable: true } }, { rol: "administrativo" }), true);
  assert.equal(esContable({ acceso: { contable: true } }, { rol: "gerencial" }), false);
  assert.equal(esContable({}, { rol: "administrativo" }), false);
});

test("menú — Administración contable ve Órdenes de pago, Cajas y bancos y Cuentas corrientes", () => {
  const empresa = { modulos: ["finanzas"], acceso: { contable: true } };
  assert.deepEqual(opcionesBoton("finanzas", empresa, { rol: "administrativo" }).map((o) => o.id), PANTALLAS_CONTABLE);
  assert.deepEqual(opcionesBoton("finanzas", { modulos: ["finanzas"] }, { rol: "administrativo" }).map((o) => o.id), []);
  assert.ok(opcionesBoton("finanzas", empresa, { rol: "gerencial" }).length > 10, "el Dueño ve todo");
});

test("qué puede — carga sí, pagar y corregir no; sacar plata de una caja o un banco tampoco", () => {
  const c = { fin_carga: true };
  assert.equal(accionContable("operaciones", "gasto", c), true);
  assert.equal(accionContable("operaciones", "anular", c), false);
  assert.equal(accionContable("clientes", "cobrar", c), true);
  assert.equal(accionContable("clientes", "ajuste_saldo", c), false);
  assert.equal(accionContable("proveedores", "compra", c), true);
  assert.equal(accionContable("unificados", "unir", c), false);
  assert.deepEqual(["crear", "mandar", "pagar", "marcar_pagada", "anular"].map((a) => accionContable("pagos", a, c)), [true, true, false, false, false]);
  assert.deepEqual(["confirmar", "deshacer"].map((a) => accionContable("banco", a, c)), [true, false]);
  assert.equal(accionContable("operaciones", "anular", { rol: "gerencial" }), true, "el Dueño, todo");
  const cajas = new Set(["01.01.02.001"]);
  assert.equal(sacaPlata({ cuenta_debe: "02.01.02.001.001", cuenta_haber: "01.01.01.003.002" }, cajas), true, "pago por banco");
  assert.equal(sacaPlata({ cuenta_debe: "02.01.02.001.001", cuenta_haber: "01.01.02.001" }, cajas), true, "pago con una caja de Tesorería");
  assert.equal(sacaPlata({ cuenta_debe: "04.02.01", cuenta_haber: "02.01.02.001.001" }, cajas), false, "factura a Proveedores");
  assert.equal(sacaPlata({ cuenta_debe: "01.01.01.003.002", cuenta_haber: "01.01.03.001" }, cajas), false, "cobro: entra plata");
});

test("pase de Supabase — fin \"carga\" solo para Administración en una ruta de carga", async () => {
  process.env.SUPABASE_JWT_SECRET = "secreto_jwt_de_supabase_para_tests_123456";
  const leer = async (s) => (await jwtVerify(await firmarPaseSupabase(s), new TextEncoder().encode(process.env.SUPABASE_JWT_SECRET), { audience: "authenticated" })).payload;
  assert.equal((await leer({ empresa_id: E, empleado_id: ANA, rol: "administrativo", fin_carga: true })).fin, "carga");
  assert.equal((await leer({ empresa_id: E, empleado_id: ANA, rol: "administrativo" })).fin, undefined);
  assert.equal((await leer({ empresa_id: E, empleado_id: TITULAR, rol: "gerencial", fin_carga: true })).fin, undefined);
});

test("/api/accesos — el titular la hace contable; a un Supervisor no", async () => {
  const filas = [{ ...TITULAR_FILA }];
  const guardado = base(filas);
  const t = await token(TITULAR, "gerencial");
  const req = (body) => new Request("http://localhost/api/accesos", { method: "PATCH", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  let res = await apiAccesos.PATCH(req({ empleado_id: ANA, finanzas_carga: true }));
  assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
  assert.equal(guardado.at(-1).finanzas_carga, true);
  assert.ok(guardado.at(-1).modulos_ocultos.includes("finanzas"), "en la base sigue oculta; la abre el tilde");
  const d = await res.json();
  const ana = d.personas.find((p) => p.id === ANA);
  assert.deepEqual([ana.contable, ana.puede_contable, ana.ocultos.includes("finanzas")], [true, true, false]);
  assert.equal(await esContableSesion({ empresa_id: E, empleado_id: ANA, rol: "administrativo" }), true);
  res = await apiAccesos.PATCH(req({ empleado_id: SUPER, finanzas_carga: true }));
  assert.equal(res.status, 400);
  // Sin tocar el tilde, cambiar otra cosa no lo manda (sin la 248 no hay columna)
  await apiAccesos.PATCH(req({ empleado_id: SUPER, puede_configurar: true }));
  assert.equal("finanzas_carga" in guardado.at(-1), false);
});

test("rutas — sin el tilde, Finanzas cerrada; con el tilde, lo que no es carga lo hace el Dueño", async () => {
  base([{ ...TITULAR_FILA }]);
  let res = await apiOperaciones.POST(await pedido("/api/finanzas/operaciones", ANA, "administrativo", "POST", { accion: "gasto" }));
  assert.equal(res.status, 403);
  assert.match((await res.json()).error, /solo para el dueño/);

  base([{ ...TITULAR_FILA }, { empleado_id: ANA, es_titular: false, puede_configurar: false, modulos_ocultos: ["finanzas"], finanzas_carga: true }]);
  for (const [api, url, accion] of [
    [apiOperaciones, "/api/finanzas/operaciones", "anular"],
    [apiOperaciones, "/api/finanzas/operaciones", "corregir"],
    [apiClientes, "/api/finanzas/clientes", "ajuste_saldo"],
    [apiClientes, "/api/finanzas/clientes", "descuento"],
    [apiProveedores, "/api/finanzas/proveedores", "ajuste_saldo"],
    // Parte 2: arma órdenes y sube extractos, pero pagar, anular, corregir y deshacer lo hace el Dueño
    [apiPagos, "/api/finanzas/pagos", "pagar"],
    [apiPagos, "/api/finanzas/pagos", "marcar_pagada"],
    [apiPagos, "/api/finanzas/pagos", "anular"],
    [apiPagos, "/api/finanzas/pagos", "corregir"],
    [apiPagos, "/api/finanzas/pagos", "cfo"],
    [apiBanco, "/api/finanzas/banco", "deshacer"],
    [apiTesoreria, "/api/finanzas/tesoreria", "transferir"],
    [apiTesoreria, "/api/finanzas/tesoreria", "saldos_iniciales"],
  ]) {
    res = await api.POST(await pedido(url, ANA, "administrativo", "POST", { accion }));
    assert.equal(res.status, 403, `${url} ${accion}`);
    const d = await res.json();
    assert.equal(d.solo_dueno, true, `${url} ${accion}`);
    assert.match(d.error, /lo hace el Dueño/);
  }
});

test("operaciones — la factura con pago y el gasto pagado se frenan si sacan plata", () => {
  const src = readFileSync(new URL("../app/api/finanzas/operaciones/route.js", import.meta.url), "utf8");
  assert.match(src, /sacaPlata\(op, cajas\) \|\| \(pago && sacaPlata\(pago, cajas\)\)/);
  assert.match(src, /ops\.some\(\(op\) => sacaPlata\(op, cajas\)\)/);
  for (const f of ["operaciones", "clientes", "proveedores", "unificados", "ot-clientes", "estado-cuenta", "pagos", "banco", "tesoreria"]) {
    assert.match(readFileSync(new URL(`../app/api/finanzas/${f}/route.js`, import.meta.url), "utf8"), /sesionFinanzas\(request\)/, f);
  }
});

test("migración 248 — la columna y las 14 tablas de Finanzas con el pase de carga", () => {
  const sql = readFileSync(new URL("../supabase/migrations/248_administracion_contable.sql", import.meta.url), "utf8");
  assert.match(sql, /add column if not exists finanzas_carga boolean not null default false/);
  assert.match(sql, /->> 'fin'\) = 'carga'/);
  assert.match(sql, /->> 'rol'\) = 'administrativo'/);
  const tablas = sql.match(/'fin_[a-z_]+'/g);
  assert.equal(new Set(tablas).size, 14);
  assert.match(sql, /^do \$mig\$/m);
  assert.ok(MIGRACIONES.some((m) => m.n === 248 && m.tablas.accesos_personas?.includes("finanzas_carga")));
});

test("pantallas — la orden de pago no ofrece pagar a Administración contable; Cajas y bancos sin cambios de cajas", () => {
  const pagos = ["FinanzasPagos.jsx", "FinanzasPagosDetalle.jsx"].map((f) => readFileSync(new URL(`../app/components/${f}`, import.meta.url), "utf8")).join("\n");
  assert.match(pagos, /accionesOrden\(orden\.estado, orden\)\.filter\(\(a\) => !contable \|\| ACCIONES_CONTABLE\.pagos\.includes\(a\)\)/);
  const tes = readFileSync(new URL("../app/components/FinanzasTesoreria.jsx", import.meta.url), "utf8");
  assert.match(tes, /!contable && <button type="button" className="g-btn g-btn-secondary" onClick=\{\(\) => setNuevaCaja\(true\)\}>/);
  const gestion = readFileSync(new URL("../app/components/screens/BotonGestionScreen.jsx", import.meta.url), "utf8");
  for (const id of ["fin-pagos", "fin-tesoreria", "fin-cuentas"]) assert.match(gestion, new RegExp(`"${id}" && <ContableContext\\.Provider value=\\{contable\\}>`), id);
});

// ─── Parte 3: el Dueño aprueba ──────────────────────────────────────────────
const { esperaAlDueno, ordenesParaAprobar, textoParaAprobar } = await import("../app/lib/finanzasContable.js");
const { pendientesFinanzas } = await import("../app/lib/finanzasInicio.js");
const { render, screen, fireEvent, waitFor } = await import("@testing-library/react");
const { ParaAprobar } = await import("../app/components/FinanzasPagos.jsx");

const ARMADA = { id: 9, numero: 41, estado: "borrador", total: 1000, proveedor_nombre: "Maderas Uno", cargada_por_nombre: "Ana", generado: { armada: "contable" } };

test("para aprobar — las que armó Administración contable, aparte en Para decidir hoy", () => {
  assert.equal(esperaAlDueno(ARMADA), true);
  assert.equal(esperaAlDueno({ ...ARMADA, estado: "pagada" }), false);
  assert.equal(esperaAlDueno({ ...ARMADA, generado: null }), false);
  assert.deepEqual(ordenesParaAprobar([{ ...ARMADA, numero: 50, id: 10 }, ARMADA, { id: 3, numero: 2, estado: "borrador" }]).map((o) => o.numero), [41, 50]);
  assert.equal(textoParaAprobar(1), "1 orden de pago que armó Administración: aprobala y se paga");
  const p = pendientesFinanzas({ hoy: "2026-12-20", ordenes: [ARMADA, { id: 3, numero: 2, estado: "borrador", total: 500 }] });
  const aprobar = p.find((x) => x.id === "op_aprobar");
  assert.deepEqual([aprobar.cantidad, aprobar.importe, aprobar.ir], [1, 1000, "fin-pagos"]);
  assert.equal(p.find((x) => x.id === "op_pagar").cantidad, 1, "la armada no se cuenta dos veces");
});

test("pagos — la que crea Administración contable queda marcada para el Dueño", () => {
  const src = readFileSync(new URL("../app/api/finanzas/pagos/route.js", import.meta.url), "utf8");
  assert.match(src, /\.\.\.\(sesion\.fin_carga \? \{ generado: \{ armada: MARCA_ARMADA \} \} : \{\}\)/);
  const inicio = readFileSync(new URL("../app/api/finanzas/inicio/route.js", import.meta.url), "utf8");
  assert.match(inicio, /select=id,numero,estado,total,generado/);
});

test("✅ Aprobar y pagar — un toque registra el pago con la fecha de hoy", async () => {
  const pedidos = [];
  global.fetch = async (url, o = {}) => { pedidos.push({ url: String(url), body: o.body ? JSON.parse(o.body) : null }); return Response.json({ ok: true }); };
  let cambio = 0;
  render(<ParaAprobar ordenes={[ARMADA]} onAbrir={() => {}} onCambio={() => { cambio++; }} />);
  const seccion = screen.getByRole("region", { name: "Para aprobar" });
  assert.match(seccion.textContent, /OP N° 41 · Maderas Uno/);
  assert.match(seccion.textContent, /armó Ana/);
  fireEvent.click(screen.getByRole("button", { name: "✅ Aprobar y pagar" }));
  await waitFor(() => assert.equal(cambio, 1));
  assert.equal(pedidos[0].body.accion, "pagar");
  assert.equal(pedidos[0].body.id, 9);
  assert.match(pedidos[0].body.fecha, /^\d{4}-\d{2}-\d{2}$/);
});

test("✅ Aprobar y pagar — si hay que elegir con qué del banco unirlo, abre la orden", async () => {
  global.fetch = async () => Response.json({ error: "Elegí", elegir: [{ n: 1 }] }, { status: 409 });
  let abierta = null;
  render(<ParaAprobar ordenes={[ARMADA]} onAbrir={(id) => { abierta = id; }} onCambio={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "✅ Aprobar y pagar" }));
  await waitFor(() => assert.equal(abierta, 9));
  cleanup();
  const { container } = render(<ParaAprobar ordenes={[{ ...ARMADA, generado: null }]} onAbrir={() => {}} onCambio={() => {}} />);
  assert.equal(container.textContent, "");
});
