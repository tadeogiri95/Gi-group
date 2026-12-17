// /api/finanzas/cierre-pasos — A7 de la auditoría del 17/12: lo que mira el
// cierre guiado del mes (reglas en app/lib/finanzasCierrePasos.js). Sin migración.
//
//   GET ?mes=AAAA-MM → { bancos, para_revisar, para_ordenar, directos,
//       repetidos_libro, liquidaciones, anterior }: con eso la pantalla arma
//       los pasos (le suma "Falta este mes", que ya tiene). anterior = el mes
//       de antes y si está cerrado (null sin la migración 190).
//
// Solo el rol Dueño, con el pase del usuario. Si una parte falla, cuenta 0.
import { NextResponse } from "next/server";
import { sbGet, sbGetAll } from "../../../lib/sbHelpers";
import { sesionDueno, errorFinanzas } from "../../../lib/finanzasApi";
import { hoyAr } from "../../../lib/finanzasOperaciones";
import { finDeMes } from "../../../lib/finanzasGastos";
import { MES, nombreMes } from "../../../lib/finanzasMeses";
import { mesAnterior } from "../../../lib/finanzasCierrePasos";
import { leerGastosDirectos, leerParaOrdenar } from "../../../lib/finanzasParaOrdenarServidor";
import { leerRepetidosLibro } from "../../../lib/finanzasRepetidosLibroServidor";

const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);
const enLista = (xs) => encodeURIComponent(xs.map((x) => `"${String(x).replace(/"/g, "")}"`).join(","));

/** Hasta qué día llega el último extracto de cada cuenta (sin la migración 188, nada). */
async function ultimosExtractos(sesion, cuentas) {
  if (!cuentas.length) return {};
  try {
    const filas = await leer(sesion, `fin_cargas_banco?empresa_id=eq.${sesion.empresa_id}&deshecha_at=is.null&cuenta=in.(${enLista(cuentas)})&select=cuenta,hasta&order=hasta.desc`, 2000);
    const out = {};
    for (const f of filas) if (f.hasta && (!out[f.cuenta] || f.hasta > out[f.cuenta])) out[f.cuenta] = f.hasta;
    return out;
  } catch {
    return {};
  }
}

async function cerrado(sesion, mes) {
  try {
    const [f] = (await sbGet(`fin_meses_cerrados?empresa_id=eq.${sesion.empresa_id}&mes=eq.${mes}&select=cerrado&limit=1`, { sesion })) || [];
    return Boolean(f?.cerrado);
  } catch {
    return null;
  }
}

export async function GET(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const e = sesion.empresa_id;
  const hoy = hoyAr();
  const pedido = new URL(request.url).searchParams.get("mes");
  const mes = MES.test(String(pedido || "")) ? pedido : hoy.slice(0, 7);
  const delMes = `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&fecha=gte.${mes}-01&fecha=lte.${finDeMes(mes)}`;
  const cero = () => 0;
  try {
    const tesoreria = await leer(sesion, `fin_tesoreria?empresa_id=eq.${e}&select=cuenta,nombre,tipo,activa&order=cuenta.asc`, 1000);
    const bancos = tesoreria.filter((t) => t.tipo === "banco" && t.activa !== false);
    const cuentas = bancos.map((b) => b.cuenta);
    const [opsBancos, revisar, extractos, paraOrdenar, directos, repetidosLibro, liquidaciones, anteriorCerrado] = await Promise.all([
      cuentas.length ? leer(sesion, `${delMes}&or=(cuenta_debe.in.(${enLista(cuentas)}),cuenta_haber.in.(${enLista(cuentas)}))&select=cuenta_debe,cuenta_haber`, 60000) : [],
      leer(sesion, `${delMes}&estado=eq.para_revisar&select=id`, 5000),
      ultimosExtractos(sesion, cuentas),
      leerParaOrdenar(sesion).then((r) => r.items.length).catch(cero),
      leerGastosDirectos(sesion).then((r) => r.length).catch(cero),
      leerRepetidosLibro(sesion).then((r) => r.parejas.length).catch(cero),
      leer(sesion, `fin_liquidaciones?empresa_id=eq.${e}&select=periodo,estado&order=id.desc`, 500).catch(() => []),
      cerrado(sesion, mesAnterior(mes)),
    ]);
    const movimientos = (c) => opsBancos.filter((o) => o.cuenta_debe === c || o.cuenta_haber === c).length;
    const ant = mesAnterior(mes);
    return NextResponse.json({
      ok: true, mes, hoy,
      bancos: bancos.map((b) => ({ cuenta: b.cuenta, nombre: b.nombre, movimientos: movimientos(b.cuenta), hasta: extractos[b.cuenta] || null })),
      para_revisar: revisar.length, para_ordenar: paraOrdenar, directos, repetidos_libro: repetidosLibro,
      liquidaciones: liquidaciones.map((l) => ({ periodo: String(l.periodo || "").slice(0, 60), estado: l.estado })),
      anterior: { mes: ant, nombre: nombreMes(ant), cerrado: anteriorCerrado },
    });
  } catch (err) {
    return errorFinanzas(err, "cierre-pasos GET");
  }
}
