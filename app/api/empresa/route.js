// app/api/empresa/route.js — Resolución por slug (público) + por token (privado) + PATCH
import { NextResponse } from "next/server";
import { validarToken } from "../../lib/auth";
import { logAudit } from "../../lib/audit";
import { empresaPatchBody } from "../../lib/schemas";
import { validateBody, safeErrorMessage } from "../../lib/validate";
import { CAMPOS_EMPRESA_SOLO_DUENO } from "../../lib/dataPolicy";

import { ipCliente } from "../../lib/ip";
import { comoDueno } from "../../lib/alcance";
import { getModulosEmpresa } from "../../lib/planEnforcement";
import { accesoSesion, rechazarSiNoConfigura } from "../../lib/accesosServidor";
import { modulosDePersona } from "../../lib/accesos";
import { sbHeaders } from "../../lib/sbHelpers";
const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;

const DEFAULTS = {
  nombre: "Gypi",
  nombre_corto: "Gypi",
  color_primario: "#F97316",
  color_secundario: "#7C3AED",
  color_fondo: "#F7F7F5",
  color_texto: "#1A1A1A",
  rubro: "general",
};

// Campos seguros para exponer pre-login (sin token)
const CAMPOS_PUBLICOS = "id,nombre,nombre_corto,slug,color_primario,color_secundario,color_fondo,color_texto,typography,theme_preset,logo_url,rubro,activa";

// Campos que ve la propia empresa (post-login)
const CAMPOS_PRIVADOS = "id,nombre,nombre_corto,slug,admin_email,rubro,plan_activo,activa,onboarding_completado,trial_usado,max_empleados,timezone,color_primario,color_secundario,color_fondo,color_texto,typography,theme_preset,logo_url,prompt_ia_obra,prompt_ia_chat,reglas_asistencia,created_at";

// Campos que se pueden actualizar vía PATCH
const CAMPOS_EDITABLES = [
  "nombre", "nombre_corto", "rubro",
  "color_primario", "color_secundario", "color_fondo", "color_texto",
  "typography", "theme_preset", "logo_url",
  "prompt_ia_obra", "prompt_ia_chat",
  "reglas_asistencia", // migración 068 — solo el dueño (CAMPOS_EMPRESA_SOLO_DUENO)
  "escaner_ot", // migración 074 — escaneo de OT con la cámara (D8)
  "tipos_solicitud", // migración 076 — tipos de solicitud de la empresa (H9)
  "resumen_semanal", // migración 077 — resumen semanal por email (D10)
];

// Columnas de migraciones recientes: si alguna todavía no se corrió en la base,
// el GET sigue sin ella en vez de dejar a la empresa sin datos.
const COLUMNAS_OPCIONALES = ["escaner_ot", "tipos_solicitud", "resumen_semanal"];

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const slug = searchParams.get("slug");

    // ─── CASO 1: viene con slug (pre-login, público) ───
    if (slug) {
      const slugClean = slug.toLowerCase().replace(/[^a-z0-9-]/g, "");
      if (!slugClean) return NextResponse.json({ error: "slug inválido" }, { status: 400 });

      const res = await fetch(
        `${SB_URL}/rest/v1/empresa?slug=eq.${encodeURIComponent(slugClean)}&select=${CAMPOS_PUBLICOS}&limit=1`,
        { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` } }
      );
      const data = await res.json();
      if (!data || data.length === 0) {
        return NextResponse.json({ error: "Empresa no encontrada" }, { status: 404 });
      }
      if (data[0].activa === false) {
        return NextResponse.json({ error: "Empresa inactiva" }, { status: 403 });
      }
      return NextResponse.json(data[0], {
        headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" },
      });
    }

    // ─── CASO 2: viene con token (post-login, datos completos) ───
    // Con RLS_RUTAS=on va con el pase del usuario (ítem 37, etapa 2). El caso 1
    // (por slug, sin sesión) sigue con service_role y solo campos públicos.
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return NextResponse.json(DEFAULTS);

    const headers = await sbHeaders({ sesion });
    const pedir = (extra) => fetch(
      `${SB_URL}/rest/v1/empresa?id=eq.${sesion.empresa_id}&select=${CAMPOS_PRIVADOS}${extra}&limit=1`,
      { headers }
    );
    let opcionales = [...COLUMNAS_OPCIONALES];
    let res = await pedir(opcionales.map((c) => `,${c}`).join(""));
    while (!res.ok && opcionales.length > 0) {
      // Se saca la columna que nombra el error ("column empresa.x does not exist"); si no nombra ninguna, la última
      const texto = await res.text().catch(() => "");
      const faltante = opcionales.find((c) => texto.includes(`empresa.${c}`)) || opcionales.at(-1);
      opcionales = opcionales.filter((c) => c !== faltante);
      res = await pedir(opcionales.map((c) => `,${c}`).join(""));
    }
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) return NextResponse.json(DEFAULTS);
    // Módulos que tiene la empresa (ítem 36): la app arma el menú con esto.
    // Si no se pueden calcular, no se mandan y la app muestra todo (el servidor bloquea igual).
    // Los que la empresa apagó (Más → Módulos) no se muestran ni con candado.
    // Lo que el titular le ocultó a esta persona (Más → Accesos, 181) se ve
    // como apagado; acceso dice si es el titular y si puede configurar.
    let modulos, apagados, acceso;
    try {
      ({ modulos, apagados } = await getModulosEmpresa(sesion.empresa_id, { plan: data[0].plan_activo || "free" }));
      acceso = await accesoSesion(sesion);
      ({ modulos, modulos_apagados: apagados } = modulosDePersona({ modulos, apagados }, acceso.ocultos));
    } catch { /* sin módulos en la respuesta */ }
    const cuerpo = modulos ? { ...data[0], modulos, modulos_apagados: apagados } : data[0];
    if (modulos && acceso) cuerpo.acceso = { titular: acceso.titular, puede_configurar: acceso.puede_configurar, ...(acceso.contable ? { contable: true } : {}) };
    return NextResponse.json(cuerpo, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

export async function PATCH(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }
    // Solo gerencial/administrativo puede editar empresa
    if (!["gerencial", "administrativo"].includes(sesion.rol)) {
      return NextResponse.json({ error: "Sin permisos" }, { status: 403 });
    }
    // Datos, apariencia, reglas e IA: solo el titular o quien él designe (181)
    const sinConfigurar = await rechazarSiNoConfigura(sesion);
    if (sinConfigurar) return sinConfigurar;

    const rawBody = await request.json();
    const parsed = validateBody(empresaPatchBody, rawBody);
    if (parsed.response) return parsed.response;
    const body = parsed.data;

    // Las instrucciones de la IA y las reglas de asistencia las define solo el dueño (F2-06, D5)
    const soloDueno = CAMPOS_EMPRESA_SOLO_DUENO.find((c) => body[c] !== undefined);
    if (soloDueno && !(await comoDueno(sesion))) {
      const que = soloDueno === "reglas_asistencia" ? "las reglas de asistencia" : "las instrucciones de la IA";
      return NextResponse.json({ error: `Solo el dueño de la cuenta o un supervisor puede cambiar ${que}` }, { status: 403 });
    }

    const updates = {};
    for (const key of CAMPOS_EDITABLES) {
      if (body[key] !== undefined) updates[key] = body[key];
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: "Nada que actualizar" }, { status: 400 });
    }

    // PATCH en Supabase REST (con RLS_RUTAS=on, con el pase del usuario)
    const res = await fetch(
      `${SB_URL}/rest/v1/empresa?id=eq.${sesion.empresa_id}`,
      {
        method: "PATCH",
        headers: await sbHeaders({ sesion }, { Prefer: "return=representation" }),
        body: JSON.stringify(updates),
      }
    );

    const data = await res.json();
    if (!res.ok) {
      return NextResponse.json({ error: data?.message || "Error actualizando" }, { status: res.status });
    }

    const updated = data?.[0] || data;
    logAudit({
      empresa_id: sesion.empresa_id,
      actor_id: sesion.empleado_id,
      actor_legajo: sesion.legajo,
      actor_rol: sesion.rol,
      accion: "editar_empresa",
      entidad: "empresa",
      entidad_id: sesion.empresa_id,
      datos_despues: updates,
      ip: ipCliente(request),
    });
    return NextResponse.json(updated);
  } catch (err) {
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}
