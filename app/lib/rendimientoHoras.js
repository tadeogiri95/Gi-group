// app/lib/rendimientoHoras.js — P3, rendimiento de horas (K3, 28/12): las
// horas-persona reales de las OT cerradas contra las presupuestadas
// (horasOt.js: Gantt o a mano, y escaneos o a mano).
//
//   Rendimiento = horas reales ÷ horas presupuestadas × 100
//   100 % = tardaron lo presupuestado; más de 100 % = tardaron más.
// Por mes de cierre, sumando las OT que tienen los dos números (las demás se
// cuentan aparte). Lo que más lo empuja: las OT y las etapas con más horas de
// más. Las horas reales salen de los escaneos.
// Cambio 4 (01/01): una etapa que nadie escaneó no cuenta como 0 h reales
// con el presupuesto lleno: queda aparte como "sin dato" (fila.sinDato) y
// solo se comparan las etapas con dato.

const r1 = (n) => Math.round(n * 10) / 10;

/** Presupuestadas y reales de una OT contando solo las etapas con dato. */
function parDeOt(horas) {
  const t = horas?.total;
  // Con el total puesto a mano (o sin detalle por etapa) vale el total
  if (t?.presupuestadas?.aMano || t?.reales?.aMano || !horas?.filas?.length) {
    const pres = t?.presupuestadas?.valor, real = t?.reales?.valor;
    return pres > 0 && real != null ? { pres, real, filas: [], sinDato: 0 } : null;
  }
  let pres = 0, real = 0, sinDato = 0;
  const filas = [];
  for (const f of horas?.filas || []) {
    if (!(f.presupuestadas?.valor > 0)) continue;
    if (f.sinDato) { sinDato++; continue; }
    if (f.reales?.valor == null) continue;
    pres += f.presupuestadas.valor;
    real += f.reales.valor;
    filas.push(f);
  }
  return pres > 0 ? { pres, real, filas, sinDato } : { pres: 0, real: 0, filas: [], sinDato, vacia: true };
}

/**
 * @param {{ ot, cliente?, mes: string, horas: { filas: object[], total: object } | null }[]} ots
 * @param {string[]} meses
 */
export function rendimientoPorMes(ots = [], meses = []) {
  return meses.map((mes) => {
    const delMes = ots.filter((o) => o.mes === mes).map((o) => ({ ...o, par: parDeOt(o.horas) }));
    const con = delMes.filter((o) => o.par && !o.par.vacia);
    const etapasSinDato = delMes.reduce((s, o) => s + (o.par?.sinDato || 0), 0);
    const pres = con.reduce((s, o) => s + o.par.pres, 0);
    const real = con.reduce((s, o) => s + o.par.real, 0);
    const porEtapa = new Map();
    for (const o of con) {
      for (const f of o.par.filas) {
        const x = porEtapa.get(f.etapa) || { etapa: f.etapa, nombre: f.nombre, pres: 0, real: 0 };
        x.pres += f.presupuestadas.valor;
        x.real += f.reales.valor;
        porEtapa.set(f.etapa, x);
      }
    }
    const etapas = [...porEtapa.values()].map((x) => ({ ...x, pres: r1(x.pres), real: r1(x.real), demas: r1(x.real - x.pres), pct: Math.round((x.real / x.pres) * 100) }))
      .sort((a, b) => b.demas - a.demas);
    const peores = con.map((o) => {
      const p = o.par.pres, r = o.par.real;
      return { ot: o.ot, cliente: o.cliente || null, demas: r1(r - p), pct: Math.round((r / p) * 100) };
    }).filter((o) => o.demas > 0).sort((a, b) => b.demas - a.demas).slice(0, 3);
    return {
      mes,
      valor: pres > 0 ? Math.round((real / pres) * 100) : null,
      conHoras: con.length,
      sinHoras: delMes.length - con.length,
      etapasSinDato,
      presupuestadas: r1(pres), reales: r1(real),
      etapas, peores,
    };
  });
}
