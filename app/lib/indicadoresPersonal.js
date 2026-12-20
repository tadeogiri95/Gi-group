// app/lib/indicadoresPersonal.js — 📈 Indicadores de personal de cada mes
// (sugerencia H3 del manual de gerencia, 20/12; /api/reportes/indicadores-personal).
// Por mes, de los empleados activos hoy:
//   ausentismo   % de los días que tenía que trabajar (según su horario, sin
//                feriados ni vacaciones) en que no fichó
//   tardanzas    cuántas y qué % de las fichadas llegaron tarde
//   horas extra  total y por división
//   ingresos     cuántos entraron a Gypi ese mes (la baja no tiene fecha, por
//                eso no se mide la rotación completa)
// Con la tendencia contra el mes anterior. Sin migración.

const DIAS_KEY = ["dom", "lun", "mar", "mie", "jue", "vie", "sab"];
const r1 = (n) => Math.round(n * 10) / 10;
const diaUtc = (f) => new Date(`${f}T12:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);

/** Los últimos `n` meses hasta hoy (el actual, hasta hoy), el más viejo primero. */
export function mesesHasta(hoy, n = 6) {
  const [a, m] = hoy.split("-").map(Number);
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const ini = new Date(Date.UTC(a, m - 1 - i, 1));
    const fin = new Date(Date.UTC(ini.getUTCFullYear(), ini.getUTCMonth() + 1, 0));
    const hasta = iso(fin) > hoy ? hoy : iso(fin);
    out.push({ mes: iso(ini).slice(0, 7), desde: iso(ini), hasta });
  }
  return out;
}

/** ¿Tiene horario ese día de la semana? */
function trabajaElDia(emp, fecha) {
  const t = emp?.diagrama?.[DIAS_KEY[diaUtc(fecha).getUTCDay()]];
  return !!(t && t.in && t.out && t.in !== t.out);
}

function* dias(desde, hasta) {
  for (let d = diaUtc(desde); iso(d) <= hasta; d.setUTCDate(d.getUTCDate() + 1)) yield iso(d);
}

/** Días de vacaciones aprobadas de cada legajo (Set de fechas). */
function vacacionesPorLegajo(solicitudes = []) {
  const m = new Map();
  for (const s of solicitudes) {
    if (s.tipo !== "vacaciones" || !s.fecha) continue;
    const set = m.get(s.legajo) || new Set();
    for (const f of dias(s.fecha, s.fecha_hasta || s.fecha)) set.add(f);
    m.set(s.legajo, set);
  }
  return m;
}

/**
 * @param {object} d
 * @param {{ mes, desde, hasta }} d.mes
 * @param {object[]} d.empleados activos: legajo, division, created_at, diagrama
 * @param {object[]} d.fichadas legajo, fecha, llegada_tarde, horas_extra
 * @param {object[]} d.solicitudes aprobadas de vacaciones (y ausencias): legajo, tipo, fecha, fecha_hasta
 * @param {Set<string>} d.feriados
 * @param {(id: any) => string} [d.nombreDivision]
 */
export function indicadoresMes({ mes, empleados = [], fichadas = [], solicitudes = [], feriados = new Set(), nombreDivision = (x) => x || "Sin división" }) {
  const vac = vacacionesPorLegajo(solicitudes);
  const enMes = fichadas.filter((f) => f.fecha >= mes.desde && f.fecha <= mes.hasta);
  const fichoEl = new Set(enMes.map((f) => `${f.legajo}|${f.fecha}`));
  let esperados = 0;
  let faltas = 0;
  for (const e of empleados) {
    const alta = String(e.created_at || "").slice(0, 10);
    for (const f of dias(mes.desde, mes.hasta)) {
      if ((alta && f < alta) || feriados.has(f) || vac.get(e.legajo)?.has(f) || !trabajaElDia(e, f)) continue;
      esperados += 1;
      if (!fichoEl.has(`${e.legajo}|${f}`)) faltas += 1;
    }
  }
  const legajos = new Set(empleados.map((e) => e.legajo));
  const propias = enMes.filter((f) => legajos.has(f.legajo));
  const tardanzas = propias.filter((f) => f.llegada_tarde).length;
  const divisionDe = new Map(empleados.map((e) => [e.legajo, nombreDivision(e.division)]));
  const extra = new Map();
  for (const f of propias) {
    const h = Number(f.horas_extra) || 0;
    if (!h) continue;
    const k = divisionDe.get(f.legajo);
    extra.set(k, (extra.get(k) || 0) + h);
  }
  const horasExtra = [...extra.values()].reduce((s, h) => s + h, 0);
  return {
    ...mes,
    empleados: empleados.filter((e) => !e.created_at || String(e.created_at).slice(0, 10) <= mes.hasta).length,
    esperados,
    faltas,
    ausentismo: esperados ? r1((faltas / esperados) * 100) : null,
    fichadas: propias.length,
    tardanzas,
    tardanzas_pct: propias.length ? r1((tardanzas / propias.length) * 100) : null,
    horas_extra: r1(horasExtra),
    extra_por_division: [...extra].map(([division, horas]) => ({ division, horas: r1(horas) })).sort((a, b) => b.horas - a.horas),
    ingresos: empleados.filter((e) => String(e.created_at || "").slice(0, 7) === mes.mes).length,
  };
}

/** Sube, baja o igual contra el mes anterior (para ausentismo, tardanzas y extra, bajar es bueno). */
export function tendencia(actual, anterior) {
  if (actual === null || actual === undefined || anterior === null || anterior === undefined) return null;
  const d = r1(actual - anterior);
  return d > 0 ? { flecha: "▲", bien: false, diferencia: d } : d < 0 ? { flecha: "▼", bien: true, diferencia: d } : { flecha: "=", bien: true, diferencia: 0 };
}
