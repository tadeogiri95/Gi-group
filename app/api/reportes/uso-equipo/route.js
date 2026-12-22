// GET /api/reportes/uso-equipo — 📱 Uso de Gypi: quién carga y quién no
// (auditoría 22/12, U1; reglas en app/lib/usoEquipo.js). Solo gerencia.
// Sin migración. Devuelve { hoy, periodos: { 7, 30 }, sin_dato: [tipos] }.
//
// Lee con el pase del usuario, salvo tres tablas que la base solo deja leer al
// servidor (sesiones, metricas_eventos y presupuestos): esas van con la llave
// del servidor, siempre filtradas por la empresa y sin traer claves ni pases.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { sbGetAll } from "../../../lib/sbHelpers";
import { safeErrorMessage } from "../../../lib/validate";
import { logger } from "../../../lib/logger";
import { hoyArg } from "../../../lib/dates";
import { armarUso, desdeDe, pidioLaPersona } from "../../../lib/usoEquipo";

const MAX = 50000;

export async function GET(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    if (sesion.rol !== "gerencial") return NextResponse.json({ error: "El uso de Gypi lo ve gerencia" }, { status: 403 });

    const e = sesion.empresa_id;
    const hoy = hoyArg();
    const desde = encodeURIComponent(`${desdeDe(hoy, 30)}T00:00:00-03:00`);
    const sinDato = new Set();
    let truncado = false;
    const leer = async (path, opciones = { sesion }) => {
      const r = await sbGetAll(path, { maxFilas: MAX, ...opciones });
      if (r.truncado) truncado = true;
      return r.data;
    };
    // Un módulo que falla (o sin su migración) no tira abajo el tablero: se avisa cuál faltó
    const oVacio = (tipo, p) => p.catch((err) => {
      sinDato.add(tipo);
      logger.warn("[reportes/uso-equipo] un módulo quedó sin dato", { tipo, error: String(err?.message || err) });
      return [];
    });
    // Lo que registró cada uno: tabla, quién (columna) y cuándo
    const eventos = (tipo, tabla, campo, { at = "created_at", extra = "", opciones } = {}) =>
      oVacio(tipo, leer(`${tabla}?empresa_id=eq.${e}&${campo}=not.is.null&${at}=gte.${desde}${extra}&select=quien:${campo},at:${at}&order=${at}.asc,id.asc`, opciones)
        .then((filas) => filas.map((f) => ({ tipo, at: f.at, empleado_id: f.quien }))));

    const [empleados, vacaciones, sesiones, ingresos, permisos, chat, plata, ...resto] = await Promise.all([
      leer(`empleados?empresa_id=eq.${e}&activo=eq.true&select=id,legajo,nombre,area,estado_activacion&order=nombre.asc,id.asc`),
      oVacio("vacaciones", leer(`solicitudes?empresa_id=eq.${e}&estado=eq.aprobado&tipo=eq.vacaciones&fecha=lte.${hoy}&or=(fecha_hasta.gte.${hoy},and(fecha_hasta.is.null,fecha.eq.${hoy}))&select=empleado_id,legajo,fecha,fecha_hasta&order=id.asc`)),
      oVacio("ingresos", leer(`sesiones?empresa_id=eq.${e}&select=empleado_id,created_at,rotado_en,device_info&order=created_at.desc,id.asc`, {})),
      oVacio("ingresos", leer(`metricas_eventos?empresa_id=eq.${e}&evento=eq.login&empleado_id=not.is.null&select=empleado_id,at:created_at&order=created_at.desc,id.asc`, {})),
      oVacio("permisos", leer(`solicitudes?empresa_id=eq.${e}&created_at=gte.${desde}&select=empleado_id,legajo,estado,resuelto_at,at:created_at&order=created_at.asc,id.asc`)),
      oVacio("asistente", leer(`mensajes_chat?empresa_id=eq.${e}&rol=eq.user&created_at=gte.${desde}&select=legajo,at:created_at&order=created_at.asc,id.asc`)),
      oVacio("finanzas", leer(`fin_operaciones?empresa_id=eq.${e}&cargada_por_nombre=not.is.null&created_at=gte.${desde}&select=nombre:cargada_por_nombre,origen,at:created_at&order=created_at.asc,id.asc`)),
      eventos("fichar", "fichadas", "empleado_id", { extra: "&auto_fichaje=not.is.true" }),
      eventos("stock", "movimientos_stock", "empleado_id"),
      eventos("conteo", "conteos_stock", "empleado_id"),
      eventos("piezas", "pasos_pieza", "empleado_id"),
      eventos("piezas", "lados_pieza", "empleado_id"),
      eventos("avance", "avance_manual_historial", "creado_por"),
      eventos("avance", "registro_actividades", "empleado_id"),
      eventos("avance", "pausas_ot", "creado_por"),
      eventos("carga", "bultos_ot", "creado_por"),
      eventos("carga", "bultos_ot", "cargado_por", { at: "cargado_at" }),
      eventos("carga", "logistica_paradas", "hecha_por", { at: "hecha_at" }),
      eventos("vehiculos", "vehiculo_checklists", "empleado_id"),
      eventos("obra", "reportes_obra", "usuario_id"),
      eventos("compras", "pedidos_compra", "empleado_id"),
      eventos("compras", "ordenes_compra", "creada_por"),
      eventos("compras", "recepciones_compra", "empleado_id"),
      eventos("minutas", "minutas", "creado_por"),
      eventos("presupuestos", "presupuestos", "creado_por", { opciones: {} }),
    ]);

    const entradas = [
      // El kiosco queda a nombre de quien lo activó: no es que esa persona entró
      ...sesiones.filter((s) => !String(s.device_info || "").startsWith("kiosco:"))
        .flatMap((s) => [s.created_at, s.rotado_en].filter(Boolean).map((at) => ({ empleado_id: s.empleado_id, at }))),
      ...ingresos,
    ];
    const periodos = armarUso({
      hoy,
      empleados,
      vacaciones,
      entradas,
      eventos: [
        ...resto.flat(),
        ...permisos.filter(pidioLaPersona).map((s) => ({ ...s, tipo: "permisos" })),
        ...chat.map((m) => ({ ...m, tipo: "asistente" })),
        ...plata.map((o) => ({ nombre: o.nombre, at: o.at, tipo: o.origen === "mi_caja" ? "caja" : "finanzas" })),
      ],
    });
    return NextResponse.json({ ok: true, hoy, periodos, sin_dato: [...sinDato], ...(truncado ? { truncado: true } : {}) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    logger.error("[reportes/uso-equipo] Error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}
