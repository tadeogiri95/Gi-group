// app/lib/rendimientoHoras.js — P3, rendimiento de horas (K3, 28/12): las
// horas-persona reales de las OT cerradas contra las presupuestadas
// (horasOt.js: Gantt o a mano, y escaneos o a mano).
//
//   Rendimiento = horas reales ÷ horas presupuestadas × 100
//   100 % = tardaron lo presupuestado; más de 100 % = tardaron más.
// Por mes de cierre, sumando las OT que tienen los dos números (las demás se
// cuentan aparte). Lo que más lo empuja: las OT y las etapas con más horas de
// más. Las horas reales salen de los escaneos: si alguien no escanea, la OT
// parece más rápida.

const r1 = (n) => Math.round(n * 10) / 10;

/**
 * @param {{ ot, cliente?, mes: string, horas: { filas: object[], total: object } | null }[]} ots
 * @param {string[]} meses
 */
export function rendimientoPorMes(ots = [], meses = []) {
  return meses.map((mes) => {
    const delMes = ots.filter((o) => o.mes === mes);
    const con = delMes.filter((o) => o.horas?.total?.presupuestadas?.valor > 0 && o.horas?.total?.reales?.valor != null);
    const pres = con.reduce((s, o) => s + o.horas.total.presupuestadas.valor, 0);
    const real = con.reduce((s, o) => s + o.horas.total.reales.valor, 0);
    const porEtapa = new Map();
    for (const o of con) {
      for (const f of o.horas.filas || []) {
        if (!(f.presupuestadas?.valor > 0) || f.reales?.valor == null) continue;
        const x = porEtapa.get(f.etapa) || { etapa: f.etapa, nombre: f.nombre, pres: 0, real: 0 };
        x.pres += f.presupuestadas.valor;
        x.real += f.reales.valor;
        porEtapa.set(f.etapa, x);
      }
    }
    const etapas = [...porEtapa.values()].map((x) => ({ ...x, pres: r1(x.pres), real: r1(x.real), demas: r1(x.real - x.pres), pct: Math.round((x.real / x.pres) * 100) }))
      .sort((a, b) => b.demas - a.demas);
    const peores = con.map((o) => {
      const p = o.horas.total.presupuestadas.valor, r = o.horas.total.reales.valor;
      return { ot: o.ot, cliente: o.cliente || null, demas: r1(r - p), pct: Math.round((r / p) * 100) };
    }).filter((o) => o.demas > 0).sort((a, b) => b.demas - a.demas).slice(0, 3);
    return {
      mes,
      valor: pres > 0 ? Math.round((real / pres) * 100) : null,
      conHoras: con.length,
      sinHoras: delMes.length - con.length,
      presupuestadas: r1(pres), reales: r1(real),
      etapas, peores,
    };
  });
}
