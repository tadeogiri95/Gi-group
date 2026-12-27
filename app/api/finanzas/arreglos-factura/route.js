// /api/finanzas/arreglos-factura — 27/12, cambio 5 del plan de integración:
// la factura del taller reemplaza al costo previsto del service o arreglo
// (reglas en app/lib/arreglosConFactura.js). Sin migración.
//
//   GET → las parejas ya cargadas las dos: el previsto que creó Flota o
//       Maquinaria y una factura del mismo taller con importe parecido.
//   POST { accion: "reemplazar", previsto_id, factura_id } → anula el previsto
//       y anota qué factura lo reemplazó (no se vuelve a crear).
//
// Solo el rol Dueño, con el pase del usuario.
import { NextResponse } from "next/server";
import { sbGetAll } from "../../../lib/sbHelpers";
import { broadcastRefresh } from "../../../lib/broadcast";
import { sesionDueno, errorFinanzas } from "../../../lib/finanzasApi";
import { ORIGENES_FACTURA, esPrevisto, parejasRepetidas, tallerDe, DIAS_ANTES } from "../../../lib/arreglosConFactura";
import { COLUMNAS_ARREGLO, leerPrevistos, reemplazarPrevisto } from "../../../lib/arreglosConFacturaServidor";

const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);
const mal = (error, status = 400) => NextResponse.json({ error }, { status });

const restarDias = (fecha, n) => {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

/** Lo que muestra la pantalla de cada movimiento. */
const resumen = (o, proveedores) => ({
  id: o.id, fecha: o.fecha, total: Number(o.total_ars ?? o.total) || 0, descripcion: o.descripcion || "", referencia: o.referencia || null,
  taller: tallerDe(o, proveedores) || null, origen: o.origen, estado: o.estado,
});

export async function GET(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const e = sesion.empresa_id;
  try {
    const previstos = await leerPrevistos(sesion);
    if (!previstos.length) return NextResponse.json({ parejas: [] });
    const desde = restarDias(previstos.map((p) => p.fecha).sort()[0], DIAS_ANTES);
    const [facturas, proveedores] = await Promise.all([
      leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&fecha=gte.${desde}&origen=in.(${ORIGENES_FACTURA.join(",")})&total_ars=gt.0&select=${COLUMNAS_ARREGLO}&order=fecha.asc,id.asc`, 20000),
      leer(sesion, `proveedores?empresa_id=eq.${e}&select=id,nombre,activo`, 10000),
    ]);
    const parejas = parejasRepetidas({ previstos, facturas, proveedores })
      .map(({ previsto, factura }) => ({ previsto: resumen(previsto, proveedores), factura: resumen(factura, proveedores) }));
    return NextResponse.json({ parejas });
  } catch (err) {
    return errorFinanzas(err, "arreglos-factura GET");
  }
}

export async function POST(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const e = sesion.empresa_id;
  const d = await request.json().catch(() => null);
  if (d?.accion !== "reemplazar") return mal("Acción desconocida");
  const previstoId = Number(d.previsto_id);
  const facturaId = Number(d.factura_id);
  if (!Number.isInteger(previstoId) || previstoId <= 0 || !Number.isInteger(facturaId) || facturaId <= 0 || previstoId === facturaId) return mal("Faltan el costo previsto y la factura");
  try {
    const [ops, [emp]] = await Promise.all([
      leer(sesion, `fin_operaciones?empresa_id=eq.${e}&id=in.(${previstoId},${facturaId})&select=${COLUMNAS_ARREGLO}`),
      sesion.empleado_id ? leer(sesion, `empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${e}&select=nombre&limit=1`).catch(() => []) : [],
    ]);
    const previsto = ops.find((o) => Number(o.id) === previstoId);
    const factura = ops.find((o) => Number(o.id) === facturaId);
    if (!factura || factura.anulada_at || !ORIGENES_FACTURA.includes(factura.origen)) return mal("Esa factura ya no está", 404);
    // El pago del previsto ("g…-p"): si ya lo pagaron, se revisa a mano
    const pagos = previsto ? await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&origen=eq.gasto&origen_id=eq.${previsto.origen_id}-p&anulada_at=is.null&select=id,origen_id,anulada_at&limit=1`) : [];
    if (!esPrevisto(previsto)) return mal("Ese costo previsto ya no está (¿lo anularon?)", 404);
    if (pagos.length) return mal("Ese costo previsto ya tiene un pago: revisalo a mano en Movimientos", 409);
    const r = await reemplazarPrevisto(sesion, { previsto, facturaOpId: facturaId, quien: emp?.nombre || null });
    if (r.error) return mal(r.error, r.status);
    broadcastRefresh(e, "fin_operaciones");
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorFinanzas(err, "arreglos-factura POST");
  }
}
