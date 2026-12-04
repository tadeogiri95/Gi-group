// tests/compras-aviso-llegada.test.jsx — Aviso al que pidió cuando llega su
// material (auditoría 04/12, D3): bandeja (a su legajo) y celular.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { avisosDeLlegada } from "../app/lib/avisoLlegada.js";

before(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});

const OC = { id: 101, numero: 8, proveedor_nombre: "Aluar" };
const ITEMS = [
  { id: 1, sku: "PERF", descripcion: "Perfil", unidad: "MT", pedido_id: 5 },
  { id: 2, sku: "TOR", descripcion: "Tornillos", unidad: "cajas", unidad_stock: "u", factor: 100, pedido_id: 6 },
  { id: 3, sku: "MRP", descripcion: "Sin pedido", pedido_id: null },
  { id: 4, sku: "BIS", descripcion: "Bisagra", unidad: "u", pedido_id: 7 },
];
const PEDIDOS = [
  { id: 5, sku: "PERF", descripcion: "Perfil 0277", unidad: "MT", ot: "M-7495", empleado_id: "ana" },
  { id: 6, sku: "TOR", descripcion: "Tornillos 4x40", unidad: "u", ot: null, empleado_id: "ana" },
  { id: 7, sku: "BIS", descripcion: "Bisagra", unidad: "u", empleado_id: "jefe" },
];
const EMPLEADOS = [{ id: "ana", legajo: 12 }, { id: "jefe", legajo: 7 }];

test("avisosDeLlegada — un aviso por persona, con lo que llegó en unidad del stock y la OC", () => {
  const r = avisosDeLlegada({
    oc: OC, items: ITEMS, pedidos: PEDIDOS, empleados: EMPLEADOS, recibe: "jefe",
    lineas: [{ item_id: 1, cantidad: 12 }, { item_id: 2, cantidad: 2 }, { item_id: 3, cantidad: 1 }, { item_id: 4, cantidad: 3 }],
  });
  assert.equal(r.length, 1, "el que recibe no se avisa a sí mismo; lo del MRP sin pedido no avisa");
  assert.equal(r[0].legajo, 12);
  assert.equal(r[0].asunto, "📦 Llegaron 2 cosas que pediste");
  assert.equal(r[0].detalle, "Perfil 0277: 12 MT (OT M-7495) · Tornillos 4x40: 200 u — OC N° 8, Aluar");
});

test("avisosDeLlegada — uno solo; sin legajo o cantidad cero no avisa", () => {
  const uno = avisosDeLlegada({ oc: OC, items: ITEMS, pedidos: PEDIDOS, empleados: EMPLEADOS, lineas: [{ item_id: 4, cantidad: 1.5 }] });
  assert.deepEqual(uno.map((a) => [a.legajo, a.asunto, a.detalle]), [[7, "📦 Llegó lo que pediste", "Bisagra: 1,5 u — OC N° 8, Aluar"]]);
  assert.deepEqual(avisosDeLlegada({ oc: OC, items: ITEMS, pedidos: PEDIDOS, empleados: [{ id: "jefe", legajo: null }], lineas: [{ item_id: 4, cantidad: 1 }] }), []);
  assert.deepEqual(avisosDeLlegada({ oc: OC, items: ITEMS, pedidos: PEDIDOS, empleados: EMPLEADOS, lineas: [{ item_id: 4, cantidad: 0 }] }), []);
  assert.deepEqual(avisosDeLlegada(), []);
});

test("avisarLlegada — deja el aviso en la bandeja del legajo y no hace fallar si la base falla", async () => {
  const { avisarLlegada } = await import("../app/lib/avisoLlegadaServidor.js");
  const posts = [];
  global.fetch = async (url, opts = {}) => {
    const u = decodeURIComponent(String(url));
    if (opts.method === "POST") { posts.push({ u, body: JSON.parse(opts.body) }); return Response.json([{}]); }
    if (u.includes("/pedidos_compra?")) return Response.json(PEDIDOS);
    if (u.includes("/empleados?")) return Response.json(EMPLEADOS);
    return Response.json([]);
  };
  const n = await avisarLlegada({ empresa_id: "E1", empleado_id: "jefe" }, { oc: OC, items: ITEMS, lineas: [{ item_id: 1, cantidad: 12 }] });
  assert.equal(n, 1);
  assert.equal(posts.length, 1);
  assert.match(posts[0].u, /notificaciones$/);
  assert.deepEqual(posts[0].body, { destinatario_rol: "12", tipo: "info", asunto: "📦 Llegó lo que pediste", detalle: "Perfil 0277: 12 MT (OT M-7495) — OC N° 8, Aluar", urgencia: "normal", empresa_id: "E1" });

  global.fetch = async () => { throw new Error("sin red"); };
  assert.equal(await avisarLlegada({ empresa_id: "E1" }, { oc: OC, items: ITEMS, lineas: [{ item_id: 1, cantidad: 12 }] }), 0);
});
