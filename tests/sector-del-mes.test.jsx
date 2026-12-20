// tests/sector-del-mes.test.jsx — H5 del manual de gerencia (20/12): 🏆 Sector
// del mes, reconocer con datos (menos defectos por pieza), sin nombrar personas.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { mesAnterior, rangoMes, nombreMes, sectoresDelMes, sectorGanador, resumenSectorDelMes, MIN_PIEZAS } from "../app/lib/sectorDelMes.js";

if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/reportes/sector-del-mes/route.js");
const { default: SectorDelMes } = await import("../app/components/SectorDelMes.jsx");

const ETAPAS = [{ codigo: 1, nombre: "Corte" }, { codigo: 10, nombre: "Canto" }, { codigo: 2, nombre: "Armado" }, { codigo: 5, nombre: "Control" }];
const pasos = (etapa, n) => Array.from({ length: n }, () => ({ etapa }));

test("meses — el último completo, el rango en hora de Argentina y el nombre", () => {
  assert.equal(mesAnterior("2026-12-20"), "2026-11");
  assert.equal(mesAnterior("2027-01-03"), "2026-12");
  assert.deepEqual(rangoMes("2026-12"), { desde: "2026-12-01T00:00:00-03:00", hasta: "2027-01-01T00:00:00-03:00" });
  assert.equal(nombreMes("2026-11"), "noviembre 2026");
});

test("sectores — piezas, firmadas, defectos de origen y los que encontró cada uno", () => {
  const s = sectoresDelMes({
    etapas: ETAPAS,
    pasos: [...pasos(1, 40), ...pasos(10, 20)],
    avance: [{ etapa: 2, estado: "aprobada" }, { etapa: 2, estado: "no_aplica" }],
    nc: [{ etapa_origen: 1, etapa_detecta: 5, cantidad: 2 }, { etapa_origen: 10, etapa_detecta: 2 }],
  });
  assert.deepEqual(s.map((x) => [x.nombre, x.piezas, x.firmadas, x.defectos, x.detectados]), [
    ["Corte", 40, 0, 2, 0], ["Canto", 20, 0, 1, 0], ["Armado", 0, 1, 0, 1], ["Control", 0, 0, 0, 2],
  ].filter((f) => f[1] > 0 || f[2] > 0));
  assert.equal(s[0].por_cien, 5);
});

test("ganador — menos defectos por pieza; con menos de 10 piezas no compite", () => {
  const g = sectorGanador([
    { codigo: 1, nombre: "Corte", piezas: 40, firmadas: 0, defectos: 2 },
    { codigo: 10, nombre: "Canto", piezas: 20, firmadas: 0, defectos: 0 },
    { codigo: 3, nombre: "Pintura", piezas: MIN_PIEZAS - 1, firmadas: 0, defectos: 0 },
  ]);
  assert.equal(g.nombre, "Canto");
  assert.equal(g.motivo, "Cero defectos con 20 piezas");
  assert.equal(sectorGanador([{ codigo: 1, nombre: "Corte", piezas: 40, firmadas: 0, defectos: 2 }]).motivo, "40 piezas y solo 2 defectos");
  assert.equal(sectorGanador([{ codigo: 3, nombre: "Pintura", piezas: 3, firmadas: 0, defectos: 0 }]), null);
});

test("resumen — cero defectos sin repetir al ganador y el buen ojo", () => {
  const r = resumenSectorDelMes({
    etapas: ETAPAS,
    pasos: [...pasos(1, 40), ...pasos(10, 20), ...pasos(5, 15)],
    nc: [{ etapa_origen: 1, etapa_detecta: 5, cantidad: 3 }],
  });
  assert.equal(r.ganador.nombre, "Canto");
  assert.deepEqual(r.cero, ["Control"]);
  assert.deepEqual(r.buen_ojo, { nombre: "Control", detectados: 3 });
});

const E = "11111111-1111-1111-1111-111111111111";
async function req(rol, qs = "") {
  const { token } = await signAccessToken({ empleadoId: "22222222-2222-2222-2222-222222222222", empresaId: E, legajo: 1, rol });
  return new Request(`http://localhost/api/reportes/sector-del-mes${qs}`, { headers: { Authorization: `Bearer ${token}` } });
}

test("/api/reportes/sector-del-mes — la planta ve el mes pasado; el mes en curso solo la oficina", async () => {
  const pedidos = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/"), respond: (u) => {
      pedidos.push(u);
      if (u.includes("/empresa?")) return { status: 200, body: [{ id: E, modulos: ["proyectos"], plan_activo: "pro" }] };
      if (u.includes("/etapas?")) return { status: 200, body: ETAPAS };
      if (u.includes("/pasos_pieza?")) return { status: 200, body: pasos(1, 12) };
      return { status: 200, body: [] };
    } },
  ]);
  let res = await api.GET(await req("operativo"));
  assert.notEqual(res.status, 403, await res.clone().text());
  const d = await res.json();
  assert.equal(res.status, 200);
  assert.equal(d.ganador.nombre, "Corte");
  assert.ok(pedidos.some((u) => /pasos_pieza\?empresa_id=eq\.1111.*created_at=gte\./.test(u)), "con empresa y mes");
  const mesActual = new Date().toISOString().slice(0, 7);
  res = await api.GET(await req("operativo", `?mes=${mesActual}`));
  assert.ok([400, 403].includes(res.status));
  res = await api.GET(await req("gerencial", "?mes=2099-01"));
  assert.equal(res.status, 400);
  res = await api.GET(await req("gerencial", "?mes=nov"));
  assert.equal(res.status, 400);
});

test("tarjeta — el sector, los de cero defectos, el buen ojo y el mensaje; la oficina ve la tabla", async () => {
  global.fetch = async () => Response.json({ ok: true, mes: "2026-11", en_curso: false,
    sectores: [{ codigo: 10, nombre: "Canto", piezas: 20, firmadas: 0, defectos: 0, detectados: 0, por_cien: 0 }, { codigo: 5, nombre: "Control", piezas: 15, firmadas: 0, defectos: 0, detectados: 3, por_cien: 0 }],
    ganador: { codigo: 10, nombre: "Canto", piezas: 20, firmadas: 0, defectos: 0, motivo: "Cero defectos con 20 piezas" },
    cero: ["Control"], buen_ojo: { nombre: "Control", detectados: 3 } });
  render(<SectorDelMes oficina />);
  const tarjeta = await screen.findByRole("region", { name: "Sector del mes" });
  assert.match(tarjeta.textContent, /noviembre 2026/);
  assert.match(tarjeta.textContent, /CantoCero defectos con 20 piezas/);
  assert.match(tarjeta.textContent, /También con cero defectos: Control/);
  assert.match(tarjeta.textContent, /Buen ojo: Control encontró 3 defectos/);
  assert.match(tarjeta.textContent, /Anotar un defecto está bien/);
  fireEvent.click(screen.getByRole("button", { name: "Ver los 2 sectores" }));
  assert.ok(screen.getByRole("table"));
});

test("tarjeta — sin trabajo el mes pasado no aparece; la planta no elige mes", async () => {
  global.fetch = async () => Response.json({ ok: true, mes: "2026-11", sectores: [], ganador: null, cero: [], buen_ojo: null });
  const { container } = render(<SectorDelMes />);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(container.textContent, "");
  cleanup();
  global.fetch = async () => Response.json({ ok: true, mes: "2026-11", sectores: [{ codigo: 1, nombre: "Corte", piezas: 12, firmadas: 0, defectos: 0, detectados: 0 }], ganador: { codigo: 1, nombre: "Corte", piezas: 12, firmadas: 0, defectos: 0, motivo: "Cero defectos con 12 piezas" }, cero: [], buen_ojo: null });
  render(<SectorDelMes />);
  await screen.findByRole("region", { name: "Sector del mes" });
  assert.equal(screen.queryByRole("group", { name: "Qué mes" }), null);
  assert.equal(screen.queryByRole("button", { name: /Ver los/ }), null);
});

test("está en el Inicio de gerencia y en el de la planta", () => {
  const ger = readFileSync(new URL("../app/dashboard_gerencia.jsx", import.meta.url), "utf8");
  assert.match(ger, /<SectorDelMes oficina=\{usuario\?\.rol === "gerencial" \|\| usuario\?\.rol === "administrativo"\} vuelta=\{vuelta\} \/>/);
  const emp = readFileSync(new URL("../app/components/screens/HomeEmp.jsx", import.meta.url), "utf8");
  assert.match(emp, /tieneModulo\(empresa, "proyectos"\) && <SectorDelMes \/>/);
});
