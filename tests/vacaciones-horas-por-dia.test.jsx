// tests/vacaciones-horas-por-dia.test.jsx — Tadeo, 13/12: con alguien de
// vacaciones la barra ya terminaba bien, pero el plan repartía las horas
// parejas en todos los días, también los que esa persona no está. Ahora van
// a los días en que se trabaja, a su ritmo.
import "./helpers/domSetup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { capacidadPlanta, diasDesde, horasOt, operariosDePlanta } from "../app/lib/cargaPlanta.js";
import { personalGantt, horasSemanaDeGrilla } from "../app/lib/ganttPlan.js";
import { planHorizonte } from "../app/lib/planAutomatico.js";
import { normalizarParametros } from "../app/lib/planificacion.js";
import { ausenciasDe, conDiasFuera } from "../app/lib/capacidadReal.js";

const DIA = { in: "08:00", out: "17:00" };
const HORARIO = { lun: DIA, mar: DIA, mie: DIA, jue: DIA, vie: DIA };
const DIVS = [{ id: "d1", clave: "muebles", label: "Muebles" }];
const op = (id, puesto) => ({ id, nombre: id, rol: "operativo", activo: true, division: "muebles", puesto_planta: puesto, diagrama: HORARIO });
const P = normalizarParametros({ division_id: "d1", maquinas_corte: 1, maquinas_cnc: 1, personas_canteadora: 1, max_armadores_ot: 4, eficiencia: 100, min_placa: 6, min_armado_gabinete: 60 });

function plan(empleados, sols, ot) {
  const emp = conDiasFuera(empleados, sols);
  const ops = operariosDePlanta(emp, DIVS, DIVS[0], P);
  const dias = capacidadPlanta(ops, diasDesde("2026-12-14", 30), { ausencias: ausenciasDe(sols, ops) }).porDia;
  const trabajos = [{ ...horasOt(ot, P), id: "p1", objetivo: null }];
  return planHorizonte({ trabajos, dias, params: P, base: "capacidad", horasSemana: horasSemanaDeGrilla(emp, DIVS, P), personal: personalGantt(emp, DIVS, P) });
}
const porDia = (r, etapa) => Object.fromEntries(r.segmentos.filter((s) => s.etapa === etapa).map((s) => [s.fecha, Math.round(s.gente * 100) / 100]));

test("Corte de 15 h con el único de corte de vacaciones mar-jue: 9 h el lunes y 6 h el viernes", () => {
  const ot = { id: "p1", ot: "M-1", placas: 150, fondos: 0, metros_canto: 0, placas_mecanizadas: 0, total_modulos: 5, division: "muebles" };
  const sols = [{ empleado_id: "juan", tipo: "vacaciones", estado: "aprobado", fecha: "2026-12-15", fecha_hasta: "2026-12-17" }];
  const r = plan([op("juan", "corte"), op("ana", "mecanizado"), op("beto", "armado")], sols, ot);
  assert.deepEqual(porDia(r, "corte"), { "2026-12-14": 9, "2026-12-18": 6 });
});

test("Armado con un armador menos un día: ese día arma con los que vienen", () => {
  const ot = { id: "p1", ot: "M-1", placas: 0, fondos: 0, metros_canto: 0, placas_mecanizadas: 0, total_modulos: 36, division: "muebles" };
  // 36 h de armado con 2 armadores y el de corte (sin placas, ayuda desde el
  // principio): lunes 3 × 9 = 27 h; el martes falta uno → 2 × 4,5 h = 9 h
  const sols = [{ empleado_id: "caro", tipo: "vacaciones", estado: "aprobado", fecha: "2026-12-15", fecha_hasta: "2026-12-15" }];
  const r = plan([op("juan", "corte"), op("beto", "armado"), op("caro", "armado")], sols, ot);
  const a = porDia(r, "armado");
  assert.deepEqual(a, { "2026-12-14": 27, "2026-12-15": 9 }, "el martes arman 2, no 3");
});

test("Sin vacaciones, como antes: parejo por las horas de cada día", () => {
  const ot = { id: "p1", ot: "M-1", placas: 150, fondos: 0, metros_canto: 0, placas_mecanizadas: 0, total_modulos: 5, division: "muebles" };
  const r = plan([op("juan", "corte"), op("beto", "armado")], [], ot);
  assert.deepEqual(porDia(r, "corte"), { "2026-12-14": 9, "2026-12-15": 6 });
});
