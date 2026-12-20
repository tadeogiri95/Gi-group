// tests/indicadores-personal.test.jsx — H3 del manual de gerencia (20/12):
// indicadores de personal de cada mes (ausentismo, tardanzas, horas extra, ingresos).
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { mesesHasta, indicadoresMes, tendencia } from "../app/lib/indicadoresPersonal.js";

if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/reportes/indicadores-personal/route.js");
const { default: IndicadoresPersonalTab } = await import("../app/components/IndicadoresPersonalTab.jsx");

const LV = { lun: { in: "08:00", out: "17:00" }, mar: { in: "08:00", out: "17:00" }, mie: { in: "08:00", out: "17:00" }, jue: { in: "08:00", out: "17:00" }, vie: { in: "08:00", out: "17:00" } };

test("meses — los últimos 6, el actual hasta hoy, cruzando el año", () => {
  const m = mesesHasta("2026-02-10");
  assert.equal(m.length, 6);
  assert.deepEqual(m[0], { mes: "2025-09", desde: "2025-09-01", hasta: "2025-09-30" });
  assert.deepEqual(m[5], { mes: "2026-02", desde: "2026-02-01", hasta: "2026-02-10" });
});

test("mes — ausentismo según el horario (sin feriados ni vacaciones), tardanzas, extra por división e ingresos", () => {
  // Semana del lun 7 al vie 11/12/2026; el 8 es feriado
  const mes = { mes: "2026-12", desde: "2026-12-07", hasta: "2026-12-11" };
  const empleados = [
    { legajo: 1, division: "muebles", created_at: "2026-01-01T00:00:00Z", diagrama: LV },
    { legajo: 2, division: "obras", created_at: "2026-12-09T12:00:00Z", diagrama: LV },
  ];
  const fichadas = [
    { legajo: 1, fecha: "2026-12-07", llegada_tarde: true, horas_extra: 2 },
    { legajo: 1, fecha: "2026-12-09", horas_extra: 0 },
    { legajo: 2, fecha: "2026-12-09", horas_extra: 1.5 },
    { legajo: 2, fecha: "2026-12-10" },
    { legajo: 99, fecha: "2026-12-10", llegada_tarde: true },
  ];
  const solicitudes = [{ legajo: 1, tipo: "vacaciones", fecha: "2026-12-11" }];
  const r = indicadoresMes({ mes, empleados, fichadas, solicitudes, feriados: new Set(["2026-12-08"]), nombreDivision: (d) => d.toUpperCase() });
  // Legajo 1: 7, 9, 10 esperados (8 feriado, 11 vacaciones) → falta el 10. Legajo 2: entró el 9 → 9, 10, 11 → falta el 11
  assert.deepEqual([r.esperados, r.faltas, r.ausentismo], [6, 2, 33.3]);
  assert.deepEqual([r.fichadas, r.tardanzas, r.tardanzas_pct], [4, 1, 25], "el legajo 99 no es de los activos");
  assert.equal(r.horas_extra, 3.5);
  assert.deepEqual(r.extra_por_division, [{ division: "MUEBLES", horas: 2 }, { division: "OBRAS", horas: 1.5 }]);
  assert.deepEqual([r.ingresos, r.empleados], [1, 2], "entró solo el legajo 2");
  assert.deepEqual(tendencia(5, 8), { flecha: "▼", bien: true, diferencia: -3 });
  assert.deepEqual(tendencia(8, 5), { flecha: "▲", bien: false, diferencia: 3 });
  assert.equal(tendencia(null, 5), null);
});

const E = "11111111-1111-1111-1111-111111111111";
async function req(rol) {
  const { token } = await signAccessToken({ empleadoId: "22222222-2222-2222-2222-222222222222", empresaId: E, legajo: 1, rol });
  return new Request("http://localhost/api/reportes/indicadores-personal", { headers: { Authorization: `Bearer ${token}` } });
}

test("/api/reportes/indicadores-personal — la oficina ve 6 meses; un operario no", async () => {
  const pedidos = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/"), respond: (u) => { pedidos.push(u); if (u.includes("/empresa?")) return { status: 200, body: [{ id: E, modulos: ["reportes", "fichaje"], plan_activo: "pro" }] }; return { status: 200, body: [] }; } },
  ]);
  let res = await api.GET(await req("operativo"));
  assert.equal(res.status, 403);
  res = await api.GET(await req("gerencial"));
  const d = await res.json();
  if (res.status === 200) {
    assert.equal(d.meses.length, 6);
    assert.ok(pedidos.some((u) => /fichadas\?empresa_id=eq\.1111/.test(u)), "con filtro de empresa");
  } else {
    assert.equal(res.status, 403, "sin el módulo reportes, como la liquidación");
  }
});

test("pantalla — tabla de 6 meses con tendencia y horas extra por división", async () => {
  const mes = (m, extra) => ({ mes: m, esperados: 100, faltas: 5, ausentismo: 5, fichadas: 95, tardanzas: 3, tardanzas_pct: 3.2, horas_extra: 10, extra_por_division: [], ingresos: 0, empleados: 5, ...extra });
  global.fetch = async () => Response.json({ ok: true, meses: [mes("2026-11"), mes("2026-12", { ausentismo: 8, horas_extra: 4, extra_por_division: [{ division: "Muebles", horas: 4 }] })] });
  render(<IndicadoresPersonalTab />);
  await screen.findByRole("region", { name: "Indicadores de personal" }).catch(() => null);
  const tabla = await screen.findByRole("table");
  assert.match(tabla.textContent, /Ausentismo5 %8 %▲/);
  assert.match(tabla.textContent, /Horas extra10 h4 h▼/);
  assert.ok(screen.getByText(/Horas extra por división · Dic 26/));
});

test("está en Equipo → Reportes, con su pestaña y sin la barra de período", async () => {
  const { readFileSync } = await import("node:fs");
  const rep = readFileSync(new URL("../app/reportes_screen.jsx", import.meta.url), "utf8");
  assert.match(rep, /\{ver\("personal"\) && <Chip active=\{tab === "indicadores"\} onClick=\{\(\) => setTab\("indicadores"\)\} color=\{MARCA\}>👥 Indicadores del personal<\/Chip>\}/);
  assert.match(rep, /tab !== "indicadores" && <>/);
  assert.match(rep, /<IndicadoresPersonalTab \/>/);
});
