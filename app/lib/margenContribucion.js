// app/lib/margenContribucion.js — P1, margen de contribución por OT.
//
// 31/12 (Tadeo: "todos los indicadores deben ser coherentes y consistentes
// entre sí para no confundir"): es el MISMO margen de contribución del mes de
// Finanzas (F2, indicadoresFinanzas.js), abierto por OT. Antes miraba las OT
// cerradas en Gypi del mes en curso y restaba solo lo cargado a cada OT y un
// 3,2 % fijo: los terceros y los costos de fábrica, que se cargan sin OT,
// quedaban afuera y daba 70 % contra 45 % del mes.
//
// Ahora, para cada mes (sale de estadoResultados → por_ot):
//   - Las OT son las ENTREGADAS en el mes, como en el Estado de Resultados (a
//     precio del Plan o con valor estimado).
//   - A cada OT se le restan sus materiales, con el método del Estado de
//     Resultados, y los costos variables cargados a ella.
//   - Los demás costos variables del mes (terceros, costos de fábrica,
//     impuestos y comisiones… lo marcado como Variable) se reparten entre las
//     OT según lo que entregó cada una.
//   - La mano de obra NO se resta si está marcada como fija (Tadeo, 13/12).
// La suma de todas las OT da exactamente el margen del mes de Finanzas.
// Se muestran los meses ya terminados, como en Finanzas.
import { VARIABLE, comportamientoDe } from "./finanzasComportamiento";
import { INGRESO, equilibrio, partidasReales } from "./finanzasEquilibrio";

const r1 = (n) => Math.round(n * 10) / 10;
const r2 = (n) => Math.round(n * 100) / 100;
const hay = (n) => Math.abs(Number(n) || 0) >= 0.01;

/** Los últimos n meses hasta el de hoy, "AAAA-MM", el más viejo primero. */
export function mesesHasta(hoy, n = 6) {
  const [a, m] = hoy.slice(0, 7).split("-").map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(a, m - 1 - (n - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}

const pctTxt = (n) => `${String(n).replace(".", ",")} %`;
/** Una frase para la tarjeta: de dónde salen los materiales (el método del Estado de Resultados). */
export function textoMetodo({ metodo, pct } = {}) {
  if (metodo === "necesidades") return `Materiales: necesidades del MRP con el precio del mes (sin necesidades, el ${pctTxt(pct)})`;
  if (metodo === "compras") return "Materiales: el promedio de compras, repartido según lo entregado";
  return `Materiales: ${pctTxt(pct)} de lo entregado`;
}

/** El costo de una partida como lo cuenta el equilibrio (los ingresos restan). */
const costoDe = (niif, v) => (INGRESO.has(niif) ? -v : v);

/**
 * El margen de contribución de cada mes del Estado de Resultados, abierto por
 * OT.
 * @param {{ meses: string[], filas: object[], por_ot?: object[], materiales_sin_precio?: { sku: string, ots: string[] }[] }} estado
 * @param {{ marcas?: object, hoy: string }} o marcas = config.comportamiento
 * @returns {{ mes, cerrado, valor, ots, estimadas, venta, otrosPct, sinPrecioArt, peores }[]}
 */
export function margenPorOtDelEstado(estado, { marcas = {}, hoy } = {}) {
  const meses = estado?.meses || [];
  const n = meses.length;
  if (!n) return [];
  const eq = equilibrio(partidasReales(estado), n, marcas).meses;
  const variable = (rubro) => comportamientoDe(rubro, marcas) === VARIABLE;
  const matVariable = variable("CMV_MAT");
  const actual = String(hoy || "").slice(0, 7);
  const porOt = estado?.por_ot || [];
  const sinPrecio = estado?.materiales_sin_precio || [];
  return meses.map((mes, i) => {
    const ots = porOt.filter((o) => hay(o.entregas?.[i])).map((o) => {
      const entregas = Number(o.entregas[i]) || 0;
      const materiales = matVariable ? Number(o.materiales?.[i]) || 0 : 0;
      const propios = (o.costos || []).reduce((s, c) => (c.niif !== "GAN" && variable(c.rubro) ? s + costoDe(c.niif, Number(c.valores?.[i]) || 0) : s), 0);
      return { ot: o.ot, cliente: o.cliente || null, estimada: !!o.estimada, entregas, materiales, propios };
    });
    const entregasMes = eq[i].entregas;
    // Lo variable del mes que no es de ninguna de estas OT: se reparte según lo entregado
    const deLasOt = ots.reduce((s, o) => s + o.materiales + o.propios, 0);
    const otros = eq[i].variables - deLasOt;
    const tasa = hay(entregasMes) ? otros / entregasMes : 0;
    const con = ots.map((o) => {
      const contribucion = o.entregas - o.materiales - o.propios - o.entregas * tasa;
      return { ...o, contribucion, pct: o.entregas > 0 ? r1((contribucion / o.entregas) * 100) : null };
    });
    const venta = con.reduce((s, o) => s + o.entregas, 0);
    const contribucion = con.reduce((s, o) => s + o.contribucion, 0);
    const cerrado = !!actual && mes < actual;
    const codigos = new Set(con.map((o) => String(o.ot)));
    return {
      mes,
      cerrado,
      // Como en Finanzas: el mes en curso todavía no cuenta
      valor: cerrado && hay(venta) ? r1((contribucion / venta) * 100) : null,
      ots: con.filter((o) => !o.estimada).length,
      estimadas: con.filter((o) => o.estimada).length,
      venta: r2(venta),
      otrosPct: hay(entregasMes) ? r1(tasa * 100) : null,
      sinPrecioArt: sinPrecio.filter((a) => (a.ots || []).some((ot) => codigos.has(String(ot)))).length,
      peores: con.filter((o) => o.pct != null).sort((a, b) => a.pct - b.pct).slice(0, 3).map((o) => ({ ot: o.ot, cliente: o.cliente, pct: o.pct, estimada: o.estimada })),
    };
  });
}
