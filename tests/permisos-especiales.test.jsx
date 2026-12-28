// Cambio 13 (28/12): permisos especiales por persona y "Ver Gypi como…"
// (migración 266; reglas en app/lib/permisosEspeciales.js).
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { limpiarPermisos, permisosPosibles, perfilEfectivo, verComo, textoRol } = await import("../app/lib/permisosEspeciales.js");
const { perfilBase } = await import("../app/lib/perfilNivel.js");
const { invalidarCacheAccesos } = await import("../app/lib/accesosServidor.js");
const { MIGRACIONES } = await import("../app/lib/esquemaMigraciones.js");
const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/accesos/permisos/route.js");
const { default: PermisosEspeciales } = await import("../app/components/PermisosEspeciales.jsx");

const E = "55555555-5555-4555-8555-555555555555";
const TITULAR = "22222222-2222-4222-8222-222222222222";
const SUPER = "33333333-3333-4333-8333-333333333333";
const OPERARIO = "44444444-4444-4444-8444-444444444444";
const P_SUPER = "66666666-6666-4666-8666-666666666666";
const N_SUPER = "77777777-7777-4777-8777-777777777777";

test("reglas — solo lo que el nivel marca como Permiso; los tildes valen ahí", () => {
  const sup = perfilBase(4);
  assert.deepEqual(permisosPosibles(sup).map((p) => p.id), ["cargar", "costos", "mi_caja"]);
  assert.deepEqual(limpiarPermisos(["costos", "raro", "costos", 3]), ["costos"]);
  const ef = perfilEfectivo(sup, ["costos"]);
  assert.equal(ef.find((x) => x.id === "costos").valor, "si");
  assert.equal(ef.find((x) => x.id === "costos").texto_valor, "Sí (permiso especial)");
  assert.equal(ef.find((x) => x.id === "cargar").valor, "no");
  assert.equal(ef.find((x) => x.id === "aprobar").valor, "area");
  assert.equal(textoRol({ rol: "administrativo", solo_su_division: true }), "Supervisor de su división");
  assert.equal(MIGRACIONES.find((m) => m.n === 266).tablas.accesos_personas[0], "permisos");
});

test("Ver Gypi como — la oficina ve sus botones sin lo oculto; el personal, su app", () => {
  const empresa = { modulos: ["proyectos", "stock", "compras", "finanzas"], modulos_apagados: [] };
  const sup = verComo({ empresa, persona: { rol: "administrativo", solo_su_division: true, acceso: { titular: false, puede_configurar: false, ocultos: ["finanzas", "stock"], contable: false } } });
  assert.equal(sup.personal, false);
  assert.equal(sup.rol, "Supervisor de su división");
  const ids = sup.botones.map((b) => b.id);
  assert.ok(ids.includes("proyectos"));
  assert.ok(!ids.includes("finanzas"), "Finanzas oculto");
  assert.ok(sup.botones.find((b) => b.id === "proyectos").pestanas.includes("Panel de control"), "el Supervisor ve el Panel");
  assert.ok(sup.mas.some((m) => /solo mira/.test(m)), "sin configurar, la configuración en solo lectura");
  const dueno = verComo({ empresa, persona: { rol: "gerencial", acceso: { titular: true, puede_configurar: true, ocultos: [], contable: false } } });
  assert.ok(dueno.botones.some((b) => b.id === "finanzas"));
  const op = verComo({ empresa, persona: { rol: "operativo", es_instalador: true } });
  assert.equal(op.personal, true);
  assert.ok(op.extras.some((x) => /instalaciones/.test(x)));
});

/** Base simulada: personal, puestos y niveles, accesos con permisos. */
function base({ sin266 = false } = {}) {
  invalidarCacheAccesos(E);
  const filas = [{ empleado_id: TITULAR, es_titular: true, puede_configurar: true, modulos_ocultos: [], permisos: [] }];
  const guardado = [];
  global.fetch = createFetchMock([
    {
      match: (u) => u.includes("/rest/v1/accesos_personas"),
      respond: (u, o) => {
        if (o.method === "POST") {
          if (sin266) return { status: 400, body: { code: "PGRST204", message: "Could not find the 'permisos' column" } };
          const fila = JSON.parse(o.body);
          guardado.push(fila);
          const i = filas.findIndex((f) => f.empleado_id === fila.empleado_id);
          if (i >= 0) filas[i] = { ...filas[i], ...fila }; else filas.push(fila);
          return { status: 201 };
        }
        if (sin266 && u.includes("permisos")) return { status: 400, body: { code: "42703", message: "column accesos_personas.permisos does not exist" } };
        return { status: 200, body: filas };
      },
    },
    { match: (u) => u.includes("/rest/v1/empleados?empresa_id=") && u.includes("activo=eq.true") && !u.includes("rol=in."), respond: () => ({ status: 200, body: [
      { id: TITULAR, nombre: "Tadeo", legajo: 1, rol: "gerencial", solo_su_division: false, puesto_id: null },
      { id: SUPER, nombre: "Sara", legajo: 2, rol: "administrativo", solo_su_division: true, puesto_id: P_SUPER },
      { id: OPERARIO, nombre: "Oscar", legajo: 3, rol: "operativo", solo_su_division: false, puesto_id: null, es_instalador: true },
    ] }) },
    { match: (u) => u.includes("/rest/v1/puestos_trabajo"), respond: () => ({ status: 200, body: [{ id: P_SUPER, nivel_id: N_SUPER }] }) },
    { match: (u) => u.includes("/rest/v1/niveles_puesto"), respond: () => ({ status: 200, body: [{ id: N_SUPER, nombre: "Supervisor", orden: 4, perfil: {} }] }) },
    ...authPassHandlers(),
  ]);
  return guardado;
}
const token = async (id, rol = "gerencial") => (await signAccessToken({ empleadoId: id, empresaId: E, legajo: 1, rol })).token;
const req = (t, method = "GET", body) => new Request("http://localhost/api/accesos/permisos", { method, headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });

test("/api/accesos/permisos — el titular ve a todos con su nivel; guarda solo lo que el nivel deja", async () => {
  const guardado = base();
  const t = await token(TITULAR);
  let r = await api.GET(req(t));
  assert.equal(r.status, 200);
  let d = await r.json();
  assert.equal(d.personas.length, 3);
  const sara = d.personas.find((p) => p.id === SUPER);
  assert.equal(sara.nivel.orden, 4);
  assert.equal(sara.nivel.perfil.costos, "permiso");
  assert.deepEqual(sara.acceso.ocultos, ["finanzas"]);
  r = await api.PATCH(req(t, "PATCH", { empleado_id: SUPER, permisos: ["costos", "finanzas_ver"] }));
  assert.equal(r.status, 200);
  assert.deepEqual(guardado[0].permisos, ["costos"], "finanzas_ver es No para un Supervisor: no se guarda");
  assert.deepEqual(guardado[0].modulos_ocultos, ["finanzas"], "sin fila, se guarda con lo que ya valía");
  d = await r.json();
  assert.deepEqual(d.personas.find((p) => p.id === SUPER).permisos, ["costos"]);
  // Sin puesto no hay permisos que dar; a sí mismo tampoco
  assert.equal((await api.PATCH(req(t, "PATCH", { empleado_id: OPERARIO, permisos: ["mi_caja"] }))).status, 400);
  assert.equal((await api.PATCH(req(t, "PATCH", { empleado_id: TITULAR, permisos: [] }))).status, 400);
});

test("/api/accesos/permisos — solo el titular; sin la 266 avisa", async () => {
  base();
  assert.equal((await api.GET(req(await token(SUPER, "administrativo")))).status, 403);
  base({ sin266: true });
  const t = await token(TITULAR);
  const d = await (await api.GET(req(t))).json();
  assert.equal(d.sin_266, true);
  const r = await api.PATCH(req(t, "PATCH", { empleado_id: SUPER, permisos: ["costos"] }));
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /266/);
});

test("pantalla — elegir a alguien, tildar un permiso y ver lo que ve", async () => {
  const persona = { id: SUPER, nombre: "Sara", apodo: null, legajo: 2, rol: "administrativo", solo_su_division: true, nivel: { nombre: "Supervisor", orden: 4, perfil: perfilBase(4) }, acceso: { titular: false, puede_configurar: false, ocultos: ["finanzas"], contable: false }, permisos: [] };
  const pedidos = [];
  global.fetch = async (url, o = {}) => {
    pedidos.push({ url: String(url), metodo: o.method || "GET", body: o.body ? JSON.parse(o.body) : null });
    const p = o.method === "PATCH" ? { ...persona, permisos: ["costos"] } : persona;
    return new Response(JSON.stringify({ ok: true, personas: [p], sin_266: false }), { status: 200 });
  };
  render(<PermisosEspeciales empresa={{ modulos: ["proyectos"], modulos_apagados: [] }} />);
  const select = await screen.findByRole("combobox");
  fireEvent.change(select, { target: { value: SUPER } });
  assert.ok(screen.getByText(/Así ve Gypi Sara hoy/));
  assert.ok(screen.getByText(/Supervisor de su división/));
  fireEvent.click(screen.getByRole("switch", { name: "Sara: Ver costos y precios de venta" }));
  await waitFor(() => assert.ok(pedidos.some((p) => p.metodo === "PATCH")));
  assert.deepEqual(pedidos.find((p) => p.metodo === "PATCH").body, { empleado_id: SUPER, permisos: ["costos"] });
  await waitFor(() => assert.ok(screen.getByText("✓ Con permiso")));
});
