// tests/piezas-plan-resumen.test.js — R3 (auditoría 24/12): Planificación, Gantt,
// Balanceo e informe leen las piezas ya sumadas (migración 260) y dan lo mismo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { panelesPorOt, modulosPorOt, leerPiezasPlan, leerResumenPiezasPlan } from "../app/lib/cargaPlanta.js";

const sql = readFileSync(new URL("../supabase/migrations/260_piezas_plan_resumen.sql", import.meta.url), "utf8").replace(/--[^\n]*/g, "");

// Piezas sueltas y su resumen (lo que guardaría la base) para comparar.
const piezas = [
  { ot: "100", modulo: " Bajo 1 ", etapas: [3, 1], lados: 2 },
  { ot: "100", modulo: "bajo 1", etapas: [1, 3, 3], lados: 0 },
  { ot: "100", modulo: "Alto", etapas: [10, 2], lados: null },
  { ot: "100", modulo: "", etapas: [], lados: 1 },
  { ot: "100", modulo: null, etapas: null, lados: null },
  { ot: "200", modulo: null, etapas: [2], lados: null },
];
const resumen = [
  { ot: "100", etapas_k: "", en_modulo: false, n: 2, n_lados: 1, con_lados: 1, modulos: 2 },
  { ot: "100", etapas_k: "1,3", en_modulo: true, n: 2, n_lados: 1, con_lados: 2, modulos: 2 },
  { ot: "100", etapas_k: "10,2", en_modulo: true, n: 1, n_lados: 0, con_lados: 0, modulos: 2 },
  { ot: "200", etapas_k: "2", en_modulo: false, n: 1, n_lados: 0, con_lados: 0, modulos: 0 },
];
const leerResumen = async () => ({ data: resumen, truncado: false });

const ordenado = (p) => JSON.stringify({
  porOt: [...p.porOt].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, o]) => [k, { ...o, grupos: [...o.grupos].map((g) => JSON.stringify(g)).sort() }]),
  codigos: [...p.codigos].sort(), hayLados: p.hayLados,
});

test("panelesPorOt da lo mismo con las piezas sueltas que con el resumen", async () => {
  const filas = await leerResumenPiezasPlan(leerResumen, "");
  assert.equal(ordenado(panelesPorOt(filas)), ordenado(panelesPorOt(piezas)));
  const d = panelesPorOt(filas).porOt.get("100");
  assert.deepEqual({ total: d.total, modulo: d.modulo, lados: d.lados }, { total: 5, modulo: 3, lados: 2 });
});

test("modulosPorOt da lo mismo con las piezas sueltas que con el resumen (sin OT de 0 módulos)", async () => {
  const filas = await leerResumenPiezasPlan(leerResumen, "");
  assert.deepEqual([...modulosPorOt(filas)], [...modulosPorOt(piezas)]);
  assert.deepEqual([...modulosPorOt(filas)], [["100", 2]]);
});

test("leerPiezasPlan lee el resumen ordenado por su clave y no las piezas", async () => {
  const urls = [];
  const filas = await leerPiezasPlan(async (u) => { urls.push(u); return { data: resumen, truncado: false }; }, "empresa_id=eq.E&", { modo_calculo: "paneles" });
  assert.equal(urls.length, 1);
  assert.match(urls[0], /^piezas_plan_resumen\?empresa_id=eq\.E&select=ot,etapas_k,en_modulo,n,n_lados,con_lados,modulos&order=ot\.asc,etapas_k\.asc,en_modulo\.asc$/);
  assert.equal(filas.length, 4);
});

test("sin la migración 260 (o si el resumen viene cortado) vuelve a leer las piezas como antes", async () => {
  const urls = [];
  const leer = async (u) => {
    urls.push(u);
    if (u.startsWith("piezas_plan_resumen")) throw new Error("404 relation does not exist");
    return { data: piezas, truncado: false };
  };
  const filas = await leerPiezasPlan(leer, "empresa_id=eq.E&", { modo_calculo: "paneles" });
  assert.equal(filas, piezas);
  assert.match(urls[1], /^piezas_ot\?empresa_id=eq\.E&select=ot,modulo,etapas,lados/);
  assert.equal(await leerResumenPiezasPlan(async () => ({ data: resumen, truncado: true }), ""), null);
});

test("migración 260 — tabla de solo lectura para la empresa y disparadores por sentencia", () => {
  assert.match(sql, /^do \$mig\$/m);
  assert.match(sql, /create table if not exists public\.piezas_plan_resumen/);
  assert.match(sql, /primary key \(empresa_id, ot, etapas_k, en_modulo\)/);
  assert.match(sql, /grant select on table public\.piezas_plan_resumen to authenticated;/);
  assert.match(sql, /revoke all on function public\.piezas_plan_recalcular\(uuid, text\[\]\) from public, anon, authenticated;/);
  for (const op of ["ins", "upd", "del"]) assert.match(sql, new RegExp(`create trigger piezas_plan_${op} after`));
  assert.equal((sql.match(/for each statement/g) || []).length, 3);
  assert.match(sql, /\(select current_setting\('request\.jwt\.claims', true\)\)/);
});

test("/api/data deja leer el resumen (solo lectura) y el chequeo de la base lo conoce", () => {
  const ruta = readFileSync(new URL("../app/api/data/route.js", import.meta.url), "utf8");
  assert.equal((ruta.match(/"piezas_plan_resumen"/g) || []).length, 3);
  assert.match(readFileSync(new URL("../app/lib/dataPolicy.js", import.meta.url), "utf8"), /piezas_plan_resumen: +\{ GET: "all" \}/);
  assert.match(readFileSync(new URL("../app/lib/esquemaMigraciones.js", import.meta.url), "utf8"), /n: 260, archivo: "260_piezas_plan_resumen\.sql"/);
});
