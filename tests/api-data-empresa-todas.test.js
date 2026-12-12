// tests/api-data-empresa-todas.test.js — S1 (auditoría 12/12): toda tabla que
// se puede leer por /api/data lleva el filtro por la empresa del pase, además
// de la RLS de la base. Antes, 22 tablas (Compras, Flota, Maquinaria y
// Logística) dependían solo de la RLS.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});

const { signAccessToken } = await import("../app/lib/jwt.ts");
const { POST } = await import("../app/api/data/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const OTRA = "99999999-9999-9999-9999-999999999999";
const SRC = readFileSync(new URL("../app/api/data/route.js", import.meta.url), "utf8");

/** Las tablas de una lista del gateway, con las listas que trae adentro (...TABLAS_X). */
function lista(nombre) {
  const m = SRC.match(new RegExp(`const ${nombre} = \\[([\\s\\S]*?)\\];`));
  assert.ok(m, `no encontré ${nombre}`);
  const cuerpo = m[1].replace(/\/\/.*$/gm, "");
  const propias = [...cuerpo.matchAll(/"([a-z_]+)"/g)].map((x) => x[1]);
  const dentro = [...cuerpo.matchAll(/\.\.\.(TABLAS_[A-Z_]+)/g)].flatMap((x) => lista(x[1]));
  return [...propias, ...dentro];
}

const LAS_22 = [
  "proveedores", "pedidos_compra", "pedidos_compra_cambios", "ordenes_compra", "ordenes_compra_items",
  "recepciones_compra", "recepciones_compra_items", "ordenes_compra_cotizaciones", "ordenes_compra_facturas",
  "vehiculos", "vehiculo_papeles", "vehiculo_checklists", "flota_config", "vehiculo_arreglos", "vehiculo_mantenimientos",
  "maquinas", "maquina_tareas", "maquina_registros", "maquina_fallas",
  "logistica_lugares", "logistica_viajes", "logistica_paradas",
];

test("toda tabla permitida (menos empresa, que filtra por id) lleva el filtro por empresa", () => {
  const permitidas = lista("TABLAS_PERMITIDAS");
  const conEmpresa = new Set(lista("TABLAS_CON_EMPRESA"));
  const sinFiltro = permitidas.filter((t) => t !== "empresa" && !conEmpresa.has(t));
  assert.deepEqual(sinFiltro, [], "una tabla nueva en /api/data tiene que sumarse también a TABLAS_CON_EMPRESA");
  for (const t of LAS_22) assert.ok(conEmpresa.has(t), t);
});

test("las 22 tablas — un pedido con la empresa de otro trae igual la del pase", async () => {
  const { token } = await signAccessToken({ empleadoId: "22222222-2222-2222-2222-222222222222", empresaId: E, legajo: 7, rol: "gerencial" });
  for (const tabla of ["ordenes_compra", "vehiculos", "maquinas", "logistica_viajes"]) {
    let urlFinal = null;
    global.fetch = createFetchMock([
      ...authPassHandlers(),
      { match: (u) => u.includes(`/rest/v1/${tabla}?`), respond: (u) => { urlFinal = u; return { status: 200, body: [] }; } },
    ]);
    const res = await POST(new Request("http://localhost/api/data", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ method: "GET", path: `${tabla}?empresa_id=eq.${OTRA}&select=id` }),
    }));
    assert.equal(res.status, 200, tabla);
    assert.ok(urlFinal?.includes(`empresa_id=eq.${E}`), `${tabla}: va con la empresa del pase`);
    assert.ok(!urlFinal.includes(OTRA), `${tabla}: nunca con la de otro`);
  }
});
