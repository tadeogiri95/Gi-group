// app/lib/saludPlanillaMrp.js — ¿Anda bien el vínculo con la planilla MRP?
// (30/11, B5 del análisis "MRP y Gypi"). Un tablero corto en Materiales →
// Stock para la oficina: si el script de la planilla sigue trayendo los
// movimientos, cuántos esperan la próxima vuelta, cuántos retiros del mes van
// sin OT, cuántos ingresos no tienen precio y cuántos movimientos quedaron con
// un artículo que la planilla ya no tiene (la planilla no los suma) y si
// Gypi pudo leer la hoja de necesidades por OT (30/11).
// Todo se calcula con lo que Gypi ya guarda; no toca la planilla.
import { PREFIJO_SIN_OT } from "./movimientosStock";

/** Más de estas horas sin que el script pida movimientos (corre cada hora) = algo anda mal. */
export const HORAS_SCRIPT_ATRASADO = 3;
/** Días para atrás que se miran los ingresos sin precio y los artículos que faltan. */
export const DIAS_REVISAR = 60;
/** Por encima de esta parte de retiros sin OT en el mes, aviso. */
export const TOPE_SIN_OT = 0.1;

/** Hasta qué movimiento ya tiene la planilla: la lectura más nueva del script. null si nunca leyó. */
export function hastaPlanilla(planilla) {
  const lecturas = Array.isArray(planilla?.lecturas) ? planilla.lecturas : [];
  let mejor = null;
  for (const l of lecturas) {
    const h = Number(l?.hasta);
    if (Number.isFinite(h) && (mejor === null || h > mejor)) mejor = h;
  }
  return mejor;
}

/** "hace 5 min", "hace 3 h", "hace 2 días". */
export function haceCuanto(iso, ahora = Date.now()) {
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return "";
  const min = Math.max(0, Math.round((ahora - t) / 60000));
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} días`;
}

/** Primer día del mes (en Argentina) como momento ISO, para filtrar por created_at. */
export function inicioDelMes(ahora = new Date()) {
  const ar = new Date(ahora.getTime() - 3 * 3600 * 1000);
  return new Date(Date.UTC(ar.getUTCFullYear(), ar.getUTCMonth(), 1, 3)).toISOString();
}

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/**
 * Los chequeos del vínculo, cada uno con su estado.
 * @param {object} d
 * @param {object|null} d.planilla config_sistema stock_planilla_clave ({ hash, ultima_lectura, lecturas })
 * @param {number} d.pendientes movimientos cargados después de lo último que trajo el script
 * @param {{ ot?: string|null, notas?: string|null }[]} d.consumosMes retiros del mes (sin anular)
 * @param {number} d.ingresosSinPrecio ingresos de los últimos DIAS_REVISAR días sin precio
 * @param {{ sku: string, nombre?: string|null }[]} d.movimientosRecientes movimientos de los últimos DIAS_REVISAR días
 * @param {Set<string>|null} d.skusActivos SKU activos en el stock (null = todavía no se sabe)
 * @param {{ at?: string, ok_at?: string|null, renglones?: number|null, aviso?: string|null }|null} [d.necesidades] cómo salió la última lectura de la hoja de necesidades (estadoNecesidades de syncStock.js); null = sin link o sin leer todavía
 * @returns {{ id: string, estado: "ok"|"aviso"|"mal", texto: string, detalle?: string }[]}
 */
export function chequeosVinculo({ planilla, pendientes = 0, consumosMes = [], ingresosSinPrecio = 0, movimientosRecientes = [], skusActivos = null, necesidades = null }, ahora = Date.now()) {
  const res = [];

  // 1. El script de la planilla
  if (!planilla?.hash) {
    res.push({ id: "script", estado: "mal", texto: "La planilla MRP no está conectada: lo cargado en Gypi no le llega.", detalle: "Conectala en Más → Planillas conectadas → Pasar a la planilla MRP." });
  } else if (!planilla.ultima_lectura) {
    res.push({ id: "script", estado: "aviso", texto: "La planilla todavía no pidió movimientos.", detalle: "En la planilla: Extensiones → Apps Script → ejecutá instalarGypi." });
  } else {
    const horas = (ahora - Date.parse(planilla.ultima_lectura)) / 3600000;
    if (!(horas <= HORAS_SCRIPT_ATRASADO)) {
      res.push({
        id: "script", estado: "mal",
        texto: `La planilla no trae movimientos desde ${haceCuanto(planilla.ultima_lectura, ahora)} (tendría que ser cada hora).`,
        detalle: "En la planilla: Extensiones → Apps Script → Ejecuciones. Si dice que falta traerMovimientosGypi, generá el código de nuevo, pegalo y ejecutá instalarGypi.",
      });
    } else {
      res.push({ id: "script", estado: "ok", texto: `La planilla trajo movimientos ${haceCuanto(planilla.ultima_lectura, ahora)}.` });
    }
  }

  // 2. Lo que espera la próxima vuelta
  const scriptMal = res[0].estado !== "ok";
  if (pendientes > 0) {
    res.push({
      id: "pendientes", estado: scriptMal ? "aviso" : "ok",
      texto: scriptMal
        ? `${plural(pendientes, "movimiento cargado en Gypi todavía no llegó", "movimientos cargados en Gypi todavía no llegaron")} a la planilla.`
        : `${plural(pendientes, "movimiento espera", "movimientos esperan")} la próxima vuelta del script.`,
    });
  }

  // 3. Retiros del mes sin OT
  const total = consumosMes.length;
  if (total > 0) {
    const sinOt = consumosMes.filter((m) => !String(m?.ot ?? "").trim());
    const sinMotivo = sinOt.filter((m) => !String(m?.notas ?? "").startsWith(PREFIJO_SIN_OT)).length;
    const parte = sinOt.length / total;
    res.push({
      id: "sin_ot", estado: sinOt.length && parte > TOPE_SIN_OT ? "aviso" : "ok",
      texto: sinOt.length
        ? `De ${plural(total, "retiro", "retiros")} de este mes, ${sinOt.length} sin OT (${Math.round(parte * 100)} %)${sinMotivo ? `, ${sinMotivo} sin motivo` : ""}.`
        : total === 1 ? "El retiro de este mes tiene su OT." : `Los ${total} retiros de este mes tienen su OT.`,
      detalle: sinOt.length && parte > TOPE_SIN_OT ? "Sin la OT, el material no suma al costo de la obra y la planilla estima el consumo por fechas. Se corrige en Materiales → Movimientos (Corregir)." : undefined,
    });
  }

  // 4. Ingresos sin precio
  if (ingresosSinPrecio > 0) {
    res.push({
      id: "sin_precio", estado: "aviso",
      texto: `${plural(ingresosSinPrecio, "ingreso", "ingresos")} de los últimos ${DIAS_REVISAR} días sin precio.`,
      detalle: "Sin precio, el costo de materiales de la OT y el inventario valorizado usan uno viejo. Se completa en Materiales → Movimientos (Corregir) o cargando la factura.",
    });
  }

  // 5. Movimientos con un artículo que la planilla ya no tiene
  if (skusActivos && skusActivos.size) {
    const faltan = new Map();
    for (const m of movimientosRecientes) {
      const sku = String(m?.sku ?? "");
      if (!sku || skusActivos.has(sku)) continue;
      const f = faltan.get(sku) || { nombre: m.nombre || sku, n: 0 };
      f.n++;
      faltan.set(sku, f);
    }
    if (faltan.size) {
      const n = [...faltan.values()].reduce((s, f) => s + f.n, 0);
      const nombres = [...faltan.values()].slice(0, 5).map((f) => f.nombre).join(", ");
      res.push({
        id: "sku", estado: "mal",
        texto: `${plural(n, "movimiento", "movimientos")} de los últimos ${DIAS_REVISAR} días con ${plural(faltan.size, "artículo que la planilla ya no tiene", "artículos que la planilla ya no tiene")}: la planilla no los suma.`,
        detalle: `Puede que le hayan cambiado el código en la planilla. ${nombres}${faltan.size > 5 ? "…" : ""}`,
      });
    }
  }

  // 6. E1 (auditoría 04/12): lo cargado a mano que repite lo que mandó Gypi
  const rep = chequeoRepetidos(planilla);
  if (rep) res.push(rep);

  // 7. La hoja de necesidades por OT (lo que muestra el Tablero de producción)
  const nec = chequeoNecesidades(necesidades, ahora);
  if (nec) res.push(nec);

  return res;
}

/**
 * Renglones del libro MRP cargados a mano que repiten uno de Gypi (mismo
 * artículo, OT, día y cantidad). Lo cuenta el script de la planilla en cada
 * vuelta; null si el script todavía es uno viejo que no lo cuenta.
 */
export function chequeoRepetidos(planilla) {
  const n = planilla?.repetidos;
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return null;
  if (!Number(n)) return { id: "repetidos", estado: "ok", texto: "Nada de lo cargado a mano en la planilla repite lo que manda Gypi." };
  return {
    id: "repetidos", estado: "aviso",
    texto: `${plural(Number(n), "renglón cargado a mano en la planilla repite", "renglones cargados a mano en la planilla repiten")} lo que ya mandó Gypi: el stock lo cuenta dos veces.`,
    detalle: "Están en la hoja GYPI REPETIDOS de la planilla, con un link a cada fila: borrá el renglón cargado a mano (lo de Gypi ya cuenta). Para que no vuelva a pasar: retiros, devoluciones, placas, recepciones de OC y facturas se cargan solo en Gypi; a mano, solo lo que Gypi no maneja.",
  };
}

/** El chequeo de la hoja de necesidades; null si no hay link o todavía no se leyó con este control. */
export function chequeoNecesidades(necesidades, ahora = Date.now()) {
  if (!necesidades?.at) return null;
  if (necesidades.aviso) {
    return {
      id: "necesidades", estado: "mal",
      texto: "Gypi no pudo leer la hoja de necesidades por OT: el Tablero de producción no muestra las necesidades nuevas.",
      detalle: `${necesidades.aviso} ${necesidades.ok_at ? `Las que se ven son de la última lectura buena, ${haceCuanto(necesidades.ok_at, ahora)}.` : "Todavía no hubo una lectura buena."} Después de arreglarlo, tocá Sincronizar.`,
    };
  }
  const n = Number(necesidades.renglones) || 0;
  return { id: "necesidades", estado: "ok", texto: `Necesidades por OT leídas ${haceCuanto(necesidades.ok_at || necesidades.at, ahora)} (${plural(n, "renglón", "renglones")}).` };
}

/** Resumen para la fila cerrada: el peor estado y cuántos para revisar. */
export function resumenVinculo(chequeos) {
  const revisar = chequeos.filter((c) => c.estado !== "ok").length;
  const peor = chequeos.some((c) => c.estado === "mal") ? "mal" : revisar ? "aviso" : "ok";
  return { peor, revisar };
}
