// tests/memoria-proveedores.test.jsx — O1 de la auditoría del 28/11: lo que
// Gypi recuerda de cada proveedor (equivalencias entre su nombre o código de
// artículo y el nuestro). Se ven, se cambian, se olvidan y se enseñan a mano
// en Compras → Facturas y listas → 🧠 Lo que Gypi recuerda (migración 220).
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/facturas-sueltas/route.js");
const { default: MemoriaProveedores } = await import("../app/components/MemoriaProveedores.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const ARTICULOS = [{ sku: "4.10", nombre: "BISAGRA CAZOLETA 35MM" }, { sku: "4.11", nombre: "BISAGRA CAZOLETA 35MM CIERRE SUAVE" }];
const MEMORIA = [{ proveedor_clave: "herrajes sur", tipo: "texto", clave: "bisag cazoleta 35", sku: "4.10", creado_por_nombre: "Ana", updated_at: "2026-11-20T10:00:00Z" }];

async function token(rol) {
  return (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
}
const post = async (rol, body) => api.POST(new Request("http://localhost/api/facturas-sueltas", {
  method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token(rol)}` }, body: JSON.stringify(body),
}));

function mockApi() {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empleados?"), respond: () => ({ status: 200, body: [{ nombre: "Ana" }] }) },
    { match: (u) => u.includes("/rest/v1/articulos_stock?"), respond: (u) => ({ status: 200, body: u.includes("sku=eq.") ? ARTICULOS.filter((a) => u.includes(`sku=eq.${encodeURIComponent(a.sku)}`)) : ARTICULOS }) },
    {
      match: (u) => u.includes("/rest/v1/asociaciones_articulos"),
      respond: (u, o) => {
        const metodo = o?.method || "GET";
        if (metodo === "GET") return { status: 200, body: MEMORIA };
        escrito.push({ metodo, url: decodeURIComponent(u), body: o?.body ? JSON.parse(o.body) : null });
        return { status: metodo === "DELETE" ? 204 : 201, body: "" };
      },
    },
  ]);
  return escrito;
}

test("GET ?vista=memoria — todas las equivalencias con el nombre de nuestro artículo; solo la oficina", async () => {
  mockApi();
  const res = await api.GET(new Request("http://localhost/api/facturas-sueltas?vista=memoria", { headers: { Authorization: `Bearer ${await token("administrativo")}` } }));
  const d = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(d.memoria.map((m) => [m.proveedor_clave, m.clave, m.sku, m.articulo]), [["herrajes sur", "bisag cazoleta 35", "4.10", "BISAGRA CAZOLETA 35MM"]]);
  const op = await api.GET(new Request("http://localhost/api/facturas-sueltas?vista=memoria", { headers: { Authorization: `Bearer ${await token("operativo")}` } }));
  assert.equal(op.status, 403);
});

test("recordar — enseñar a mano: nombre y código del proveedor, normalizados, a un artículo del MRP", async () => {
  const escrito = mockApi();
  const res = await post("gerencial", { accion: "recordar", proveedor: "Herrajes Sur S.A.", descripcion: "BISAG. CAZOLETA 35", codigo: "HS-35", sku: "4.11" });
  assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
  const [up] = escrito;
  assert.equal(up.metodo, "POST");
  assert.match(up.url, /on_conflict=empresa_id,proveedor_clave,tipo,clave/);
  assert.deepEqual(up.body.map((f) => [f.proveedor_clave, f.tipo, f.clave, f.sku, f.creado_por_nombre]), [
    ["herrajes sur s a", "texto", "bisag cazoleta 35", "4.11", "Ana"],
    ["herrajes sur s a", "codigo", "hs 35", "4.11", "Ana"],
  ]);
  assert.match((await (await post("gerencial", { accion: "recordar", proveedor: "X", descripcion: "a", sku: "9.99" })).json()).error, /no está en el MRP/);
  assert.match((await (await post("gerencial", { accion: "recordar", proveedor: "X", descripcion: " ", codigo: "", sku: "4.10" })).json()).error, /cómo lo llama/);
  assert.match((await (await post("gerencial", { accion: "recordar", proveedor: "", descripcion: "a", sku: "4.10" })).json()).error, /proveedor/);
  assert.equal(escrito.length, 1, "lo inválido no guarda nada");
});

test("olvidar — borra solo esa equivalencia de la empresa", async () => {
  const escrito = mockApi();
  const res = await post("administrativo", { accion: "olvidar", proveedor_clave: "herrajes sur", tipo: "texto", clave: "bisag cazoleta 35" });
  assert.equal(res.status, 200);
  assert.equal(escrito[0].metodo, "DELETE");
  assert.match(escrito[0].url, new RegExp(`empresa_id=eq\\.${E}&proveedor_clave=eq\\.herrajes sur&tipo=eq\\.texto&clave=eq\\.bisag cazoleta 35`));
  assert.equal((await post("administrativo", { accion: "olvidar", proveedor_clave: "x", tipo: "otro", clave: "y" })).status, 400);
});

test("pantalla — la lista y cambiar el artículo de una equivalencia", async () => {
  const pedidos = [];
  global.fetch = async (url, opts = {}) => {
    if (opts.method === "POST") { pedidos.push(JSON.parse(opts.body)); return Response.json({ ok: true }); }
    return Response.json({ ok: true, memoria: [{ ...MEMORIA[0], articulo: "BISAGRA CAZOLETA 35MM" }] });
  };
  render(<MemoriaProveedores articulos={ARTICULOS} />);
  await waitFor(() => screen.getByText("“bisag cazoleta 35”"));
  assert.ok(screen.getByText(/herrajes sur · por su nombre/));
  fireEvent.click(screen.getByText("Cambiar artículo"));
  fireEvent.change(screen.getByLabelText('Artículo para "bisag cazoleta 35"'), { target: { value: "suave" } });
  await waitFor(() => screen.getAllByText(/CIERRE SUAVE/));
  fireEvent.click(screen.getAllByText(/CIERRE SUAVE/)[0]);
  await waitFor(() => assert.equal(pedidos.length, 1));
  assert.deepEqual(pedidos[0], { accion: "recordar", proveedor: "herrajes sur", descripcion: "bisag cazoleta 35", sku: "4.11" });
});

test("Facturas y listas — pestaña 🧠 Lo que Gypi recuerda; migración 220 deja olvidar solo a la oficina", () => {
  const src = readFileSync(new URL("../app/components/FacturasSueltas.jsx", import.meta.url), "utf8");
  assert.match(src, /\["memoria", "🧠 Lo que Gypi recuerda"\]/);
  assert.match(src, /vista === "memoria" \? <MemoriaProveedores/);
  const sql = readFileSync(new URL("../supabase/migrations/220_olvidar_equivalencias.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
  assert.equal((sql.match(/do \$mig\$/g) || []).length, 1);
  assert.match(sql, /asociaciones_articulos_olvidar on public\.asociaciones_articulos for delete to authenticated[\s\S]*?'gerencial', 'administrativo'/);
  assert.match(sql, /grant delete on public\.asociaciones_articulos to authenticated/);
});
