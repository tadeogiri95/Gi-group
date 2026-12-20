// app/lib/finanzasOtClientesServidor.js — la cuenta por OT de todos los
// clientes, leída de la base (sale de /api/finanzas/ot-clientes, 05/12, para
// que el Reporte financiero use el mismo saldo: lo pedido menos lo pagado).
// Reglas en app/lib/finanzasOtClientes.js. No guarda nada.
import { sbGetAll } from "./sbHelpers";
import { cuentasDeudores } from "./finanzasClientes";
import { cuentasPorOt, factorDePct } from "./finanzasOtClientes";
import { configMateriales } from "./finanzasPctMateriales";
import { materialesDeOts, leerEntregasOt, leerModoSemana, leerPreciosOt, leerProyectosCc } from "./finanzasMaterialesOt";
import { medioDePago } from "./finanzasTipos";
import { hoyAr } from "./finanzasOperaciones";

const COLUMNAS = "id,fecha,tipo,cliente_id,entidad,proyecto_id,total_ars,cuenta_debe,cuenta_haber,descripcion,origen,origen_id,anulada_at";
const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);

/**
 * @returns {Promise<{ clientes: object[], sin_deudores: boolean, factor: number }>}
 */
export async function leerCuentasOtClientes(sesion, e = sesion.empresa_id) {
  const [cuentas, clientes, proyectos, precios, entregas, tesoreria] = await Promise.all([
    leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre`),
    leer(sesion, `fin_clientes?empresa_id=eq.${e}&select=id,nombre,alias,activo,unido_a&order=id.asc`, 10000),
    // Con ENTREGA y SEMANA del Plan (01/12), el cliente unido (184) y el IVA (201)
    leerProyectosCc(sesion, e),
    leerPreciosOt(sesion, e),
    leerEntregasOt(sesion, e),
    leer(sesion, `fin_tesoreria?empresa_id=eq.${e}&select=cuenta,nombre,tipo,moneda`).catch(() => []),
  ]);
  const cuentasDeu = cuentasDeudores(cuentas);
  const deu = [...cuentasDeu];
  const ops = deu.length
    ? await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&or=(cuenta_debe.in.(${deu.join(",")}),cuenta_haber.in.(${deu.join(",")}))&select=${COLUMNAS}&order=fecha.asc,id.asc`, 60000)
    : [];
  const sinPresupuesto = proyectos.filter((p) => !(precios.get(String(p.ot)) > 0) && (String(p.cliente || "").trim() || p.cliente_id));
  const [materiales, config] = await Promise.all([materialesDeOts(sesion, sinPresupuesto), configMateriales(e)]);
  const factor = factorDePct(config.materiales_pct);
  const clientesOt = cuentasPorOt({
    proyectos, precios, materiales, ops, cuentasDeu, clientes, factor, entregas, medioDe: (op) => medioDePago(op, { tesoreria, cuentas }),
    hoy: hoyAr(), modo: await leerModoSemana(sesion, e),
  });
  return { clientes: clientesOt, sin_deudores: !deu.length, factor };
}
