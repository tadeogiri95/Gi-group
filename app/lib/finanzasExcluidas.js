// app/lib/finanzasExcluidas.js — 14/12 (pedido de Tadeo): cuentas que se
// sacan del Estado de Resultados y, con eso, de todo lo que sale de él
// (Real vs Presupuesto, Equilibrio y márgenes, simulador, PDF y Excel).
// Se guarda en config_sistema "finanzas_resultados".excluidas como claves:
//   c:<código de cuenta>     una cuenta del libro
//   x:<renglón calculado>    p. ej. x:materiales|estimado, x:entregas|plan
//   p:<código>|<concepto>    un renglón del presupuesto (Budget)
// Al excluir una cuenta se excluye también el renglón del presupuesto de su
// misma línea, si ya no queda ninguna otra cuenta de esa línea a la vista.

export const MAX_EXCLUIDAS = 500;
const CLAVE = /^[cxp]:.{1,200}$/s;

/** La clave de un renglón del estado (cuenta o renglón calculado). */
export function claveDeLinea(k, l) {
  return l.cuenta ? `c:${l.cuenta}` : `x:${String(k).split("|").slice(0, 2).join("|")}`;
}

/** La clave de un renglón del presupuesto. */
export const clavePresupuesto = (r) => `p:${r.codigo}|${String(r.concepto || "").trim()}`;

export function validarExcluidas(lista) {
  if (lista == null) return { excluidas: [] };
  if (!Array.isArray(lista)) return { error: "La lista de cuentas excluidas no vino bien" };
  const out = [...new Set(lista.map((x) => String(x ?? "").trim()).filter(Boolean))];
  if (out.some((x) => !CLAVE.test(x))) return { error: "Una cuenta excluida no vino bien" };
  if (out.length > MAX_EXCLUIDAS) return { error: `Se pueden excluir hasta ${MAX_EXCLUIDAS}` };
  return { excluidas: out.sort() };
}

/** Los renglones del presupuesto sin los excluidos. */
export function presupuestoSinExcluidas(renglones, excluidas) {
  const fuera = new Set((excluidas || []).filter((x) => x.startsWith("p:")));
  if (!fuera.size || !renglones) return renglones;
  return renglones.filter((r) => !fuera.has(clavePresupuesto(r)));
}

/** ¿El renglón del presupuesto (código) es de la misma línea que la fila real? */
export const mismaLinea = (codigo, linea) => !!codigo && !!linea && (linea === codigo || linea.startsWith(`${codigo}_`));

/**
 * Prender o apagar una fila real en la lista. Arrastra los renglones del
 * presupuesto de su línea: se excluyen cuando ya no queda ninguna fila real
 * de esa línea; vuelven cuando se vuelve a incluir alguna.
 * filas = [{ clave, linea }] (todas, incluidas y excluidas); ppto = renglones.
 */
export function alternarFila(excluidas, clave, filas, ppto = []) {
  const set = new Set(excluidas);
  const sacar = !set.has(clave);
  if (sacar) set.add(clave); else set.delete(clave);
  const fila = filas.find((f) => f.clave === clave);
  if (fila?.linea) {
    for (const r of ppto) {
      if (!mismaLinea(r.codigo, fila.linea)) continue;
      const k = clavePresupuesto(r);
      const quedan = filas.some((f) => mismaLinea(r.codigo, f.linea) && !set.has(f.clave));
      if (sacar && !quedan) set.add(k);
      if (!sacar) set.delete(k);
    }
  }
  return [...set].sort();
}
