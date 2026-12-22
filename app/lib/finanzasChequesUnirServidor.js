// app/lib/finanzasChequesUnirServidor.js — 22/12 (T4): lee y une los cheques
// cargados dos veces (reglas en finanzasChequesUnir.js). Solo el Dueño.
import { registrarOperaciones } from "./finanzasMotor";
import { sbGetAll, sbPatch } from "./sbHelpers";
import { compensarAjustes, gruposRepetidos, unionesDeCheques } from "./finanzasChequesUnir";

const leer = (sesion, path, maxFilas = 20000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);
const COLUMNAS = "id,fecha,tipo,total,total_ars,cuenta_debe,cuenta_haber,proveedor_id,cliente_id,entidad,descripcion,referencia,origen,origen_id,anulada_at,created_at";
/** Los movimientos que un cheque puede tener en el libro (origen_id "<cheque>:<paso>"). */
const PASOS = ["alta", "debitado", "depositado", "entregado", "rechazado"];

/** Los cheques repetidos con lo que se haría con cada uno. Sin repetidos no lee nada más. */
export async function leerUniones(sesion, cheques) {
  const grupos = gruposRepetidos(cheques);
  if (!grupos.length) return [];
  const e = sesion.empresa_id;
  const lista = grupos.flat();
  const cierres = [...new Set(lista.map((c) => Number(c.op_cierre_id)).filter(Boolean))];
  const suyas = encodeURIComponent(lista.flatMap((c) => PASOS.map((p) => `"${Number(c.id)}:${p}"`)).join(","));
  const [propias, deCierre, ordenes] = await Promise.all([
    leer(sesion, `fin_operaciones?empresa_id=eq.${e}&origen=eq.cheque&anulada_at=is.null&origen_id=in.(${suyas})&select=${COLUMNAS}&order=id.asc`),
    cierres.length ? leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&id=in.(${cierres.join(",")})&select=${COLUMNAS}&order=id.asc`) : [],
    leer(sesion, `fin_ordenes_pago?empresa_id=eq.${e}&estado=neq.anulada&select=id,generado&order=id.asc`),
  ]);
  const ops = [...new Map([...propias, ...deCierre].map((o) => [Number(o.id), o])).values()];
  const uniones = unionesDeCheques(cheques, ops, ordenes);
  const provs = [...new Set(uniones.flatMap((u) => (u.anular || []).map((o) => Number(o.proveedor_id))).filter(Boolean))];
  const ajustes = provs.length
    ? await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&origen=eq.ajuste_saldo&anulada_at=is.null&proveedor_id=in.(${provs.join(",")})&select=${COLUMNAS}&order=id.asc`)
    : [];
  return uniones.map((u) => ({ ...u, ajuste: compensarAjustes(u.anular || [], ajustes) }));
}

/** Lo que ve la pantalla de cada par. */
export const verUnion = ({ queda, sobra, motivo, anular = [], ajuste }) => ({
  id: queda.id, numero: queda.numero, importe: queda.importe, fecha_pago: queda.fecha_pago, estado: queda.estado, clase: queda.clase,
  quien: queda.clase === "propio" ? queda.beneficiario || sobra.beneficiario || "" : queda.entregado_a || sobra.entregado_a || queda.recibido_de || "",
  origenes: [queda.origen, sobra.origen],
  motivo: motivo || null,
  anula: anular.map((o) => ({ id: o.id, fecha: o.fecha, importe: o.total_ars ?? o.total, descripcion: o.descripcion || "" })),
  saldo_ajustado: Boolean(ajuste?.proveedores.length),
});

/**
 * Une los que se pueden. El orden importa: si algo se corta en el medio, el
 * par sigue apareciendo y se puede volver a tocar el botón.
 */
export async function unirCheques(sesion, cheques, { quien = null } = {}) {
  const e = sesion.empresa_id;
  const r = { unidos: 0, anuladas: 0, errores: [] };
  const ahora = new Date().toISOString();
  const cheque = (c, cambios) => sbPatch(`fin_cheques?id=eq.${Number(c.id)}&empresa_id=eq.${e}&estado=eq.${c.estado}`, { ...cambios, updated_at: ahora }, { sesion });
  for (const u of (await leerUniones(sesion, cheques)).filter((x) => !x.motivo)) {
    const { queda, sobra, cierre, anular, ajuste } = u;
    if (ajuste.ops.length) {
      const g = await registrarOperaciones(sesion, ajuste.ops, { quien, avisar: false, suelta: true });
      if (g.error) { r.errores.push(`Cheque ${queda.numero}: ${g.error}`); continue; }
    }
    const [ok] = (await cheque(queda, { op_cierre_id: cierre })) || [];
    if (!ok) { r.errores.push(`Cheque ${queda.numero}: cambió mientras tanto`); continue; }
    for (const o of anular) {
      const filas = await sbPatch(`fin_operaciones?id=eq.${Number(o.id)}&empresa_id=eq.${e}&anulada_at=is.null`, {
        anulada_at: ahora, anulada_por_nombre: `${quien || "Dueño"} (cheque repetido)`.slice(0, 120), updated_at: ahora,
      }, { sesion });
      r.anuladas += filas?.length || 0;
    }
    const nota = `Repetido: era el mismo que el cheque cargado ${queda.origen === "libro" ? "desde el libro" : queda.origen === "listado" ? "por el listado" : "en Gypi"}`;
    // El Id. del banco es único: primero lo suelta la copia y después lo toma el que queda
    await cheque(sobra, { estado: "anulado", id_banco: null, op_alta_id: null, op_cierre_id: null, notas: [sobra.notas, nota].filter(Boolean).join(" · ").slice(-300) });
    const datos = {};
    for (const k of ["id_banco", "banco", "librador", "beneficiario", "recibido_de", "entregado_a", "proveedor_id", "cliente_id", "cuenta_banco", "fecha_emision"]) {
      if (!queda[k] && sobra[k]) datos[k] = sobra[k];
    }
    if (Object.keys(datos).length) await cheque(queda, datos);
    r.unidos++;
  }
  return r;
}
