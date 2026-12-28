// Cambio 12 (28/12): perfil base según el nivel del puesto (migración 265).
import "./helpers/domSetup.js";
import { test, afterEach, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { PERMISOS_PERFIL, cambiosDeBase, limpiarPerfil, perfilBase, perfilDe, rolCoincide, rolDelPerfil, tipoDeNivel } from "../app/lib/perfilNivel.js";

if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/puestos/route.js");
const { default: PerfilesNivel } = await import("../app/components/PerfilesNivel.jsx");
const { default: ModalEmpleado } = await import("../app/components/personal/ModalEmpleado.jsx");
const { setToken } = await import("../app/lib/supabase.js");
before(() => setToken("fake-token-de-test"));
afterEach(() => cleanup());

const E = "11111111-1111-1111-1111-111111111111";
const N1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const N4 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4";
const N6 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6";
const NIVELES = [
  { id: N1, nombre: "Ayudante", orden: 1, activo: true },
  { id: N4, nombre: "Supervisor", orden: 4, activo: true, perfil: { costos: "si", raro: "si", sueldos: "cualquiera" } },
  { id: N6, nombre: "Dirección", orden: 6, activo: true },
];

test("perfil — la matriz base por orden del nivel, lo guardado encima y el rol que corresponde", () => {
  assert.deepEqual([1, 3, 4, 5, 6, 9].map(tipoDeNivel), ["operario", "operario", "supervisor", "gerente", "direccion", "direccion"]);
  assert.equal(perfilBase(1).ver_ot, "area");
  assert.equal(perfilBase(1).finanzas_ver, "no");
  assert.equal(perfilBase(4).aprobar, "area");
  assert.equal(perfilBase(5).finanzas_ver, "permiso");
  assert.ok(PERMISOS_PERFIL.every(({ id }) => perfilBase(6)[id] === "si"));
  // solo permisos conocidos y valores válidos
  assert.deepEqual(limpiarPerfil(NIVELES[1].perfil), { costos: "si" });
  assert.deepEqual(limpiarPerfil(["si"]), {});
  assert.equal(perfilDe(NIVELES[1]).costos, "si");
  assert.deepEqual(cambiosDeBase(NIVELES[1]), ["costos"]);
  assert.deepEqual(cambiosDeBase(NIVELES[0]), []);

  assert.deepEqual(rolDelPerfil(perfilBase(1)), { rol: "operativo", supervisor: false, texto: "Operario" });
  assert.equal(rolDelPerfil(perfilBase(4)).texto, "Supervisor de su división");
  assert.equal(rolDelPerfil(perfilBase(5)).rol, "administrativo");
  assert.equal(rolDelPerfil(perfilBase(6)).rol, "gerencial");
  assert.equal(rolDelPerfil({ ...perfilBase(1), cargar: "si" }).texto, "Administración");

  assert.equal(rolCoincide({ rol: "administrativo", solo_su_division: true }, rolDelPerfil(perfilBase(4))), true);
  assert.equal(rolCoincide({ rol: "administrativo", solo_su_division: false }, rolDelPerfil(perfilBase(4))), false);
  assert.equal(rolCoincide({ rol: "operativo" }, rolDelPerfil(perfilBase(6))), false);
});

async function req(rol, body) {
  const { token } = await signAccessToken({ empleadoId: "22222222-2222-2222-2222-222222222222", empresaId: E, legajo: 1, rol });
  return new Request("http://localhost/api/puestos", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

function mockApi({ falta = false } = {}) {
  const escritos = [];
  const tabla = { areas_trabajo: [], niveles_puesto: NIVELES, puestos_trabajo: [] };
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    ...Object.keys(tabla).map((t) => ({
      match: (u) => u.includes(`/rest/v1/${t}`),
      respond: (u, o) => {
        if ((o.method || "GET") === "GET") return { status: 200, body: tabla[t] };
        if (falta) return { status: 400, body: { code: "PGRST204", message: "Could not find the 'perfil' column of 'niveles_puesto' in the schema cache" } };
        escritos.push({ t, u, body: JSON.parse(o.body) });
        return { status: 200, body: [{}] };
      },
    })),
  ]);
  return escritos;
}

test("/api/puestos perfil — guarda limpio en el nivel de la empresa; sin la 265 avisa; operario no; otro nivel no", async () => {
  let escritos = mockApi();
  let res = await api.POST(await req("gerencial", { accion: "perfil", id: N1, perfil: { pedir_compras: "si", hackear: "si", cargar: "todo" } }));
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.equal(d.niveles.length, 3, "devuelve el catálogo para refrescar la pantalla");
  assert.equal(escritos.length, 1);
  assert.match(escritos[0].u, new RegExp(`niveles_puesto\\?id=eq\\.${N1}&empresa_id=eq\\.${E}`));
  assert.deepEqual(escritos[0].body, { perfil: { pedir_compras: "si" } });

  res = await api.POST(await req("gerencial", { accion: "perfil", id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", perfil: {} }));
  assert.equal(res.status, 404);
  res = await api.POST(await req("operativo", { accion: "perfil", id: N1, perfil: {} }));
  assert.equal(res.status, 403);

  mockApi({ falta: true });
  res = await api.POST(await req("gerencial", { accion: "perfil", id: N1, perfil: { costos: "si" } }));
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /migración 265/);
});

test("pantalla Perfiles — matriz por nivel, cambia un valor y guarda ese nivel; está en Puestos y en el chequeo de la base", async () => {
  const guardados = [];
  render(<PerfilesNivel niveles={NIVELES} onGuardar={async (n, p) => { guardados.push([n.id, p]); return true; }} />);
  assert.ok(screen.getByRole("table", { name: "Perfil por nivel" }));
  assert.ok(screen.getByText("Supervisor de su división"));
  assert.ok(screen.getByText("1 cambiado"), "el supervisor tiene costos cambiado");
  const sel = screen.getByLabelText("Finanzas: ver · Nivel 1 · Ayudante");
  assert.equal(sel.value, "no");
  fireEvent.change(sel, { target: { value: "si" } });
  assert.equal(screen.getAllByText("Dueño").length, 2, "con Finanzas Sí el Ayudante pasa a Dueño, como Dirección");
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => assert.equal(guardados.length, 1));
  assert.equal(guardados[0][0], N1);
  assert.equal(guardados[0][1].finanzas_ver, "si");
  await waitFor(() => assert.equal(screen.queryByRole("button", { name: "Guardar" }), null));

  const fuente = readFileSync(new URL("../app/components/PuestosScreen.jsx", import.meta.url), "utf8");
  assert.match(fuente, /id: "perfiles", label: "Perfiles"/);
  assert.match(fuente, /accion: "perfil"/);
  const esquema = readFileSync(new URL("../app/lib/esquemaMigraciones.js", import.meta.url), "utf8");
  assert.match(esquema, /265_perfil_nivel\.sql/);
  const sql = readFileSync(new URL("../supabase/migrations/265_perfil_nivel.sql", import.meta.url), "utf8");
  assert.match(sql, /do \$mig\$/);
  assert.match(sql, /add column if not exists perfil jsonb/);
});

test("ficha — dice qué rol corresponde según el nivel del puesto y lo aplica con un toque", () => {
  const P = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const catalogo = { areas: [{ id: "a1", nombre: "Producción", activa: true }], niveles: NIVELES, puestos: [{ id: P, nombre: "Jefe de planta", area_id: "a1", nivel_id: N4, activo: true }] };
  render(<ModalEmpleado mode="editar" initialData={{ id: "e1", nombre: "Ana", rol: "operativo", puesto_id: P, area: "Producción", solo_su_division: false }} divisiones={[]} onClose={() => {}} onSave={() => {}}
    catalogo={catalogo} conPuestoId puedeMarcarSupervisor rolesPermitidos={["operativo", "administrativo", "gerencial"]} />);
  assert.match(screen.getByText(/corresponde a/).textContent, /Supervisor de su división/);
  fireEvent.click(screen.getByRole("button", { name: "Usar ese rol" }));
  assert.equal(screen.queryByRole("button", { name: "Usar ese rol" }), null);
  assert.equal(screen.getByRole("checkbox", { name: /Es supervisor de su división/ }).checked, true);
});
