// /api/reparto — Reparto del día (pedido de Tadeo, 27/12; migración 263).
//
//   POST { fecha, cuadrillas } → guarda el reparto de ese día (quién va en
//        cada vehículo, quién maneja y qué OT atienden) y reemplaza lo que
//        había. Lo guardan quienes gestionan Logística (Dueño, supervisores y
//        Administración). Una persona va en una sola cuadrilla, un vehículo
//        una sola vez y el que maneja tiene que ir en el vehículo.
// La lectura va por /api/data (reparto_cuadrillas, solo lectura).
// Con RLS_RUTAS=on todo va con el pase del usuario ({ sesion }).
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../lib/auth";
import { validateBody, safeErrorMessage } from "../../lib/validate";
import { repartoBody } from "../../lib/schemas";
import { sbGet, sbPost, sbDelete } from "../../lib/sbHelpers";
import { broadcastRefresh } from "../../lib/broadcast";
import { rechazarSiSinPlan } from "../../lib/planEnforcement";
import { requireModuloSesion } from "../../lib/accesosServidor";
import { puedeGestionarLogistica } from "../../lib/logistica";
import { AVISO_MIGRACION_REPARTO, problemaReparto } from "../../lib/repartoDia";
import { logger } from "../../lib/logger";

const json = (body, status = 200) => NextResponse.json(body, { status });
const faltaMigracion = (err) => /reparto_cuadrillas/.test(String(err?.message)) && /does not exist|42P01|PGRST205|schema cache/.test(String(err?.message));

export async function POST(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    const sinModulo = await requireModuloSesion(sesion, "logistica");
    if (sinModulo) return sinModulo;
    if (!puedeGestionarLogistica(sesion.rol)) return json({ error: "El reparto del día lo arma gerencia o administración" }, 403);
    const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
    if (sinPlan) return sinPlan;
    const parsed = validateBody(repartoBody, await request.json().catch(() => null));
    if (parsed.response) return parsed.response;
    const { fecha, cuadrillas } = parsed.data;
    const problema = problemaReparto(cuadrillas);
    if (problema) return json({ error: problema }, 400);
    const e = sesion.empresa_id;
    const opts = { sesion };

    // Los vehículos y las personas tienen que ser de la empresa
    const idsVehiculos = [...new Set(cuadrillas.map((c) => c.vehiculo_id).filter((v) => v != null))];
    const idsPersonas = [...new Set(cuadrillas.flatMap((c) => c.personas))];
    const [vs, ps, yo] = await Promise.all([
      idsVehiculos.length ? sbGet(`vehiculos?empresa_id=eq.${e}&id=in.(${idsVehiculos.join(",")})&select=id`, opts) : [],
      idsPersonas.length ? sbGet(`empleados?empresa_id=eq.${e}&id=in.(${idsPersonas.join(",")})&select=id`, opts) : [],
      sesion.empleado_id ? sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${e}&select=nombre,apodo&limit=1`, opts) : [],
    ]);
    if ((vs || []).length !== idsVehiculos.length) return json({ error: "Hay un vehículo que no es de la Flota de la empresa" }, 400);
    if ((ps || []).length !== idsPersonas.length) return json({ error: "Hay una persona que no es del equipo de la empresa" }, 400);
    const quien = yo?.[0] ? (yo[0].apodo || yo[0].nombre || null) : null;

    try {
      await sbDelete(`reparto_cuadrillas?empresa_id=eq.${e}&fecha=eq.${fecha}`, opts);
      const filas = cuadrillas.map((c) => ({
        ...c, empresa_id: e, fecha, guardado_por: sesion.empleado_id || null, guardado_nombre: quien,
      }));
      const guardadas = filas.length ? ((await sbPost("reparto_cuadrillas", filas, opts)) || []) : [];
      broadcastRefresh(e, "reparto_cuadrillas");
      return json({ ok: true, cuadrillas: guardadas });
    } catch (err) {
      if (faltaMigracion(err)) return json({ error: AVISO_MIGRACION_REPARTO }, 409);
      throw err;
    }
  } catch (err) {
    logger.error("[reparto] error", err);
    return json({ error: safeErrorMessage(err) }, 500);
  }
}
