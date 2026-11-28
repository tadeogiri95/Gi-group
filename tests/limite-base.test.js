// tests/limite-base.test.js — S2 de la auditoría del 28/11: los enlaces
// públicos (firmar remito, resumen y visto de órdenes de pago) cuentan los
// pedidos también en la base, así el freno vale para todos los servidores de
// Vercel y no solo para el que atendió. Si la base no responde, dejan pasar.
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { _resetBuckets } from "../app/lib/rateLimitMemory.js";

before(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});

const RUTAS = [
  ["remito/firmar", "remito-firmar", 30],
  ["op/resumen", "op-resumen", 60],
  ["op/visto", "op-visto", 60],
];

const pedido = (ruta, ip) => new Request(`http://localhost/api/${ruta}`, {
  method: "POST",
  headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
  body: "no es json",
});

beforeEach(() => _resetBuckets());

for (const [ruta, clave, max] of RUTAS) {
  const { POST } = await import(`../app/api/${ruta}/route.js`);

  test(`${ruta} — pasado el máximo en la base (${max} cada 15 min) frena con 429`, async () => {
    const contados = [];
    global.fetch = async (url, o) => {
      if (String(url).includes("/rpc/rpc_login_attempt")) { contados.push(JSON.parse(o.body).p_ip); return new Response(String(max + 1), { status: 200 }); }
      throw new Error("no debería seguir: " + url);
    };
    const res = await POST(pedido(ruta, "5.6.7.8"));
    assert.equal(res.status, 429);
    assert.deepEqual(contados, [`${clave}:5.6.7.8`]);
  });

  test(`${ruta} — si la base no responde, el pedido sigue (no frena a un cliente real)`, async () => {
    global.fetch = async (url) => {
      if (String(url).includes("/rpc/rpc_login_attempt")) return new Response("caída", { status: 500 });
      return new Response("[]", { status: 200 });
    };
    const res = await POST(pedido(ruta, "5.6.7.9"));
    assert.notEqual(res.status, 429);
  });
}
