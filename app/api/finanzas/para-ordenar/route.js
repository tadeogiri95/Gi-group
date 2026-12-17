// /api/finanzas/para-ordenar — A3 de la auditoría del 17/12: la bandeja
// "Asientos para ordenar" (arriba de Finanzas → 📆 Devengamiento). Reglas en
// app/lib/finanzasParaOrdenar.js. Sin migración.
//
//   GET → { items, conceptos, centros }: los proveedores con saldo a favor
//       nuestro (se les pagó sin factura devengada) y los conceptos de gasto
//       para devengarlos. Devengar se graba con POST /api/finanzas/operaciones
//       accion "gasto" (el mismo formulario que 🧾 Factura o gasto).
//   POST { accion: "anticipo", proveedor_id, monto } → lo marca como anticipo
//       hasta ese monto (deja de aparecer hasta que el saldo a favor lo pase).
//   POST { accion: "quitar_anticipo", proveedor_id } → vuelve a la bandeja.
//
// A2 (17/12): los conceptos que se devengan siempre (app/lib/finanzasDevengarSiempre.js).
//   GET también → { directos, siempre, siempre_guardada, cuentas_gasto,
//       proveedores }: los pagos directos contra la caja de esos conceptos, la
//       lista y las cuentas de gasto para cambiarla. Pasar uno por el
//       proveedor se graba con POST /api/finanzas/operaciones accion
//       "pasar_por_proveedor".
//   POST { accion: "dejar_directo", operacion_id } → "Dejar así": no vuelve a
//       aparecer.
//   POST { accion: "conceptos", cuentas: [...] } → guarda la lista.
//
// Solo el rol Dueño, con el pase del usuario.
import { NextResponse } from "next/server";
import { sbGet, sbPatch, sbPost } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { sesionDueno, errorFinanzas } from "../../../lib/finanzasApi";
import { hoyAr } from "../../../lib/finanzasOperaciones";
import { listasFinanzas } from "../../../lib/finanzasListas";
import { conceptosParaDevengar } from "../../../lib/finanzasSinDevengar";
import { CLAVE_ANTICIPOS } from "../../../lib/finanzasParaOrdenar";
import { leerConfigAnticipos, leerConfigDevengarSiempre, leerGastosDirectos, leerParaOrdenar } from "../../../lib/finanzasParaOrdenarServidor";
import { CLAVE_DEVENGAR_SIEMPRE, CONCEPTOS_SIEMPRE, conRevisada, cuentasDeGastoParaElegir, cuentasParaGuardar } from "../../../lib/finanzasDevengarSiempre";

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;

async function nombreEmpleado(sesion) {
  if (!sesion.empleado_id) return "";
  const [emp] = (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${sesion.empresa_id}&select=nombre&limit=1`, { sesion, silent: true, fallback: [] })) || [];
  return emp?.nombre ? String(emp.nombre).slice(0, 120) : "";
}

export async function GET(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  try {
    const [listas, cfg] = await Promise.all([listasFinanzas(sesion), leerConfigDevengarSiempre(sesion)]);
    const [{ items, anticipos }, directos] = await Promise.all([
      leerParaOrdenar(sesion, { cuentas: listas.cuentas, proveedores: listas.proveedores }),
      leerGastosDirectos(sesion, cfg),
    ]);
    return NextResponse.json({
      ok: true, hoy: hoyAr(), items, anticipos,
      conceptos: conceptosParaDevengar(listas.tipos, listas.tesoreria),
      centros: (listas.centros || []).filter((c) => c.activo !== false),
      directos, siempre: cfg.siempre, siempre_guardada: cfg.guardada, palabras: CONCEPTOS_SIEMPRE,
      cuentas_gasto: cuentasDeGastoParaElegir(cfg.plan, cfg.cajas),
      proveedores: (listas.proveedores || []).filter((p) => p.activo !== false).map((p) => ({ id: p.id, nombre: p.nombre })),
    });
  } catch (err) {
    return errorFinanzas(err, "para-ordenar GET");
  }
}

export async function POST(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  const d = await request.json().catch(() => null);
  if (d?.accion === "dejar_directo" || d?.accion === "conceptos") return guardarSiempre(sesion, d);
  const id = Number(d?.proveedor_id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Falta el proveedor" }, { status: 400 });
  try {
    const [prov] = (await sbGet(`proveedores?id=eq.${id}&empresa_id=eq.${sesion.empresa_id}&select=id&limit=1`, { sesion, silent: true, fallback: [] })) || [];
    if (!prov) return NextResponse.json({ error: "Ese proveedor no existe" }, { status: 404 });
    const { existe, anticipos } = await leerConfigAnticipos(sesion);
    const nuevo = { ...anticipos };
    if (d?.accion === "anticipo") {
      const monto = centavos(d.monto);
      if (!(monto > 0) || monto >= 1e13) return NextResponse.json({ error: "El monto del anticipo tiene que ser mayor a cero" }, { status: 400 });
      nuevo[String(id)] = { monto, fecha: hoyAr(), quien: await nombreEmpleado(sesion) };
    } else if (d?.accion === "quitar_anticipo") {
      delete nuevo[String(id)];
    } else {
      return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });
    }
    if (existe) await sbPatch(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_ANTICIPOS}`, { valor: nuevo }, { sesion });
    else await sbPost("config_sistema", { empresa_id: sesion.empresa_id, clave: CLAVE_ANTICIPOS, valor: nuevo }, { sesion });
    return NextResponse.json({ ok: true, anticipos: nuevo });
  } catch (err) {
    return errorFinanzas(err, "para-ordenar POST");
  }
}

/** A2: "Dejar así" un pago directo, o cambiar la lista de conceptos. */
async function guardarSiempre(sesion, d) {
  const e = sesion.empresa_id;
  try {
    const cfg = await leerConfigDevengarSiempre(sesion);
    const valor = cfg.valor && typeof cfg.valor === "object" && !Array.isArray(cfg.valor) ? { ...cfg.valor } : {};
    if (d.accion === "dejar_directo") {
      const opId = Number(d.operacion_id);
      if (!Number.isInteger(opId) || opId <= 0) return NextResponse.json({ error: "Falta la operación" }, { status: 400 });
      const [op] = (await sbGet(`fin_operaciones?id=eq.${opId}&empresa_id=eq.${e}&select=id&limit=1`, { sesion, silent: true, fallback: [] })) || [];
      if (!op) return NextResponse.json({ error: "No encontré esa operación" }, { status: 404 });
      valor.revisadas = conRevisada(cfg.revisadas, opId);
    } else {
      const { cuentas, error } = cuentasParaGuardar(d.cuentas, cfg.plan, cfg.cajas);
      if (error) return NextResponse.json({ error }, { status: 400 });
      valor.cuentas = cuentas;
    }
    if (cfg.existe) await sbPatch(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_DEVENGAR_SIEMPRE}`, { valor }, { sesion });
    else await sbPost("config_sistema", { empresa_id: e, clave: CLAVE_DEVENGAR_SIEMPRE, valor }, { sesion });
    return NextResponse.json({ ok: true, siempre: valor.cuentas ?? cfg.siempre });
  } catch (err) {
    return errorFinanzas(err, "para-ordenar POST siempre");
  }
}
