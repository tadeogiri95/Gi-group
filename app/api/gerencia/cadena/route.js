// GET /api/gerencia/cadena — la tarjeta "La cadena" del Inicio de gerencia
// (auditoría 17/12, N7; reglas en app/lib/cadenaGerencia.js). Sin migración.
//
// Devuelve, de los pasos que no salen de las OT (esas ya las tiene el Inicio):
//   presupuestos { esperando, viejos }        → si tiene Presupuestos y puede presupuestar
//   materiales   { por_llegar, atrasadas, pedidos } → si tiene Compras
//   cobrar       { total, clientes, viejos }  → solo el Dueño, con Finanzas;
//                el saldo por OT (lo pedido menos lo pagado), igual que
//                Finanzas → Cuentas corrientes (26/12)
// Lo que no se puede ver o falla queda en null (ese paso no aparece). Solo la
// oficina; con el pase del usuario ({ sesion }), salvo presupuestos.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { safeErrorMessage } from "../../../lib/validate";
import { sbGetAll } from "../../../lib/sbHelpers";
import { getModulosEmpresa, rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { requireModuloSesion } from "../../../lib/accesosServidor";
import { logger } from "../../../lib/logger";
import { hoyAr } from "../../../lib/finanzasOperaciones";
import { esDuenoFinanzas } from "../../../lib/finanzas";
import { cuentasDeudores, saldosClientes } from "../../../lib/finanzasClientes";
import { resumenPresupuestos, resumenMateriales, resumenCobrar } from "../../../lib/cadenaGerencia";
import { saldosClientesSegunOt } from "../../../lib/finanzasOtClientes";
import { leerCuentasOtClientes } from "../../../lib/finanzasOtClientesServidor";

const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);
const puede = async (sesion, modulo) => !(await requireModuloSesion(sesion, modulo).catch(() => true));
// Si algo falla (módulo sin migrar, sin permiso en la base), ese paso queda en null
const oNull = (p) => p.catch((err) => { logger.warn("[gerencia/cadena] un paso quedó sin dato", { error: String(err?.message || err) }); return null; });

async function presupuestos(sesion, hoy) {
  if (!(await puede(sesion, "presupuestos"))) return null;
  // La base solo deja leer esta tabla al servidor (migración 233): va sin el pase
  // del usuario, como en /api/presupuestos, ya controlado quién pregunta y por empresa.
  const { data: lista } = await sbGetAll(`presupuestos?empresa_id=eq.${sesion.empresa_id}&estado=eq.enviado&select=id,estado,fecha,updated_at&order=id.asc`, { maxFilas: 20000 });
  return resumenPresupuestos(lista, hoy);
}

async function materiales(sesion, hoy) {
  if (!(await puede(sesion, "compras"))) return null;
  const e = sesion.empresa_id;
  // La empresa escondió las órdenes de compra (Más → Módulos): sin ese paso
  if ((await getModulosEmpresa(e)).apagados.includes("ordenes_compra")) return null;
  const [ordenes, pedidos] = await Promise.all([
    leer(sesion, `ordenes_compra?empresa_id=eq.${e}&estado=in.(enviada,recibida_parcial)&select=id,estado,fecha_prometida`),
    leer(sesion, `pedidos_compra?empresa_id=eq.${e}&estado=eq.pendiente&select=id,estado`),
  ]);
  return resumenMateriales(ordenes, pedidos, hoy);
}

async function cobrar(sesion, hoy) {
  if (!esDuenoFinanzas(sesion) || !(await puede(sesion, "finanzas"))) return null;
  const e = sesion.empresa_id;
  const [cuentas, clientes] = await Promise.all([
    leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre`),
    leer(sesion, `fin_clientes?empresa_id=eq.${e}&select=id,nombre,alias,activo,unido_a&order=nombre.asc,id.asc`, 20000),
  ]);
  const deu = [...cuentasDeudores(cuentas)];
  if (!deu.length) return null;
  const lista = encodeURIComponent(deu.map((c) => `"${String(c).replace(/"/g, "")}"`).join(","));
  const [ops, otClientes] = await Promise.all([
    leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&estado=eq.confirmada&or=(cuenta_debe.in.(${lista}),cuenta_haber.in.(${lista}))&select=id,fecha,total_ars,cuenta_debe,cuenta_haber,cliente_id,entidad,anulada_at&order=fecha.asc,id.asc`, 100000),
    // 26/12 (Tadeo): el mismo saldo que Cuentas corrientes, por OT; si no se
    // puede leer, queda el del libro como antes
    leerCuentasOtClientes(sesion, e).then((r) => r.clientes).catch((err) => {
      logger.warn("[gerencia/cadena] sin la cuenta por OT, va el saldo del libro", { error: String(err?.message || err) });
      return null;
    }),
  ]);
  return resumenCobrar(saldosClientesSegunOt(saldosClientes(ops, new Set(deu), clientes), otClientes), hoy);
}

export async function GET(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    if (!["gerencial", "administrativo"].includes(sesion.rol)) {
      return NextResponse.json({ error: "La cadena la ve la oficina" }, { status: 403 });
    }
    const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
    if (sinPlan) return sinPlan;
    const hoy = hoyAr();
    const [p, m, c] = await Promise.all([oNull(presupuestos(sesion, hoy)), oNull(materiales(sesion, hoy)), oNull(cobrar(sesion, hoy))]);
    return NextResponse.json({ ok: true, hoy, presupuestos: p, materiales: m, cobrar: c });
  } catch (err) {
    logger.error("[gerencia/cadena] GET", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}
