// app/lib/finanzasPlazosCuadre.js — T6 (22/12): ¿la cuenta de plazo fijo de
// Gypi es igual a lo que la planilla del banco dice que está depositado? Y si
// no, qué certificados explican la diferencia. Sin migración.
//
// Se mira certificado por certificado: un plazo invertido tiene que valer lo
// depositado; uno que ya volvió, cero. El libro a veces cruza los números de
// certificado entre plazos (uno queda de más y otro de menos por lo mismo):
// esos se compensan y no son una diferencia, así que van aparte.
import { certificadoDeOp, estadoDePlazos } from "./finanzasPlazosFijos";

/** Hasta $1 de diferencia es redondeo. */
const TOLERANCIA = 1;
const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100 || 0;
const suma = (lista, de) => centavos(lista.reduce((t, x) => t + de(x), 0));

/** El primer grupo de hasta `max` partidas que suman cero, o null. */
function grupoEnCero(partidas, max) {
  const cent = partidas.map((p) => Math.round(p.dif * 100));
  const buscar = (desde, faltan, total, elegidas) => {
    for (let i = desde; i < cent.length; i++) {
      if (faltan === 1) {
        if (total + cent[i] === 0) return [...elegidas, i];
        continue;
      }
      const r = buscar(i + 1, faltan - 1, total + cent[i], [...elegidas, i]);
      if (r) return r;
    }
    return null;
  };
  for (let n = 2; n <= max; n++) {
    const r = buscar(0, n, 0, []);
    if (r) return new Set(r);
  }
  return null;
}

/** Separa las partidas que se compensan entre sí (números de certificado cruzados). */
export function separarCruzadas(partidas = []) {
  let quedan = partidas;
  const cruzadas = [];
  while (quedan.length > 1) {
    // Con muchas partidas solo se buscan pares y tríos (los grupos crecen muy rápido)
    const grupo = grupoEnCero(quedan, quedan.length <= 25 ? 4 : quedan.length <= 100 ? 3 : 2);
    if (!grupo) break;
    cruzadas.push(...quedan.filter((_, i) => grupo.has(i)));
    quedan = quedan.filter((_, i) => !grupo.has(i));
  }
  return { quedan, cruzadas };
}

function motivoDe({ plazo, invertido, ops }) {
  if (!plazo) return ops.some((o) => o.mov < 0) ? "no_cero" : "no_planilla";
  if (!ops.length) return "falta";
  return invertido ? "otro_importe" : "no_cero";
}

/**
 * Una cuenta de plazo fijo en pesos contra la planilla del banco.
 * @param {{ principal?: string (la cuenta de los plazos guardados sin cuenta), cuenta: string, guardados: object[], ops: object[], hoy: string, cuentasInteres?: string[], cuentasPf?: string[] }} datos
 *   ops: todas las operaciones vivas de los plazos fijos.
 * @returns {{ cuenta: string, saldo: number, planilla: number, invertidos: number, importado: string|null, dif: number, cuadra: boolean, partidas: object[], cruzadas: object[] }}
 *   dif = Gypi menos planilla. Cada partida: { certificado, dif, motivo, op? }, con motivo
 *   "falta" (en la planilla y no en Gypi), "no_planilla" (invertido en Gypi y no en la planilla),
 *   "otro_importe", "no_cero" (ya volvió y no quedó en cero) o "sin_numero" (op).
 */
export function cuadreDeCuenta({ cuenta, guardados = [], ops = [], hoy, cuentasInteres = [], cuentasPf = [cuenta], principal = cuenta }) {
  const plazos = guardados.filter((p) => p.moneda !== "USD" && (p.cuenta_pf || principal) === cuenta);
  const estado = estadoDePlazos(guardados, ops, cuentasPf, { cuentasInteres });
  // Las que se reconocen sin el número en el texto (por importe y fecha)
  const porOp = new Map();
  for (const [cert, e] of estado) for (const o of [e.c, e.r, e.i]) if (o) porOp.set(o.id, cert);
  const deCuenta = ops
    .filter((o) => !o.anulada_at && (o.cuenta_debe === cuenta) !== (o.cuenta_haber === cuenta))
    .map((o) => ({ ...o, mov: centavos(o.cuenta_debe === cuenta ? o.total : -o.total) }));
  const porCert = new Map();
  const sueltas = [];
  for (const o of deCuenta) {
    const cert = porOp.get(o.id) || certificadoDeOp(o);
    if (cert) porCert.set(cert, [...(porCert.get(cert) || []), o]);
    else sueltas.push(o);
  }
  // Invertido: el capital todavía no volvió (o ni se cargó en Gypi y no venció)
  const invertido = (p) => { const e = estado.get(p.certificado); return e?.c ? !e.r : p.vencimiento > hoy; };
  const partidas = plazos.map((p) => {
    const suyas = porCert.get(p.certificado) || [];
    porCert.delete(p.certificado);
    const vive = invertido(p);
    return { certificado: p.certificado, vencimiento: p.vencimiento, dif: centavos(suma(suyas, (o) => o.mov) - (vive ? p.depositado : 0)), motivo: motivoDe({ plazo: p, invertido: vive, ops: suyas }) };
  });
  for (const [certificado, suyas] of porCert) partidas.push({ certificado, vencimiento: null, dif: suma(suyas, (o) => o.mov), motivo: motivoDe({ ops: suyas }) });
  for (const o of sueltas) partidas.push({ certificado: null, vencimiento: null, dif: o.mov, motivo: "sin_numero", op: { id: o.id, fecha: o.fecha, descripcion: o.descripcion || o.tipo || "" } });

  const vivos = plazos.filter(invertido);
  const saldo = suma(deCuenta, (o) => o.mov);
  const planilla = suma(vivos, (p) => p.depositado);
  const dif = centavos(saldo - planilla);
  const cuadra = Math.abs(dif) < TOLERANCIA;
  const { quedan, cruzadas } = separarCruzadas(partidas.filter((x) => x.dif));
  // Los centavos no se listan: no hay nada para hacer con ellos
  const grandes = quedan.filter((x) => Math.abs(x.dif) >= TOLERANCIA).sort((a, b) => Math.abs(b.dif) - Math.abs(a.dif));
  return {
    cuenta, saldo, planilla, invertidos: vivos.length,
    importado: plazos.map((p) => p.importado).filter(Boolean).sort().pop() || null,
    dif, cuadra,
    partidas: cuadra ? [] : grandes,
    cruzadas: cuadra ? [...cruzadas, ...grandes] : cruzadas,
  };
}

/** Todas las cuentas de plazo fijo en pesos que tienen saldo o plazos en la planilla. */
export function cuadrePlazos({ tesoreria = [], ...datos }) {
  const cuentas = tesoreria.filter((t) => t.tipo === "plazo_fijo" && t.moneda !== "USD");
  return cuentas
    .map((t) => ({ nombre: t.nombre, ...cuadreDeCuenta({ ...datos, cuenta: t.cuenta, principal: cuentas[0].cuenta }) }))
    .filter((c) => c.importado || Math.abs(c.saldo) >= TOLERANCIA);
}
