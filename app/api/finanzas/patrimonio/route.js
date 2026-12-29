// /api/finanzas/patrimonio — Finanzas → ⚖ Situación patrimonial (etapa 6 de
// la auditoría de Finanzas integrada, 14/11; reglas en
// app/lib/finanzasPatrimonio.js). Sin migración: sale de fin_operaciones.
//
//   GET [?hasta=AAAA-MM-DD&desde=AAAA-MM-DD] → la situación patrimonial y la
//       posición de liquidez a "hasta" (por defecto, hoy) y los orígenes y
//       aplicaciones de fondos entre "desde" (por defecto, el 1 de enero de
//       ese año) y "hasta".
//   GET ?cortes=AAAA-MM-DD,… (hasta 12; K5, 28/12) → solo los saldos de los
//       rubros a cada fecha (cortes: [{ hasta, rubros: { codigo: saldo } }]),
//       con una sola lectura: para los días de caja, cobro, pago y stock.
//       29/12: también, a cada fecha, la deuda con proveedores uno por uno
//       (proveedores: deudaProveedoresAl) y lo comprado por mes
//       (compras_por_mes), para los días de pago; y la plata en caja y
//       bancos (disponible: cajaYBancos), para los días de caja.
//
// Solo el rol Dueño, con el pase del usuario (la base también lo exige).
import { NextResponse } from "next/server";
import { sbGetAll } from "../../../lib/sbHelpers";
import { sesionDueno, errorFinanzas } from "../../../lib/finanzasApi";
import { FECHA, hoyAr } from "../../../lib/finanzasOperaciones";
import { listasFinanzas } from "../../../lib/finanzasListas";
import { diaAnterior } from "../../../lib/finanzasMayor";
import { filaCajasCc, leerCajasCc } from "../../../lib/finanzasCajasCc";
import { comprasPorMes, cuentasProveedores, deudaProveedoresAl } from "../../../lib/finanzasProveedores";
import { cajaYBancos, origenesAplicaciones, posicionLiquidez, saldosHasta, situacionPatrimonial } from "../../../lib/finanzasPatrimonio";

export const maxDuration = 60;

const COLUMNAS = "id,fecha,tipo,neto,iva,otros_impuestos,total,total_ars,moneda,tipo_cambio,cuenta_debe,cuenta_haber,anulada_at,proveedor_id,entidad";

export async function GET(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const e = sesion.empresa_id;
  const q = new URL(request.url).searchParams;
  const cortes = [...new Set(String(q.get("cortes") || "").split(",").filter((f) => FECHA.test(f)))].sort().slice(-12);
  const hasta = cortes.length ? cortes[cortes.length - 1] : FECHA.test(q.get("hasta") || "") ? q.get("hasta") : hoyAr();
  const desde = FECHA.test(q.get("desde") || "") ? q.get("desde") : `${hasta.slice(0, 4)}-01-01`;
  if (desde > hasta) return NextResponse.json({ error: "La fecha desde es posterior a la fecha hasta" }, { status: 400 });
  try {
    const [ops, listas, filaCc] = await Promise.all([
      sbGetAll(`fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&fecha=lte.${hasta}&select=${COLUMNAS}&order=fecha.asc,id.asc`, { sesion, maxFilas: 200000 }),
      listasFinanzas(sesion),
      filaCajasCc(sesion),
    ]);
    const ctx = { cuentas: listas.cuentas || [], tipos: listas.tipos || [] };
    const cajasCc = leerCajasCc(filaCc?.valor) || [];
    const filas = ops.data || [];
    if (cortes.length) {
      const prov = cuentasProveedores(ctx.cuentas);
      return NextResponse.json({
        truncado: !!ops.truncado,
        compras_por_mes: comprasPorMes(filas, prov),
        cortes: cortes.map((c) => {
          const saldos = saldosHasta(filas, c, ctx);
          return {
            hasta: c,
            rubros: Object.fromEntries(situacionPatrimonial(saldos, cajasCc).secciones.flatMap((x) => (x.rubros || []).map((r) => [r.codigo, r.saldo]))),
            disponible: cajaYBancos(saldos, listas.tesoreria || [], cajasCc),
            proveedores: deudaProveedoresAl(filas, prov, listas.proveedores || [], c),
          };
        }),
      });
    }
    const fin = saldosHasta(filas, hasta, ctx);
    const situacion = situacionPatrimonial(fin, cajasCc);
    return NextResponse.json({
      hasta, desde, truncado: !!ops.truncado, operaciones: filas.length,
      situacion,
      liquidez: posicionLiquidez(situacion),
      origenes: origenesAplicaciones(saldosHasta(filas, diaAnterior(desde), ctx), fin, cajasCc),
    });
  } catch (err) {
    return errorFinanzas(err, "patrimonio GET");
  }
}
