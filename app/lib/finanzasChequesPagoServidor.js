// app/lib/finanzasChequesPagoServidor.js — 22/12: lee y registra el pago al
// proveedor de los e-cheq que no lo tienen (reglas en finanzasChequesPago.js).
import { registrarOperaciones } from "./finanzasMotor";
import { sbGetAll, sbPatch } from "./sbHelpers";
import { cuentasCheques, operacionAlta } from "./finanzasCheques";
import { chequesSinPago, compensarPago, origenCompensacion } from "./finanzasChequesPago";

const leer = (sesion, path, maxFilas = 20000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);

/** Los ajustes de saldo vivos de esos proveedores. */
export async function ajustesDe(sesion, proveedores) {
  const ids = [...new Set(proveedores.map(Number).filter(Boolean))];
  if (!ids.length) return [];
  return leer(sesion, `fin_operaciones?empresa_id=eq.${sesion.empresa_id}&origen=eq.ajuste_saldo&anulada_at=is.null&proveedor_id=in.(${ids.join(",")})&select=id,fecha,tipo,entidad,cuenta_debe,cuenta_haber,proveedor_id,origen,origen_id,anulada_at,created_at&order=id.asc`);
}

/** Los e-cheq sin pago, con el pago que se registraría y su compensación. */
export async function leerSinPago(sesion, ctx, { elegidos = null } = {}) {
  const e = sesion.empresa_id;
  const c = cuentasCheques(ctx.cuentas);
  if (!c.proveedores || !c.diferidos) return [];
  const cheques = await leer(sesion, `fin_cheques?empresa_id=eq.${e}&clase=eq.propio&select=*&order=id.asc`);
  if (!cheques.some((x) => !x.op_alta_id && ["pendiente", "debitado"].includes(x.estado))) return [];
  const cierres = [...new Set(cheques.filter((x) => x.estado === "debitado" && !x.op_alta_id).map((x) => Number(x.op_cierre_id)).filter(Boolean))];
  const [pagosLibro, ordenes, directos] = await Promise.all([
    leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&cuenta_debe=eq.${c.proveedores}&cuenta_haber=eq.${c.diferidos}&origen=neq.cheque&select=id,total,total_ars&order=id.asc`),
    leer(sesion, `fin_ordenes_pago?empresa_id=eq.${e}&estado=eq.pagada&select=id,estado,proveedor_id,formas,pagada_at,pagada_fecha&order=id.asc`),
    cierres.length ? leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&id=in.(${cierres.join(",")})&cuenta_debe=neq.${c.diferidos}&select=id&order=id.asc`) : [],
  ]);
  let filas = chequesSinPago(cheques, { pagosLibro, pagadosDirecto: new Set(directos.map((o) => Number(o.id))), ordenes, proveedores: ctx.proveedores });
  if (elegidos) {
    filas = filas.filter((f) => elegidos.has(Number(f.cheque.id)))
      .map((f) => ({ ...f, proveedor_id: f.cheque.proveedor_id ? f.proveedor_id : elegidos.get(Number(f.cheque.id)) || f.proveedor_id }));
  }
  const ajustes = await ajustesDe(sesion, filas.map((f) => f.proveedor_id));
  return filas.map((f) => {
    if (!f.proveedor_id) return f;
    const { op } = operacionAlta({ ...f.cheque, proveedor_id: f.proveedor_id }, ctx.cuentas, f.fecha);
    return { ...f, op, ajuste: compensarPago(op, { chequeId: f.cheque.id, desde: f.desde }, ajustes) };
  });
}

/** Lo que ve la pantalla de cada uno. */
export const verSinPago = ({ cheque, proveedor_id, fecha, ajuste }) => ({
  id: cheque.id, numero: cheque.numero, importe: cheque.importe, fecha_pago: cheque.fecha_pago, estado: cheque.estado,
  beneficiario: cheque.beneficiario || "", proveedor_id, fecha, saldo_ajustado: Boolean(ajuste),
});

/**
 * Registra el pago de los elegidos. El pago y su compensación se guardan
 * juntos: o entran los dos o ninguno.
 * @param {{ id: number, proveedor_id?: number }[]} items
 */
export async function registrarPagos(sesion, ctx, items, { quien = null } = {}) {
  const e = sesion.empresa_id;
  const validos = new Set(ctx.proveedores.map((p) => Number(p.id)));
  const elegidos = new Map(items.map((i) => [Number(i?.id), validos.has(Number(i?.proveedor_id)) ? Number(i.proveedor_id) : null]));
  const r = { registrados: 0, compensados: 0, errores: [] };
  for (const { cheque, op, ajuste, proveedor_id } of await leerSinPago(sesion, ctx, { elegidos })) {
    const nombre = `Cheque ${cheque.numero || cheque.id}`;
    if (!op) { r.errores.push(`${nombre}: elegí el proveedor`); continue; }
    try {
      // Si la vez anterior se cortó después de guardar el pago, solo falta ligarlo
      let [pago] = await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&origen=eq.cheque&origen_id=eq.${Number(cheque.id)}:alta&anulada_at=is.null&select=id,proveedor_id&order=id.asc`);
      if (!pago) {
        const g = await registrarOperaciones(sesion, [op, ajuste], { quien, avisar: false });
        if (g.error) { r.errores.push(`${nombre}: ${g.error}`); continue; }
        pago = g.filas.find((f) => f.origen === "cheque");
        if (ajuste) r.compensados++;
      }
      await sbPatch(`fin_cheques?id=eq.${Number(cheque.id)}&empresa_id=eq.${e}&op_alta_id=is.null`, {
        op_alta_id: pago.id, proveedor_id: pago.proveedor_id || proveedor_id, updated_at: new Date().toISOString(),
      }, { sesion });
      r.registrados++;
    } catch (err) {
      console.error("[cheques sin pago]", err?.message);
      r.errores.push(`${nombre}: no se pudo registrar. Actualizá la pantalla y probá de nuevo.`);
    }
  }
  return r;
}

/**
 * El pago de un cheque se anula (o vuelve a valer): su compensación también,
 * si la tiene. Si no, el saldo del proveedor quedaría corrido.
 */
export async function moverCompensacion(sesion, ch, { anular = true, quien = null } = {}) {
  if (!ch?.proveedor_id) return;
  const ahora = new Date().toISOString();
  await sbPatch(`fin_operaciones?empresa_id=eq.${sesion.empresa_id}&origen=eq.ajuste_saldo&origen_id=eq.${origenCompensacion(ch.proveedor_id, ch.id)}&anulada_at=${anular ? "is.null" : "not.is.null"}`, {
    anulada_at: anular ? ahora : null, anulada_por_nombre: anular ? `${quien || "Dueño"} (con el pago del cheque)`.slice(0, 120) : null, updated_at: ahora,
  }, { sesion });
}
