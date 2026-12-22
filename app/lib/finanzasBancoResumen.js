// app/lib/finanzasBancoResumen.js — T7 (22/12): Finanzas → Tesorería → Banco.
// Todo lo del banco en un solo lugar: el saldo de cada cuenta contra el
// extracto, los avisos de cheques y plazos fijos y hasta qué día está subido
// el extracto. Acá, las reglas: qué bancos se muestran y qué hay que hacer.
import { movimientoEnCuenta } from "./finanzasBanco";
import { plata } from "./finanzasOperaciones";
import { revisarGuardados } from "./finanzasSaldoDiario";

/** Un banco sin saldo y sin movimientos en estos días no se muestra. */
const DIAS_EN_USO = 60;
/** Con más días que estos sin subir el extracto, se avisa. */
export const DIAS_EXTRACTO = 7;

const fechaCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");
const dias = (a, b) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86400000);
const plural = (n, uno, varios) => (n === 1 ? uno : varios.replace("N", String(n)));

/**
 * Cada banco en uso, con su saldo y su control.
 * @param {{ tesoreria: object[], operaciones: object[], cargas: { cuenta: string, hasta: string|null }[], saldos: object|null, hoy: string }} datos
 * @returns {{ cuenta, nombre, moneda, saldo, hasta: string|null, atrasado: boolean, control: null | { hasta, dif, igual_hasta } }[]}
 */
export function resumenBancos({ tesoreria = [], operaciones = [], cargas = [], saldos = null, hoy }) {
  return tesoreria.filter((t) => t.tipo === "banco" && t.activa !== false).map((t) => {
    const usd = t.moneda === "USD";
    const suyas = operaciones.filter((o) => o.cuenta_debe === t.cuenta || o.cuenta_haber === t.cuenta);
    const saldo = Math.round(suyas.reduce((s, o) => s + movimientoEnCuenta(o, t.cuenta, usd), 0) * 100) / 100 || 0;
    const ultimo = suyas.reduce((m, o) => (o.fecha > m ? o.fecha : m), "");
    const enUso = Boolean(ultimo) && dias(hoy, ultimo) <= DIAS_EN_USO;
    // El banco a veces trae renglones con fecha de mañana: cuenta hasta hoy
    const hasta = cargas.filter((c) => c.cuenta === t.cuenta && c.hasta).map((c) => (c.hasta > hoy ? hoy : c.hasta)).sort().pop() || null;
    const c = revisarGuardados(saldos?.[t.cuenta], suyas, t.cuenta, usd);
    return {
      cuenta: t.cuenta, nombre: t.nombre, moneda: usd ? "USD" : "ARS", tipo: "banco", saldo, hasta, en_uso: enUso,
      atrasado: enUso && !usd && (!hasta || dias(hoy, hasta) > DIAS_EXTRACTO),
      control: c ? { hasta: c.hasta, dif: c.dif, igual_hasta: c.igual_hasta } : null,
    };
  }).filter((b) => b.en_uso || Math.abs(b.saldo) >= 0.01);
}

/**
 * Lo que hay para arreglar del banco, en el orden en que conviene hacerlo:
 * primero el extracto (muchas cosas se completan solas con él), después los
 * repetidos y al final lo que ajusta saldos.
 * @param {{ bancos?: object[], cheques?: object|null, plazos?: object|null, hoy: string }} datos lo que responden /api/finanzas/banco?resumen, /cheques y /plazos-fijos
 * @returns {{ id: string, tono: "rojo"|"ambar", texto: string, ir: "extracto"|"movimientos"|"cheques"|"plazos", cuenta?: string }[]}
 */
export function avisosDelBanco({ bancos = [], cheques = null, plazos = null, hoy }) {
  const out = [];
  const poner = (id, tono, ir, texto, mas = {}) => out.push({ id, tono, ir, texto, ...mas });
  for (const b of bancos) {
    if (b.atrasado) poner(`extracto:${b.cuenta}`, "ambar", "extracto", b.hasta ? `${b.nombre}: el extracto llega al ${fechaCorta(b.hasta)}. Subí el nuevo` : `${b.nombre}: todavía no subiste ningún extracto`, { cuenta: b.cuenta });
    if (b.control && Math.abs(b.control.dif) >= 0.01) {
      poner(`saldo:${b.cuenta}`, "rojo", "movimientos", `${b.nombre}: el saldo no coincide con el banco al ${fechaCorta(b.control.hasta)} (${plata(Math.abs(b.control.dif), b.moneda)} de ${b.control.dif > 0 ? "más" : "menos"} en Gypi)`, { cuenta: b.cuenta });
    }
  }
  const n = (lista) => lista?.length || 0;
  if (n(cheques?.duplicados)) poner("cheques_dobles", "rojo", "cheques", plural(n(cheques.duplicados), "1 cheque está cargado dos veces: unirlo", "N cheques están cargados dos veces: unirlos"));
  if (n(cheques?.repetidos)) poner("cheques_repetidos", "rojo", "cheques", plural(n(cheques.repetidos), "1 cheque tiene el débito o el depósito dos veces: anular el repetido", "N cheques tienen el débito o el depósito dos veces: anular los repetidos"));
  if (n(cheques?.sin_pago)) poner("cheques_sin_pago", "ambar", "cheques", plural(n(cheques.sin_pago), "1 e-cheq no tiene cargado el pago al proveedor: registrarlo", "N e-cheq no tienen cargado el pago al proveedor: registrarlos"));
  if (Math.abs(cheques?.cuenta_echeq?.diferencia || 0) >= 0.01) poner("cuenta_echeq", "ambar", "cheques", `La cuenta E-cheq a pagar no coincide con los e-cheq por debitar (${plata(Math.abs(cheques.cuenta_echeq.diferencia), "ARS")}): ajustarla`);
  const cumplidos = (cheques?.cheques || []).filter((c) => c.clase === "propio" && c.estado === "pendiente" && c.fecha_pago < hoy).length;
  if (cumplidos) poner("cheques_cumplidos", "ambar", "cheques", plural(cumplidos, "1 cheque tuyo ya pasó su fecha y sigue por debitar", "N cheques tuyos ya pasaron su fecha y siguen por debitar"));
  if (n(plazos?.repetidos)) poner("plazos_repetidos", "rojo", "plazos", plural(n(plazos.repetidos), "1 operación de plazo fijo está dos veces: anular la repetida", "N operaciones de plazos fijos están dos veces: anular las repetidas"));
  if (n(plazos?.dentro)) poner("plazos_interes", "ambar", "plazos", plural(n(plazos.dentro), "1 interés quedó dentro del plazo fijo: pasarlo a Intereses Ganados", "N intereses quedaron dentro del plazo fijo: pasarlos a Intereses Ganados"));
  if (n(plazos?.pendientes)) poner("plazos_vencidos", "ambar", "plazos", plural(n(plazos.pendientes), "1 plazo fijo venció: registrar que volvió al banco", "N plazos fijos vencieron: registrar que volvieron al banco"));
  for (const c of plazos?.cuadre || []) {
    if (!c.cuadra && c.importado) poner(`cuadre:${c.cuenta}`, "rojo", "plazos", `${c.nombre} no cuadra con la planilla del banco (${plata(Math.abs(c.dif), "ARS")} de ${c.dif > 0 ? "más" : "menos"} en Gypi)`);
  }
  return out;
}
