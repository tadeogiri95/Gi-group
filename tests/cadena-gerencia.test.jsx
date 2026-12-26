// tests/cadena-gerencia.test.jsx — N7 (auditoría 17/12): la tarjeta "La
// cadena" del Inicio de gerencia (5 pasos en un renglón, rojo lo trabado).
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { resumenPresupuestos, resumenMateriales, resumenCobrar, resumenEntregas, plataCorta, pasosCadena, dondeSeFrena } from "../app/lib/cadenaGerencia.js";

afterEach(() => cleanup());

const { default: TarjetaCadena } = await import("../app/components/TarjetaCadena.jsx");
const HOY = "2026-12-17";

const PROY = [
  { ot: "1", estado: "activo", fecha_objetivo: "2026-12-20" },
  { ot: "2", estado: "activo", fecha_objetivo: "2026-12-01" },
  { ot: "3", estado: "activo", fecha_objetivo: "2026-12-05" }, // pasada, pero terminada (100 %)
  { ot: "4", estado: "activo", fecha_objetivo: "2027-02-01" },
  { ot: "5", estado: "activo", terminado_planilla: true, fecha_objetivo: "2026-12-01" },
  { ot: "6", estado: "cerrado", fecha_objetivo: "2026-12-18" },
];
const AVANCE = new Map([["3", 100]]);

test("presupuestos — enviados esperando respuesta y los de hace más de 15 días", () => {
  assert.deepEqual(resumenPresupuestos([
    { estado: "enviado", updated_at: "2026-12-15T10:00:00Z" },
    { estado: "enviado", updated_at: "2026-11-20T10:00:00Z" },
    { estado: "aprobado", updated_at: "2026-11-01" },
    { estado: "borrador" },
  ], HOY), { esperando: 2, viejos: 1 });
});

test("materiales — órdenes por llegar, atrasadas y pedidos sin orden", () => {
  assert.deepEqual(resumenMateriales([
    { estado: "enviada", fecha_prometida: "2026-12-10" },
    { estado: "recibida_parcial", fecha_prometida: "2026-12-30" },
    { estado: "enviada" },
    { estado: "borrador", fecha_prometida: "2026-12-01" },
  ], [{ estado: "pendiente" }, { estado: "en_oc" }], HOY), { por_llegar: 3, atrasadas: 1, pedidos: 1 });
});

test("a cobrar — solo lo que deben (saldos a favor no restan) y la deuda quieta hace más de 60 días", () => {
  assert.deepEqual(resumenCobrar([
    { saldo: 1500000, ultimo: "2026-12-01" },
    { saldo: 300000, ultimo: "2026-09-01" },
    { saldo: -50000, ultimo: "2026-12-01" },
    { saldo: 0.5, ultimo: "2026-01-01" },
  ], HOY), { total: 1800000, clientes: 2, viejos: 1 });
});

test("entregas — semana del Plan en los próximos 7 días y las que se pasaron sin terminar", () => {
  assert.deepEqual(resumenEntregas(PROY, HOY, AVANCE), { proximas: 1, atrasadas: 1 });
});

test("plata corta — millones con coma, miles redondeados", () => {
  assert.equal(plataCorta(12345678), "$ 12,3 M");
  assert.equal(plataCorta(850400), "$ 850 mil");
  assert.equal(plataCorta(900), "$ 900");
});

test("pasos — en orden, lo que no se ve no aparece, y dónde se frena", () => {
  const pasos = pasosCadena({
    presupuestos: { esperando: 4, viejos: 0 }, proyectos: PROY, avance: AVANCE, enPlanta: 2,
    materiales: { por_llegar: 3, atrasadas: 1, pedidos: 0 }, cobrar: null, hoy: HOY,
  });
  assert.deepEqual(pasos.map((p) => p.id), ["presupuestos", "ot", "materiales", "entregas"]);
  assert.equal(pasos[1].numero, "4");
  assert.equal(pasos[1].texto, "2 con avance en planta");
  assert.equal(pasos[2].rojo, "1 orden atrasada");
  assert.equal(pasos[3].rojo, "1 OT pasó su semana");
  assert.equal(dondeSeFrena(pasos).id, "materiales");
  assert.equal(pasosCadena({ hoy: HOY }).length, 0);
});

test("tarjeta — oficina: un renglón con los pasos, rojo lo trabado y cada toque lleva a su pantalla", async () => {
  global.fetch = async (url) => {
    if (String(url).includes("/api/gerencia/cadena")) {
      return Response.json({ ok: true, hoy: HOY, presupuestos: { esperando: 5, viejos: 2 }, materiales: { por_llegar: 1, atrasadas: 0, pedidos: 2 }, cobrar: { total: 12300000, clientes: 7, viejos: 0 } });
    }
    return Response.json({ data: [] });
  };
  const idas = [];
  render(<TarjetaCadena usuario={{ rol: "gerencial" }} proyectos={PROY} avance={AVANCE} enPlanta={2} goto={(d) => idas.push(d)} />);
  await screen.findByText("$ 12,3 M");
  assert.ok(screen.getByText("🔗 La cadena"));
  assert.ok(screen.getByText("Se frena en Presupuestos"));
  assert.ok(screen.getByText("⚠ 2 hace más de 15 días"));
  assert.ok(screen.getByText("por llegar · 2 pedidos sin orden"));
  assert.ok(screen.getByText("7 clientes deben"));
  fireEvent.click(screen.getByRole("button", { name: /^A cobrar/ }));
  fireEvent.click(screen.getByRole("button", { name: /^Presupuestos/ }));
  fireEvent.click(screen.getByRole("button", { name: /^Materiales/ }));
  assert.deepEqual(idas, ["finanzas:fin-cuentas", "presupuestos:presupuestar", "inventario:compras"]);
});

test("tarjeta — un operario no la ve (ni consulta)", () => {
  let consultas = 0;
  global.fetch = async () => { consultas += 1; return Response.json({}); };
  const { container } = render(<TarjetaCadena usuario={{ rol: "operativo" }} proyectos={PROY} />);
  assert.equal(container.innerHTML, "");
  assert.equal(consultas, 0);
});

test("ruta — solo la oficina, con el pase del usuario y A cobrar solo el Dueño", () => {
  const r = readFileSync(new URL("../app/api/gerencia/cadena/route.js", import.meta.url), "utf8");
  assert.match(r, /\["gerencial", "administrativo"\]\.includes\(sesion\.rol\)/);
  assert.match(r, /esDuenoFinanzas\(sesion\)/);
  assert.doesNotMatch(r, /sbPost|sbPatch|sbDelete/);
  for (const m of r.matchAll(/leer\(sesion, `([a-z_]+)\?/g)) assert.ok(r.includes(`${m[1]}?empresa_id=eq.`), `${m[1]} filtra por empresa`);
  const d = readFileSync(new URL("../app/dashboard_gerencia.jsx", import.meta.url), "utf8");
  assert.match(d, /<TarjetaCadena usuario=\{usuario\} proyectos=\{proyectosAbiertos\}/);
  assert.ok(d.indexOf("<TarjetaCadena") < d.indexOf("<ParaDecidirHoy"), "la cadena va arriba de Para decidir hoy");
});

test("ruta — con la separación por empresa prendida, Presupuestos se lee con la llave del servidor (22/12)", async () => {
  const previo = { ...process.env };
  Object.assign(process.env, {
    JWT_SECRET: process.env.JWT_SECRET || "test_secret_de_al_menos_32_caracteres_ok",
    NEXT_PUBLIC_SUPABASE_URL: "https://test.supabase.co", SUPABASE_SERVICE_KEY: "test-service-key",
    SUPABASE_JWT_SECRET: "secreto_jwt_de_supabase_para_tests_123456", NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key", RLS_RUTAS: "on",
  });
  try {
    const { signAccessToken } = await import("../app/lib/jwt.ts");
    const { GET } = await import("../app/api/gerencia/cadena/route.js");
    const E = "11111111-1111-1111-1111-111111111111";
    const urls = [];
    global.fetch = createFetchMock([
      // Como la base real: con el pase del usuario, esta tabla responde "permiso denegado"
      { match: (u) => u.includes("/rest/v1/presupuestos?"), respond: (u, o) => {
        urls.push(u);
        return o.headers.Authorization === "Bearer test-service-key"
          ? { status: 200, body: [{ id: 1, estado: "enviado", fecha: "2020-01-01", updated_at: "2020-01-01T10:00:00Z" }] }
          : { status: 403, body: { message: "permission denied for table presupuestos" } };
      } },
      { match: (u) => /\/rest\/v1\/empresa\?id=eq\./.test(u) && !/email_verificado/.test(u), respond: () => ({ status: 200, body: [{ id: E, plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
      { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
      ...authPassHandlers(),
    ]);
    const { token } = await signAccessToken({ empleadoId: "22222222-2222-2222-2222-222222222222", empresaId: E, legajo: 7, rol: "gerencial" });
    const r = await GET(new Request("http://localhost/api/gerencia/cadena", { headers: { Authorization: `Bearer ${token}` } }));
    assert.equal(r.status, 200);
    assert.deepEqual((await r.json()).presupuestos, { esperando: 1, viejos: 1 });
    assert.ok(urls.length && urls.every((u) => u.includes(`empresa_id=eq.${E}`)));
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in previo)) delete process.env[k];
    Object.assign(process.env, previo);
  }
});

test("a cobrar (26/12) — usa el saldo por OT, igual que Cuentas corrientes", async () => {
  const { saldosClientesSegunOt } = await import("../app/lib/finanzasOtClientes.js");
  // El libro dice "a favor" (cobros sin venta anotada); por sus OT, debe 500.000
  const libro = [{ clave: "c1", cliente_id: 1, nombre: "Paola", vendido: 0, cobrado: 1000000, saldo: -1000000, ultimo: "2026-12-01" }];
  const otClientes = [{ clave: "c1", cliente_id: 1, nombre: "Paola", ots: [{ fecha: "2026-11-01", valor: 1500000 }], cobros: [{ fecha: "2026-12-01", importe: 1000000 }] }];
  assert.deepEqual(resumenCobrar(libro, HOY), { total: 0, clientes: 0, viejos: 0 }, "con el libro no aparecía");
  assert.deepEqual(resumenCobrar(saldosClientesSegunOt(libro, otClientes), HOY), { total: 500000, clientes: 1, viejos: 0 });
  // Sin la cuenta por OT queda el libro
  assert.deepEqual(resumenCobrar(saldosClientesSegunOt(libro, null), HOY), { total: 0, clientes: 0, viejos: 0 });
  const r = readFileSync(new URL("../app/api/gerencia/cadena/route.js", import.meta.url), "utf8");
  assert.match(r, /resumenCobrar\(saldosClientesSegunOt\(saldosClientes\(/);
  assert.match(r, /leerCuentasOtClientes\(sesion, e\)/);
});
