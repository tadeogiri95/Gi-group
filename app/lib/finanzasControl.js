// app/lib/finanzasControl.js — Budget, mejora 4 (14/12, pedido de Tadeo:
// "¿cómo puedo estar seguro de que se está contemplando toda la
// información?"). El cuadro 🔎 Control: rubro por rubro (CMV_MAT, GO_ADM…),
// lo real del lapso contra lo presupuestado, marcando lo que está solo en
// uno de los dos; los códigos del presupuesto que Gypi no reconoce; las
// cuentas reales sin renglón (no entran en el resultado); y si las partes
// suman el resultado de cada lado.
import { SECCIONES, SECCIONES_NIIF, niifDe, seccionDe } from "./finanzasResultados";
import { itemsPresupuesto } from "./finanzasPresupuesto";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const INGRESO = new Set(SECCIONES_NIIF.filter((s) => s.ingreso).map((s) => s.id));

/** "GO" + "ADM" → "Administración" (o el código si no tiene nombre). */
function nombreRubro(origen, grupo) {
  return SECCIONES.find((s) => s.id === origen)?.grupos?.[grupo] || `${origen}_${grupo}`;
}

/**
 * @returns {{ rubros: { clave, seccion, nombre, real, ppto, estado }[],
 *   desconocidos: { codigo, concepto, monto }[], sin_linea: { cantidad, total },
 *   resultado_real, suma_real, resultado_ppto, suma_ppto, hay_ppto }}
 * estado: "ambos" | "solo_real" | "solo_ppto". Importes con el signo de la
 * sección (en ingresos + = gana; en costos + = cuesta).
 */
export function controlPresupuesto(estado, renglones) {
  const meses = estado?.meses || [];
  const mapa = new Map();
  const de = (niif, origen, grupo) => {
    const clave = `${niif}_${origen}_${grupo}`;
    if (!mapa.has(clave)) mapa.set(clave, { clave, seccion: niif, rubro: `${origen}_${grupo}`, nombre: nombreRubro(origen, grupo), real: 0, ppto: 0, conReal: false, conPpto: false });
    return mapa.get(clave);
  };
  for (const f of estado?.filas || []) {
    if (f.tipo !== "linea") continue;
    const x = de(f.seccion, f.origen, f.grupo);
    x.real += Number(f.total) || 0;
    x.conReal = true;
  }
  const items = itemsPresupuesto(meses, renglones);
  for (const it of items) {
    const x = de(it.niif, it.origen, it.grupo);
    x.ppto += it.v;
    x.conPpto = true;
  }
  // Los códigos que no van a ninguna sección (no entran en la comparación)
  const enLapso = new Set(meses);
  const desc = new Map();
  for (const r of renglones || []) {
    if (!enLapso.has(r.mes)) continue;
    const ub = seccionDe(r.codigo);
    const niif = ub ? niifDe(ub.seccion.id, ub.grupo) : null;
    if (ub?.seccion.id === "IVA") continue;
    if (niif && SECCIONES_NIIF.some((s) => s.id === niif)) continue;
    const k = `${r.codigo}|${r.concepto || ""}`;
    if (!desc.has(k)) desc.set(k, { codigo: String(r.codigo || ""), concepto: r.concepto || "", monto: 0 });
    desc.get(k).monto += Number(r.monto) || 0;
  }
  const orden = SECCIONES_NIIF.map((s) => s.id);
  const rubros = [...mapa.values()]
    .filter((x) => Math.abs(x.real) >= 0.01 || Math.abs(x.ppto) >= 0.01)
    .map((x) => ({ clave: x.clave, seccion: x.seccion, seccion_nombre: SECCIONES_NIIF.find((s) => s.id === x.seccion)?.nombre || x.seccion, rubro: x.rubro, nombre: x.nombre, real: r2(x.real), ppto: r2(x.ppto), estado: x.conReal && x.conPpto ? "ambos" : x.conReal ? "solo_real" : "solo_ppto" }))
    .sort((a, b) => orden.indexOf(a.seccion) - orden.indexOf(b.seccion) || a.nombre.localeCompare(b.nombre));
  // Las partes suman el resultado (ingresos − costos)
  const resultadoDe = (lista, campo) => r2(lista.reduce((s, x) => s + (INGRESO.has(x.seccion) ? x[campo] : -x[campo]), 0));
  const fila = (id) => (estado?.filas || []).find((f) => f.tipo === "resultado" && f.id === id);
  return {
    rubros,
    desconocidos: [...desc.values()].map((d) => ({ ...d, monto: r2(d.monto) })),
    sin_linea: { cantidad: (estado?.sin_linea || []).length, total: r2((estado?.sin_linea || []).reduce((s, x) => s + (Number(x.total) || 0), 0)) },
    suma_real: resultadoDe(rubros, "real"),
    resultado_real: fila("RDO_NETO") ? r2(fila("RDO_NETO").total) : null,
    suma_ppto: resultadoDe(rubros, "ppto"),
    hay_ppto: items.length > 0,
  };
}
