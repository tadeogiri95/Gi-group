// /api/reparto — Reparto del día (pedido de Tadeo, 27/12; migración 263).
//
//   GET ?mio=1  → (parte 2) lo que le toca hoy a quien pregunta: en qué
//        vehículo va, quién maneja, con quién y a qué obras. Cualquiera del
//        equipo (el operario no lee los nombres de los demás por /api/data).
//   POST { fecha, cuadrillas } → guarda el reparto de ese día (quién va en
//        cada vehículo, quién maneja y qué OT atienden) y reemplaza lo que
//        había. Lo guardan quienes gestionan Logística (Dueño, supervisores y
//        Administración). Una persona va en una sola cuadrilla, un vehículo
//        una sola vez y el que maneja tiene que ir en el vehículo.
//        28/12 (cambio 9): si el día es hoy o uno que viene, cada vehículo con
//        obras queda además como viaje de Logística (repartoViajesServidor):
//        responde viajes { creados, cambiados, cancelados, salieron } con los
//        números. Si los viajes fallan, el reparto queda guardado igual
//        (viajes.error).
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
import { AVISO_MIGRACION_REPARTO, problemaReparto, miReparto } from "../../lib/repartoDia";
import { hoyArg } from "../../lib/dates";
import { logger } from "../../lib/logger";
import { sincronizarViajes } from "../../lib/repartoViajesServidor";
import { rechazarSiPerfil } from "../../lib/perfilServidor";

const json = (body, status = 200) => NextResponse.json(body, { status });
const faltaMigracion = (err) => /reparto_cuadrillas/.test(String(err?.message)) && /does not exist|42P01|PGRST205|schema cache/.test(String(err?.message));

export async function GET(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    const sinModulo = await requireModuloSesion(sesion, "logistica");
    if (sinModulo) return sinModulo;
    const yo = sesion.empleado_id;
    if (!yo) return json({ ok: true, hoy: null });
    const e = sesion.empresa_id;
    const opts = { sesion };
    const fecha = hoyArg();
    let cuadrillas;
    try {
      cuadrillas = (await sbGet(`reparto_cuadrillas?empresa_id=eq.${e}&fecha=eq.${fecha}&personas=cs.{${yo}}&select=vehiculo_id,chofer_id,personas,ots,notas&limit=1`, opts)) || [];
    } catch (err) {
      if (faltaMigracion(err)) return json({ ok: true, hoy: null, falta_migracion: true });
      throw err;
    }
    if (!cuadrillas.length) return json({ ok: true, fecha, hoy: null });
    const c = cuadrillas[0];
    const ots = (c.ots || []).map((o) => `"${String(o).replace(/"/g, "")}"`);
    const [gente, vehiculos, proyectos] = await Promise.all([
      sbGet(`empleados?empresa_id=eq.${e}&id=in.(${c.personas.join(",")})&select=id,nombre,apodo`, opts),
      c.vehiculo_id != null ? sbGet(`vehiculos?empresa_id=eq.${e}&id=eq.${c.vehiculo_id}&select=id,patente,marca,modelo`, opts) : [],
      ots.length ? sbGet(`proyectos?empresa_id=eq.${e}&ot=in.(${ots.join(",")})&select=ot,cliente,obra,direccion,lat,lng`, opts) : [],
    ]);
    const porOt = new Map((proyectos || []).map((p) => [String(p.ot), p]));
    const hoy = miReparto(cuadrillas, yo, { gente: new Map((gente || []).map((g) => [g.id, g])), vehiculos: vehiculos || [], proyectos: porOt });
    // La dirección de cada obra (la primera OT que la tenga), para abrir el mapa
    if (hoy) hoy.obras = hoy.obras.map((o) => {
      const p = o.ots.map((ot) => porOt.get(ot)).find((x) => x && (x.direccion || (x.lat != null && x.lng != null)));
      return p ? { ...o, direccion: p.direccion || null, lat: p.lat ?? null, lng: p.lng ?? null } : o;
    });
    return json({ ok: true, fecha, hoy });
  } catch (err) {
    logger.error("[reparto] error", err);
    return json({ error: safeErrorMessage(err) }, 500);
  }
}

export async function POST(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    const sinModulo = await requireModuloSesion(sesion, "logistica");
    if (sinModulo) return sinModulo;
    if (!puedeGestionarLogistica(sesion.rol)) return json({ error: "El reparto del día lo arma gerencia o administración" }, 403);
    // Cambio 14: con el perfil prendido, según su nivel
    const sinPerfil = await rechazarSiPerfil(sesion, "reparto");
    if (sinPerfil) return sinPerfil;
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
      const viajes = await sincronizarViajes(sesion, fecha, cuadrillas).catch((err) => {
        logger.warn("[reparto] no se pudieron armar los viajes", err);
        return { error: "El reparto quedó guardado, pero no se pudieron armar los viajes de Logística" };
      });
      return json({ ok: true, cuadrillas: guardadas, viajes });
    } catch (err) {
      if (faltaMigracion(err)) return json({ error: AVISO_MIGRACION_REPARTO }, 409);
      throw err;
    }
  } catch (err) {
    logger.error("[reparto] error", err);
    return json({ error: safeErrorMessage(err) }, 500);
  }
}
