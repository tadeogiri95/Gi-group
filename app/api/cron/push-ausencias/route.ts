// GET /api/cron/push-ausencias
// Corre los días hábiles (lun-vie) a las 15:00 UTC (12:00 noon Argentina).
// Detecta empleados con turno programado para hoy que no ficharon entrada
// y envía push notification a los gerenciales de cada empresa afectada.
//
// Desde el 25/12 (U10) también avisa al supervisor de la etapa que no escaneó
// nada en la mañana, si gerencia lo prendió (app/lib/termometroUsoServidor.js).
//
// Riesgo si no se hace: ausencias pasan desapercibidas hasta que alguien
// revisa el dashboard — la gerencia pierde visibilidad en tiempo real.

import { NextRequest, NextResponse } from "next/server";
// API modular: firebase-admin 14 sacó el espacio de nombres admin.*
import { getApps, getApp, initializeApp, cert, type App } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import { logger } from "../../../lib/logger";
import { ahoraArg } from "../../../lib/dates";

import { avisarSinEscaneoATodas } from "../../../lib/termometroUsoServidor";
import { conMonitoreoCron } from "../../../lib/cronMonitor";
import { getModulosEmpresa } from "../../../lib/planEnforcement";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY!;

async function sbGet<T = unknown>(path: string): Promise<T[]> {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`sbGet ${path}: ${await r.text()}`);
  return r.json();
}

// PostgREST corta cada respuesta en 1000 filas sin avisar (y antes había un
// limit=2000 fijo): con muchas empresas, empleados quedaban afuera sin que
// nadie se enterara (F3-07). Se pagina hasta traer todo. `path` necesita un
// order= con desempate único para que las páginas no se pisen.
const PAGINA = 1000;
async function sbGetTodo<T = unknown>(path: string): Promise<T[]> {
  const sep = path.includes("?") ? "&" : "?";
  const todo: T[] = [];
  for (let offset = 0; ; offset += PAGINA) {
    const pagina = await sbGet<T>(`${path}${sep}limit=${PAGINA}&offset=${offset}`);
    todo.push(...pagina);
    if (pagina.length < PAGINA) return todo;
  }
}

function getFirebaseApp() {
  if (getApps().length > 0) return getApp();
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT;
  const rawB64 = process.env.FIREBASE_SERVICE_ACCOUNT_B64;
  const raw = rawJson || (rawB64 ? Buffer.from(rawB64, "base64").toString("utf-8") : null);
  if (!raw) throw new Error("Falta FIREBASE_SERVICE_ACCOUNT o FIREBASE_SERVICE_ACCOUNT_B64");
  return initializeApp({ credential: cert(JSON.parse(raw)) });
}

async function enviarPushGerencia(
  empresaId: string,
  totalAusentes: number,
  fecha: string
): Promise<number> {
  // Obtener tokens de gerenciales/administrativos de esta empresa
  const empleadosGer = await sbGet<{ legajo: number }>(
    `empleados?empresa_id=eq.${empresaId}&rol=in.(gerencial,administrativo)&activo=eq.true&select=legajo`
  );
  if (!empleadosGer.length) return 0;

  const legajos = empleadosGer.map((e) => e.legajo).join(",");
  const tokens = await sbGet<{ token: string }>(
    `push_tokens?empresa_id=eq.${empresaId}&legajo=in.(${legajos})&select=token`
  );
  if (!tokens.length) return 0;

  let app: App;
  try {
    app = getFirebaseApp();
  } catch (e) {
    logger.error("[cron/push-ausencias] Firebase no configurado", e as Error);
    return 0;
  }

  const messaging = getMessaging(app);
  const title = "Ausencias sin justificar";
  const body =
    totalAusentes === 1
      ? "1 empleado no fichó entrada hoy."
      : `${totalAusentes} empleados no ficharon entrada hoy.`;

  const tokensInvalidos: string[] = [];
  let enviados = 0;

  await Promise.allSettled(
    tokens.map(async (t) => {
      try {
        await messaging.send({
          token: t.token,
          notification: { title, body },
          data: { empresa_id: empresaId, fecha, tipo: "ausencia_no_justificada" },
          webpush: {
            notification: { icon: "/icons/icon-192.png", badge: "/icons/icon-192.png" },
          },
        });
        enviados++;
      } catch (err: unknown) {
        const code = (err as { errorInfo?: { code?: string }; code?: string })?.errorInfo?.code
          || (err as { code?: string })?.code || "";
        if (
          code === "messaging/registration-token-not-registered" ||
          code === "messaging/invalid-registration-token" ||
          code === "messaging/mismatched-credential" ||
          code === "messaging/invalid-argument"
        ) {
          tokensInvalidos.push(t.token);
        }
      }
    })
  );

  // Limpiar tokens inválidos (fire-and-forget)
  if (tokensInvalidos.length) {
    const list = tokensInvalidos.map((tk) => `token=eq.${encodeURIComponent(tk)}`).join(",");
    fetch(`${SB_URL}/rest/v1/push_tokens?or=(${list})`, {
      method: "DELETE",
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
    }).catch(() => {});
  }

  return enviados;
}

async function ejecutar(request: NextRequest): Promise<NextResponse> {
  const auth = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  if (!SB_URL || !SB_KEY) {
    return NextResponse.json({ error: "Config faltante" }, { status: 500 });
  }

  const { fecha, diaKey } = ahoraArg();

  // Solo procesar días hábiles (el cron de vercel también tiene 1-5, pero doble check)
  if (diaKey === "dom" || diaKey === "sab") {
    return NextResponse.json({ ok: true, skipped: "fin_de_semana", fecha });
  }

  // Va primero y aparte: no depende del fichaje, y si falla las ausencias salen igual
  const avisosEscaneo = await avisarSinEscaneoATodas(fecha).catch((e: unknown) => {
    logger.error("[cron/push-ausencias] aviso de escaneo", e as Error);
    return 0;
  });

  try {
    // Todos los empleados activos con diagrama (paginado, F3-07)
    const empleados = await sbGetTodo<{
      id: string;
      empresa_id: string;
      legajo: number;
      diagrama: Record<string, unknown> | null;
    }>(`empleados?activo=eq.true&diagrama=not.is.null&select=id,empresa_id,legajo,diagrama&order=id.asc`);

    // Filtrar los que tienen turno programado para hoy
    const conTurnoHoy = empleados.filter((e) => {
      const diag = e.diagrama as Record<string, unknown> | null;
      return diag && diag[diaKey] != null;
    });

    if (!conTurnoHoy.length) {
      return NextResponse.json({ ok: true, ausentes: 0, fecha, avisos_escaneo: avisosEscaneo });
    }

    // Agrupar por empresa para consultar fichadas de a una empresa
    const porEmpresa = new Map<string, typeof conTurnoHoy>();
    for (const e of conTurnoHoy) {
      const arr = porEmpresa.get(e.empresa_id) ?? [];
      arr.push(e);
      porEmpresa.set(e.empresa_id, arr);
    }

    let totalNotificaciones = 0;
    let totalAusentesProcesados = 0;

    for (const [empresaId, empList] of porEmpresa) {
      try {
        // Empresa que apagó el fichaje (Más → Módulos): nadie ficha, no hay ausencias que avisar
        const { modulos } = await getModulosEmpresa(empresaId).catch(() => ({ modulos: null as string[] | null }));
        if (Array.isArray(modulos) && !modulos.includes("fichaje")) continue;
        // Fichadas de hoy para esta empresa
        const fichadasHoy = await sbGetTodo<{ empleado_id: string }>(
          `fichadas?empresa_id=eq.${empresaId}&fecha=eq.${fecha}&ingreso=not.is.null&select=empleado_id&order=id.asc`
        );
        const fichados = new Set(fichadasHoy.map((f) => f.empleado_id));

        const ausentes = empList.filter((e) => !fichados.has(e.id));
        if (!ausentes.length) continue;

        totalAusentesProcesados += ausentes.length;
        const enviados = await enviarPushGerencia(empresaId, ausentes.length, fecha);
        totalNotificaciones += enviados;
        logger.info(
          `[cron/push-ausencias] empresa=${empresaId} ausentes=${ausentes.length} pushEnviados=${enviados}`
        );
      } catch (e) {
        logger.error(`[cron/push-ausencias] Error empresa=${empresaId}`, e as Error);
      }
    }

    return NextResponse.json({
      ok: true,
      fecha,
      diaKey,
      ausentes: totalAusentesProcesados,
      notificaciones_enviadas: totalNotificaciones,
      avisos_escaneo: avisosEscaneo,
    });
  } catch (e) {
    logger.error("[cron/push-ausencias] Error fatal", e as Error);
    return NextResponse.json({ error: "Error interno del cron" }, { status: 500 });
  }
}

// Registra cada corrida en cron_ejecuciones y avisa a Sentry si falla (F3-12)
export const GET = conMonitoreoCron("push-ausencias", ejecutar);
