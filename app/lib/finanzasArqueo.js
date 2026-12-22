// app/lib/finanzasArqueo.js — K4 (22/12): contar la plata de una caja y
// compararla con el saldo de Gypi (arqueo). Sin migración.
//
//   - Se anotan los billetes (cuántos hay de cada uno) y, aparte, monedas y
//     otros. El total lo suma Gypi, también en el servidor.
//   - Diferencia = lo contado menos lo que dice Gypi: positiva sobra, negativa
//     falta. Por defecto el arqueo queda anotado y no cambia ningún saldo.
//   - Si se elige ajustar, se crea AJUSTE DE CAJA POSITIVO o NEGATIVO contra
//     Faltantes y Sobrantes de Caja: es una ganancia o una pérdida.
//   - Los arqueos viven en config_sistema (finanzas_arqueos = { arqueos: [...] }).
import { cuentaPorNombre } from "./finanzasBuenasPracticas";

export const CLAVE_ARQUEOS = "finanzas_arqueos";
/** Los que se guardan de cada caja. */
const MAX_POR_CAJA = 60;
const MAX_BILLETES = 100000;

export const BILLETES = {
  ARS: [20000, 10000, 2000, 1000, 500, 200, 100],
  USD: [100, 50, 20, 10, 5, 1],
};
const billetesDe = (moneda) => BILLETES[moneda === "USD" ? "USD" : "ARS"];

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
const txt = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Los arqueos guardados, limpios, del más nuevo al más viejo. */
export function leerArqueos(valor) {
  const lista = Array.isArray(valor?.arqueos) ? valor.arqueos : [];
  return lista.filter((a) => a && typeof a === "object" && a.id && a.cuenta)
    .sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
}

/** Suma uno a la lista (los últimos de cada caja). */
export function guardarArqueos(arqueos = [], nuevo) {
  const por = new Map();
  return {
    arqueos: leerArqueos({ arqueos: [nuevo, ...arqueos.filter((a) => a.id !== nuevo.id)] }).filter((a) => {
      const n = (por.get(a.cuenta) || 0) + 1;
      por.set(a.cuenta, n);
      return n <= MAX_POR_CAJA;
    }),
  };
}

/**
 * Lo contado: billetes por su valor más las monedas y otros.
 * @param {{ billetes?: Record<string, any>, otros?: any }} f
 * @returns {{ total: number, billetes: Record<string, number>, otros: number, errores: string[] }}
 */
export function sumarConteo(f = {}, moneda = "ARS") {
  const errores = [];
  const billetes = {};
  let total = 0;
  for (const valor of billetesDe(moneda)) {
    const n = Number(f.billetes?.[valor] || 0);
    if (!Number.isInteger(n) || n < 0 || n > MAX_BILLETES) {
      errores.push(`Revisá cuántos billetes de ${valor.toLocaleString("es-AR")} hay`);
      continue;
    }
    if (n) billetes[valor] = n;
    total += n * valor;
  }
  const otros = Number(f.otros || 0);
  if (!Number.isFinite(otros) || otros < 0 || otros >= 1e11) errores.push("Revisá las monedas y otros");
  else total += otros;
  return { total: centavos(total), billetes, otros: errores.length ? 0 : centavos(otros), errores };
}

/** Lo contado contra lo que dice Gypi. */
export const diferenciaArqueo = (contado, saldo) => centavos(contado - saldo);

/** Los pases de esa caja que esperan el sí: pueden explicar la diferencia. */
export const pasesSinConfirmar = (pases = [], cuenta) => pases
  .filter((p) => p.estado === "pendiente" && (p.desde === cuenta || p.hacia === cuenta))
  .map((p) => ({ id: p.id, fecha: p.fecha, importe: Number(p.importe) || 0, entra: p.hacia === cuenta }));

/** La cuenta de resultado del ajuste, o null si la empresa no la tiene. */
export const cuentaDelAjuste = (cuentas = []) => cuentaPorNombre(cuentas.filter((c) => c.activa !== false), ["faltantes y sobrantes de caja"]);

/**
 * El ajuste por la diferencia.
 * @returns {{ op?: object, error?: string }}
 */
export function operacionAjuste({ caja, contado, saldo, fecha, tipo_cambio = null, nota = "" }, cuentas = []) {
  const dif = diferenciaArqueo(contado, saldo);
  if (!dif) return { error: "No hay diferencia para ajustar" };
  const cuenta = cuentaDelAjuste(cuentas);
  if (!cuenta) return { error: "Falta la cuenta \"Faltantes y Sobrantes de Caja\" en el plan: agregala en Configuración, o guardá el arqueo sin ajustar" };
  const usd = caja.moneda === "USD";
  const tc = usd ? Number(tipo_cambio) : null;
  if (usd && !(tc > 0)) return { error: "En dólares falta el tipo de cambio" };
  const total = Math.abs(dif);
  const sobra = dif > 0;
  return {
    op: {
      fecha, tipo: sobra ? "AJUSTE DE CAJA POSITIVO" : "AJUSTE DE CAJA NEGATIVO", proveedor_id: null, entidad: null,
      neto: total, iva: 0, otros_impuestos: 0, total, moneda: usd ? "USD" : "ARS", tipo_cambio: tc, total_ars: usd ? centavos(total * tc) : total,
      cuenta_debe: sobra ? caja.cuenta : cuenta, cuenta_haber: sobra ? cuenta : caja.cuenta,
      descripcion: txt([`Arqueo de ${caja.nombre}: ${sobra ? "sobró" : "faltó"} plata al contar`, txt(nota, 300)].filter(Boolean).join(" · "), 500),
      origen: "manual", estado: "confirmada",
    },
  };
}
