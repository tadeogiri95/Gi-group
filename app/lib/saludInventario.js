// app/lib/saludInventario.js — 🩺 Salud del inventario (plan de control de
// inventario del 15/12, parte 6). Cinco números, semana a semana, para ver si
// el hábito de cargar y contar se está formando:
//   🧯 negativos         artículos en negativo (foto de la última noche de la semana)
//   📋 consumos con OT   % de los consumos cargados con su OT
//   🎯 exactitud         % de los conteos que coincidieron con Gypi
//   🔢 conteos           artículos contados en la semana
//   👥 quiénes cargan    personas distintas que cargaron movimientos
// Cada uno con su meta y un semáforo (verde, ámbar, rojo).

import { exactitud } from "./conteoStock";
import { PREFIJO_SIN_OT } from "./movimientosStock";

// P3 del manual de gerencia (20/12): revisar cada semana los consumos sin OT,
// por motivo y por persona, con la meta de bajar al 20 % o menos.
export const META_SIN_OT = 20;

/** El motivo de un retiro sin OT, de sus notas ("Sin OT: Mantenimiento · …"). */
export function motivoDeNotas(notas) {
  const t = String(notas || "").trim();
  if (!t.startsWith(PREFIJO_SIN_OT)) return "Sin motivo";
  return t.slice(PREFIJO_SIN_OT.length).split(" · ")[0].trim() || "Sin motivo";
}

const contar = (lista, clave) => {
  const m = new Map();
  for (const x of lista) { const k = clave(x); m.set(k, (m.get(k) || 0) + 1); }
  return [...m].map(([nombre, n]) => ({ nombre, n })).sort((a, b) => b.n - a.n || a.nombre.localeCompare(b.nombre, "es"));
};

/**
 * Los consumos sin OT de una lista (ya de la semana): cuántos, qué % del
 * total de consumos, y por motivo y por persona (de más a menos).
 */
export function detalleSinOt(consumos = []) {
  const sin = consumos.filter((m) => !String(m.ot ?? "").trim());
  const total = consumos.length;
  return {
    total: sin.length,
    pct: total ? Math.round((sin.length / total) * 100) : null,
    por_motivo: contar(sin, (m) => motivoDeNotas(m.notas)),
    por_persona: contar(sin, (m) => String(m.empleado_nombre || "").trim() || "Sin nombre"),
  };
}

export const SEMANAS = 8;

/** Las metas y desde dónde es ámbar. `mas` = más es mejor. */
export const METAS = {
  negativos: { meta: 0, ambar: 20, mas: false, texto: "0 en negativo" },
  con_ot: { meta: 90, ambar: 60, mas: true, texto: "90% o más con OT" },
  exactitud: { meta: 95, ambar: 80, mas: true, texto: "95% o más coinciden" },
  conteos: { meta: 20, ambar: 5, mas: true, texto: "20 o más por semana" },
  personas: { meta: 3, ambar: 2, mas: true, texto: "3 o más personas" },
};

/** verde / ambar / rojo / null (sin dato). */
export function semaforo(clave, valor) {
  const m = METAS[clave];
  if (!m || valor === null || valor === undefined || !Number.isFinite(Number(valor))) return null;
  const v = Number(valor);
  if (m.mas) return v >= m.meta ? "verde" : v >= m.ambar ? "ambar" : "rojo";
  return v <= m.meta ? "verde" : v <= m.ambar ? "ambar" : "rojo";
}

const diaUtc = (f) => new Date(`${f}T12:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);

/** El lunes de la semana de una fecha. */
export function lunesDe(fecha) {
  const d = diaUtc(fecha);
  const dow = (d.getUTCDay() + 6) % 7; // lunes = 0
  d.setUTCDate(d.getUTCDate() - dow);
  return iso(d);
}

/** Las últimas `n` semanas (lunes a domingo), la más vieja primero. */
export function semanasHasta(hoy, n = SEMANAS) {
  const out = [];
  const lunes = diaUtc(lunesDe(hoy));
  for (let i = n - 1; i >= 0; i--) {
    const desde = new Date(lunes);
    desde.setUTCDate(desde.getUTCDate() - 7 * i);
    const hasta = new Date(desde);
    hasta.setUTCDate(hasta.getUTCDate() + 6);
    out.push({ desde: iso(desde), hasta: iso(hasta) > hoy ? hoy : iso(hasta) });
  }
  return out;
}

/** Fecha argentina (YYYY-MM-DD) de un timestamp. */
export const fechaAr = (ts) => (ts ? new Date(new Date(ts).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10) : null);

const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);

/**
 * Los indicadores de cada semana.
 * @param {object} d
 * @param {{ desde, hasta }[]} d.semanas
 * @param {{ fecha, sku }[]} d.negativosFotos filas de stock_fotos con stock < 0
 * @param {object[]} d.movimientos movimientos de Gypi (tipo, ot, empleado_nombre, created_at)
 * @param {object[]} d.conteos conteos_stock (fecha, diferencia)
 */
export function saludPorSemana({ semanas = [], negativosFotos = [], movimientos = [], conteos = [] }) {
  // Negativos: la última foto de cada semana
  const porFecha = new Map();
  for (const f of negativosFotos) {
    const k = String(f.fecha).slice(0, 10);
    porFecha.set(k, (porFecha.get(k) || 0) + 1);
  }
  const fechasFoto = [...new Set(negativosFotos.map((f) => String(f.fecha).slice(0, 10)))].sort();
  return semanas.map((s) => {
    const enSemana = (f) => f && f >= s.desde && f <= s.hasta;
    const ultimaFoto = fechasFoto.filter(enSemana).pop() || null;
    const movs = movimientos.filter((m) => !m.anulado && enSemana(fechaAr(m.created_at)));
    const consumos = movs.filter((m) => m.tipo === "consumo");
    const conOt = consumos.filter((m) => String(m.ot ?? "").trim()).length;
    const ex = exactitud(conteos.filter((c) => enSemana(String(c.fecha || fechaAr(c.created_at)).slice(0, 10))));
    const personas = new Set(movs.map((m) => String(m.empleado_nombre || "").trim()).filter(Boolean));
    return {
      ...s,
      negativos: ultimaFoto ? porFecha.get(ultimaFoto) : null,
      foto: ultimaFoto,
      movimientos: movs.length,
      consumos: consumos.length,
      con_ot: pct(conOt, consumos.length),
      conteos: ex.conteos,
      exactitud: ex.pct,
      personas: personas.size,
      sin_ot: detalleSinOt(consumos),
    };
  });
}

/**
 * Lo de hoy: quién carga (últimos 30 días), días sin cargar y sin contar, y
 * los consumos sin OT de los últimos 7 días.
 * @param {object} d
 * @param {object[]} d.movimientos de los últimos 30 días o más
 * @param {object[]} d.conteos
 * @param {string} d.hoy
 */
export function saludHoy({ movimientos = [], conteos = [], hoy }) {
  const dias = (f) => (f ? Math.round((diaUtc(hoy) - diaUtc(f)) / 86400000) : null);
  const ultimoMov = movimientos.filter((m) => !m.anulado).map((m) => fechaAr(m.created_at)).filter(Boolean).sort().pop() || null;
  const ultimoConteo = conteos.map((c) => String(c.fecha || fechaAr(c.created_at) || "").slice(0, 10)).filter(Boolean).sort().pop() || null;
  const hace30 = iso(new Date(diaUtc(hoy).getTime() - 30 * 86400000));
  const hace7 = iso(new Date(diaUtc(hoy).getTime() - 6 * 86400000));
  const sinOt7 = movimientos.filter((m) => !m.anulado && m.tipo === "consumo" && !String(m.ot ?? "").trim() && (fechaAr(m.created_at) || "") >= hace7).length;
  const quien = new Map();
  for (const m of movimientos) {
    const f = fechaAr(m.created_at);
    const n = String(m.empleado_nombre || "").trim();
    if (m.anulado || !n || !f || f < hace30) continue;
    quien.set(n, (quien.get(n) || 0) + 1);
  }
  return {
    ultimo_movimiento: ultimoMov,
    dias_sin_cargar: dias(ultimoMov),
    ultimo_conteo: ultimoConteo,
    dias_sin_contar: dias(ultimoConteo),
    sin_ot_7d: sinOt7,
    quienes: [...quien].map(([nombre, movimientos]) => ({ nombre, movimientos })).sort((a, b) => b.movimientos - a.movimientos || a.nombre.localeCompare(b.nombre, "es")),
  };
}

/** Lo más importante para mejorar, dicho simple (hasta 3). */
export function consejos(semana, hoy) {
  const out = [];
  if (!semana) return out;
  if (hoy?.dias_sin_contar === null || hoy?.dias_sin_contar >= 7) out.push("🔢 Esta semana no se contó stock: contá los 5 primeros de \"Para contar hoy\" (toma 5 minutos).");
  if (semana.con_ot !== null && semana.con_ot < METAS.con_ot.meta) out.push(`📋 Solo ${semana.con_ot}% de los consumos tienen OT: al retirar, elegí la ⭐ OT sugerida.`);
  if (semana.negativos > 0) out.push(`🧯 Hay ${semana.negativos} artículos en negativo: arreglalos de a poco desde esta misma pantalla.`);
  if (hoy?.dias_sin_cargar !== null && hoy?.dias_sin_cargar >= 3) out.push(`📥 Hace ${hoy.dias_sin_cargar} días que nadie carga movimientos en Gypi.`);
  if (semana.personas !== null && semana.personas < 2) out.push("👥 Carga una sola persona: que el que retira lo registre desde el celular.");
  return out.slice(0, 3);
}
