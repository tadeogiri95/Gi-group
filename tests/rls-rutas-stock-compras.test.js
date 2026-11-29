// tests/rls-rutas-stock-compras.test.js — S5 de la auditoría del 28/11
// (primera tanda, migración 216): el ingreso por foto del remito y las
// facturas sueltas dejan la llave maestra. Con RLS_RUTAS=on cada consulta de
// esas rutas va con el pase del usuario (rol authenticated + claims eid y rol)
// y la base misma separa por empresa.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { jwtVerify } from "jose";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

const SUPABASE_JWT_SECRET = "secreto_jwt_de_supabase_para_tests_123456";

if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";

const { signAccessToken } = await import("../app/lib/jwt.ts");
const remitos = await import("../app/api/stock/remitos/route.js");
const facturas = await import("../app/api/facturas-sueltas/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
// Las tablas que tocan estas rutas (los chequeos de sesión, plan y módulos
// siguen con service_role a propósito: ver tests/rls-chequeos-internos.test.js)
const TABLAS_RUTA = /\/rest\/v1\/(remitos_stock|facturas_sueltas|facturas_sueltas_renglones|asociaciones_articulos|precios_articulos|movimientos_stock|recepciones_compra|articulos_stock|proveedores|ordenes_compra|ordenes_compra_items|empleados)\?/;

beforeEach(() => {
  process.env.SUPABASE_JWT_SECRET = SUPABASE_JWT_SECRET;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
  process.env.RLS_RUTAS = "on";
});
afterEach(() => { delete process.env.RLS_RUTAS; });

async function claimsDe(headers) {
  const pase = String(headers.Authorization).replace(/^Bearer /, "");
  const { payload } = await jwtVerify(pase, new TextEncoder().encode(SUPABASE_JWT_SECRET), { audience: "authenticated" });
  return payload;
}

const REMITO = {
  id: 5, origen: "remito", proveedor: "FAPLAC", numero: "0001-1", fecha: "2026-11-10", foto_url: null, notas: null, estado: "para_revisar",
  renglones: [{ descripcion: "Melamina", codigo: null, cantidad: 10, sku: "1.10" }], cargado_por: EMP, cargado_por_nombre: "Ana",
};
const RENGLON = { id: 7, factura_id: 3, descripcion: "Bisagra", codigo: "B1", cantidad: 10, precio: 100, facturas_sueltas: { id: 3, proveedor: "Herrajes", numero: "A-1", fecha: "2026-11-20", moneda: "ARS", anulada_at: null } };

/** Contesta lo mínimo y anota cada pedido a la base con sus headers. */
function mock(capturas) {
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u) => TABLAS_RUTA.test(u),
      respond: (u, o) => {
        const metodo = o?.method || "GET";
        capturas.push({ url: decodeURIComponent(u), metodo, headers: o.headers });
        if (u.includes("/proveedores?")) return { status: 200, body: [{ id: 3, nombre: "FAPLAC", activo: true }] };
        if (u.includes("/articulos_stock?")) return { status: 200, body: [{ sku: "1.10", nombre: "MELAMINA", unidad: "UN", division: "PLACAS" }] };
        if (u.includes("/empleados?")) return { status: 200, body: [{ nombre: "Ana" }] };
        if (u.includes("/remitos_stock?") || u.includes("/rest/v1/remitos_stock")) return { status: metodo === "POST" ? 201 : 200, body: [{ ...REMITO, estado: metodo === "GET" ? "para_revisar" : "confirmado" }] };
        if (u.includes("/facturas_sueltas_renglones?")) return { status: 200, body: metodo === "GET" && u.includes("id=eq.7") ? [RENGLON] : [{ ...RENGLON, sku: "1.10" }] };
        if (u.includes("/facturas_sueltas?")) return { status: 200, body: [{ id: 3, tipo: "factura", proveedor: "Herrajes", numero: "A-1", anulada_at: null }] };
        if (metodo === "POST") return { status: 201, body: [] };
        return { status: 200, body: [] };
      },
    },
    // sbPost/sbPatch van a /rest/v1/<tabla> sin "?": se anotan igual
    {
      match: (u) => /\/rest\/v1\/[a-z_]+$/.test(u),
      respond: (u, o) => {
        capturas.push({ url: u, metodo: o?.method || "GET", headers: o.headers });
        if (u.endsWith("/remitos_stock")) return { status: 201, body: [{ ...REMITO, estado: "confirmado" }] };
        return { status: 201, body: [] };
      },
    },
  ]);
}

async function pedir(ruta, url, rol, body) {
  const { token } = await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol });
  return ruta.POST(new Request(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }));
}

async function todasConPase(capturas, rol) {
  assert.ok(capturas.length > 0);
  for (const c of capturas) {
    assert.notEqual(c.headers.Authorization, "Bearer test-service-key", `${c.metodo} ${c.url} fue con la llave maestra`);
    const claims = await claimsDe(c.headers);
    assert.equal(claims.eid, E, `${c.metodo} ${c.url}`);
    assert.equal(claims.rol, rol);
  }
}

test("remito por foto con RLS_RUTAS=on — guardar y confirmar van todo con el pase del usuario", async () => {
  const capturas = [];
  mock(capturas);
  const res = await pedir(remitos, "http://localhost/api/stock/remitos", "gerencial", {
    accion: "guardar", proveedor: "FAPLAC", numero: "0001-1", fecha: "2026-11-10", confirmar: true,
    renglones: [{ descripcion: "Melamina", codigo: null, cantidad: 10, sku: "1.10", como: "mano" }],
  });
  assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
  const tablas = new Set(capturas.map((c) => c.url.match(/\/rest\/v1\/([a-z_]+)/)[1]));
  for (const t of ["articulos_stock", "proveedores", "movimientos_stock", "remitos_stock", "asociaciones_articulos", "empleados"]) assert.ok(tablas.has(t), t);
  await todasConPase(capturas, "gerencial");
});

test("remito por foto con RLS_RUTAS=on — un operario descarta el suyo con su pase", async () => {
  const capturas = [];
  mock(capturas);
  const res = await pedir(remitos, "http://localhost/api/stock/remitos", "operativo", { accion: "descartar", id: 5 });
  assert.equal(res.status, 200);
  assert.ok(capturas.some((c) => c.metodo === "PATCH" && c.url.includes("remitos_stock")));
  await todasConPase(capturas, "operativo");
});

test("facturas sueltas con RLS_RUTAS=on — asociar un renglón y mandar al stock con el pase del usuario", async () => {
  const capturas = [];
  mock(capturas);
  const asociar = await pedir(facturas, "http://localhost/api/facturas-sueltas", "administrativo", { accion: "asociar", renglon_id: 7, sku: "1.10" });
  assert.equal(asociar.status, 200, JSON.stringify(await asociar.clone().json()));
  assert.ok(capturas.some((c) => c.url.includes("asociaciones_articulos") && c.metodo === "POST"), "recuerda el artículo para ese proveedor");
  assert.ok(capturas.some((c) => c.url.includes("precios_articulos") && c.metodo === "POST"), "el precio entra a la lista");
  const stock = await pedir(facturas, "http://localhost/api/facturas-sueltas", "administrativo", { accion: "stock", id: 3, forzar: true });
  assert.equal(stock.status, 200, JSON.stringify(await stock.clone().json()));
  assert.ok(capturas.some((c) => c.url.includes("movimientos_stock") && c.metodo === "POST"));
  await todasConPase(capturas, "administrativo");
});

test("facturas sueltas con RLS_RUTAS apagado — siguen con service_role como antes", async () => {
  delete process.env.RLS_RUTAS;
  const capturas = [];
  mock(capturas);
  const res = await pedir(facturas, "http://localhost/api/facturas-sueltas", "gerencial", { accion: "asociar", renglon_id: 7, sku: "1.10" });
  assert.equal(res.status, 200);
  for (const c of capturas) assert.equal(c.headers.Authorization, "Bearer test-service-key");
});

// ─── El código: ninguna consulta de estas rutas se olvida el pase ──────────

/** Cada llamada a sbGet/sbGetAll/sbPost/sbPatch/sbDelete/sbHeaders con sus argumentos. */
function llamadas(src) {
  const out = [];
  const re = /\bsb(Get|GetAll|Post|Patch|Delete|Headers)\(/g;
  let m;
  while ((m = re.exec(src))) {
    if (/function\s+$/.test(src.slice(Math.max(0, m.index - 10), m.index))) continue;
    let nivel = 1;
    let i = re.lastIndex;
    for (; i < src.length && nivel > 0; i++) {
      if (src[i] === "(") nivel++;
      else if (src[i] === ")") nivel--;
    }
    out.push(src.slice(m.index, i));
  }
  return out;
}

test("Remitos por foto y facturas sueltas: toda consulta a la base lleva { sesion }", () => {
  for (const f of ["app/api/stock/remitos/route.js", "app/api/facturas-sueltas/route.js"]) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    const todas = llamadas(src);
    assert.ok(todas.length > 15, `${f}: encontró las llamadas`);
    const sin = todas.filter((c) => !/\bsesion\b(?!\.)/.test(c));
    assert.deepEqual(sin, [], `${f}: consultas con la llave maestra`);
  }
});

test("Migración 216 — permisos justos para remitos, facturas sueltas y lo que se recuerda de cada proveedor", () => {
  const sql = readFileSync(new URL("../supabase/migrations/216_rls_stock_compras.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
  assert.equal((sql.match(/do \$mig\$/g) || []).length, 1, "un solo bloque para el editor de Supabase");
  // remitos: la empresa entera; facturas: solo gestión
  assert.match(sql, /create policy tenant_isolation_auth_remitos_stock on public\.remitos_stock for all to authenticated/);
  for (const t of ["facturas_sueltas", "facturas_sueltas_renglones"]) {
    const pol = sql.match(new RegExp(`create policy ${t}_gestion on public\\.${t} for all to authenticated[\\s\\S]*?;`))?.[0] || "";
    assert.match(pol, /'gerencial', 'administrativo'/, t);
    assert.match(pol, /with check/, t);
  }
  // asociaciones: leen todos los de la empresa, guarda la oficina
  assert.match(sql, /asociaciones_articulos_leer on public\.asociaciones_articulos for select to authenticated\s+using \(empresa_id = /);
  assert.match(sql, /asociaciones_articulos_guardar on public\.asociaciones_articulos for insert[\s\S]*?'gerencial', 'administrativo'/);
  assert.match(sql, /asociaciones_articulos_cambiar on public\.asociaciones_articulos for update[\s\S]*?'gerencial', 'administrativo'/);
  // Nada se borra: un remito se descarta y una factura se anula
  assert.doesNotMatch(sql, /grant[^;]*delete[^;]*to authenticated/);
  assert.match(sql, /grant select, insert, update on public\.remitos_stock to authenticated/);
  assert.match(sql, /grant usage, select on sequence public\.remitos_stock_id_seq to authenticated/);
  assert.match(sql, /grant usage, select on sequence public\.facturas_sueltas_id_seq, public\.facturas_sueltas_renglones_id_seq to authenticated/);
});
