// tests/limite-base-rutas.test.js — S5 (auditoría 12/12, subido el 24/12): las rutas que gastan
// (lecturas con IA, mails, respaldo pesado, kiosco) cuentan los pedidos también
// en la base, así el freno vale para todos los servidores de Vercel y no solo
// para el que atendió (el límite en memoria se reinicia en cada servidor).
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { _resetBuckets } from "../app/lib/rateLimitMemory.js";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
beforeEach(() => _resetBuckets());

// [archivo, prefijo de la clave, dejaPasarSiLaBaseNoResponde]
const RUTAS = [
  ["app/api/chat/query/route.js", "chat-query:", true],
  ["app/api/mi-caja/route.js", "mi-caja-ticket:", true],
  ["app/api/stock/remitos/route.js", "remito-foto:", true],
  ["app/api/empleados/tarjetas-email/route.js", "tarjetas-email:", false],
  ["app/api/kiosco/fichar/route.js", "kiosco:", true],
  ["app/api/finanzas/libro/route.js", "finanzas-libro-respaldo:", true],
  // S5 (24/12): la factura que lee la IA en Finanzas no tenía ningún límite
  ["app/api/finanzas/operaciones/route.js", "factura-ia:", true],
];

for (const [archivo, prefijo, failOpen] of RUTAS) {
  test(`${archivo} — además del límite en memoria, cuenta en la base (${prefijo})`, () => {
    const src = readFileSync(new URL(`../${archivo}`, import.meta.url), "utf8");
    assert.match(src, /import \{ limiteExcedido \} from "[./]+lib\/rateLimit"/);
    const llamada = src.match(new RegExp("limiteExcedido\\(`" + prefijo.replace(/[-]/g, "\\-") + "[^)]*\\)"));
    assert.ok(llamada, `llama a limiteExcedido con ${prefijo}`);
    assert.equal(/failOpen: true/.test(llamada[0]), failOpen, failOpen ? "si la base no responde, deja pasar" : "si la base no responde, frena");
  });
}

test("chat/query — pasado el máximo en la base frena con 429 antes de llamar a la IA", async () => {
  const { signAccessToken } = await import("../app/lib/jwt.ts");
  const { POST } = await import("../app/api/chat/query/route.js");
  const { token } = await signAccessToken({ empleadoId: "22222222-2222-2222-2222-222222222222", empresaId: "11111111-1111-1111-1111-111111111111", legajo: 7, rol: "gerencial" });
  const contados = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rpc/rpc_login_attempt"), respond: (u, o) => { contados.push(JSON.parse(o.body).p_ip); return { status: 200, body: 301 }; } },
  ]);
  const res = await POST(new Request("http://localhost/api/chat/query", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ tipo: "ots_activas" }),
  }));
  assert.equal(res.status, 429);
  assert.deepEqual(contados, ["chat-query:11111111-1111-1111-1111-111111111111"]);
});
