// app/api/empleados/import-csv — Importación masiva de empleados desde CSV.
//
// POST con body text/plain (CSV) o JSON { csv: "..." }
// Headers esperados (case-insensitive): legajo, nombre, email, area, division, rol
// Con JSON { csv, diagrama } el horario (formato de empleados.diagrama) se aplica a todos.
// Columnas obligatorias: legajo, nombre
// Solo accesible para roles: gerencial, administrativo
import { NextResponse } from "next/server";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import bcrypt from "bcryptjs";
import { validarToken } from "../../../lib/auth";
import { parseCsv } from "../../../lib/csv";
import { passwordInicial } from "../../../lib/passwords";
import { PLANES } from "../../../lib/plans";
import { sbGet, sbPost } from "../../../lib/sbHelpers";
import { validarFormatoEmail } from "../../../lib/rateLimit";
import { safeErrorMessage } from "../../../lib/validate";
import { logger } from "../../../lib/logger";
import { nuevaActivacion, linkActivacion, DIAS_VIGENCIA } from "../../../lib/activacion";
import { validarDiagrama, horasSemanales } from "../../../lib/onboarding";
import { puestoPorNombre } from "../../../lib/puestosTrabajo";
import { contextoPlanta, plantaPara } from "../../../lib/plantaServidor";

const APP_BASE = process.env.NEXT_PUBLIC_APP_URL || "https://gypi.app";

const ROLES_VALIDOS = ["operativo", "gerencial", "administrativo"];
const ROLES_PERMITIDOS = new Set(["gerencial", "administrativo"]);

export async function POST(req) {
  // Autenticación
  const sesion = await validarToken(req);
  if (!sesion) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  if (!ROLES_PERMITIDOS.has(sesion.rol)) {
    return NextResponse.json({ error: "Solo gerencial o administrativo puede importar empleados" }, { status: 403 });
  }
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;

  const empresaId = sesion.empresa_id;

  // Leer CSV del body
  let csvText;
  // Horario tipo del asistente de alta: se aplica a todos los importados.
  let diagrama = null;
  const contentType = req.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const body = await req.json();
    csvText = body.csv;
    if (body.diagrama != null) {
      diagrama = validarDiagrama(body.diagrama);
      if (!diagrama) return NextResponse.json({ error: "Horario inválido" }, { status: 400 });
    }
  } else {
    csvText = await req.text();
  }

  if (!csvText || typeof csvText !== "string") {
    return NextResponse.json({ error: "Body vacío o inválido. Enviá el CSV como text/plain o JSON {csv: '...'}" }, { status: 400 });
  }
  if (csvText.length > 5 * 1024 * 1024) {
    return NextResponse.json({ error: "Archivo demasiado grande (máximo 5 MB)" }, { status: 413 });
  }

  const { headers, rows, errors: parseErrors } = parseCsv(csvText);

  if (!headers.includes("legajo") || !headers.includes("nombre")) {
    return NextResponse.json({
      error: "El CSV debe tener al menos las columnas: legajo, nombre",
      headers_encontrados: headers,
    }, { status: 400 });
  }

  // Legajos existentes para skip duplicados
  const existentes = await sbGet(`empleados?empresa_id=eq.${empresaId}&select=legajo`, { sesion });
  const legajosExistentes = new Set((existentes || []).map((e) => Number(e.legajo)));

  // Verificar límite de plan — fuente de verdad: PLANES[], no empresa.max_empleados
  const empresaData = await sbGet(`empresa?id=eq.${empresaId}&select=plan_activo,slug`, { sesion });
  const slug = empresaData?.[0]?.slug || null;
  const planActivo = empresaData?.[0]?.plan_activo || "free";
  const maxEmpleados = (PLANES[planActivo] ?? PLANES.free).max_empleados;
  const actuales = legajosExistentes.size;

  const results = { created: 0, skipped: 0, errors: [...parseErrors], activaciones: [] };

  // Columna "puesto" (puestos de trabajo, migraciones 249 y 250): se busca por
  // nombre en el catálogo; el área sale del puesto. Sin las migraciones, se ignora.
  // Columnas "puesto 2" y "puesto 3" (migración 252): el secundario y el
  // terciario; la etapa de la planta sale de los tres puestos.
  const otroPuesto = (r, n) => String(r[`puesto_${n}`] ?? r[`puesto ${n}`] ?? r[`puesto${n}`] ?? "").trim();
  const conPuesto = rows.some((r) => r.puesto?.trim())
    && (await sbGet(`empleados?empresa_id=eq.${empresaId}&select=puesto_id&limit=1`, { sesion, silent: true })) !== null;
  const con252 = conPuesto && rows.some((r) => otroPuesto(r, 2) || otroPuesto(r, 3))
    && (await sbGet(`empleados?empresa_id=eq.${empresaId}&select=puesto_2_id&limit=1`, { sesion, silent: true })) !== null;
  const [catPuestos, catAreas] = conPuesto ? await Promise.all([
    sbGet(`puestos_trabajo?empresa_id=eq.${empresaId}&select=id,nombre,area_id,activo,etapa_codigo,maquina_id,orden`, { sesion, silent: true, fallback: [] }),
    sbGet(`areas_trabajo?empresa_id=eq.${empresaId}&select=id,nombre`, { sesion, silent: true, fallback: [] }),
  ]) : [[], []];
  const ctxPlanta = conPuesto ? await contextoPlanta(sesion, catPuestos || []) : null;
  const delPuesto = (row) => {
    const p = conPuesto ? puestoPorNombre(row.puesto, catPuestos || []) : null;
    if (!p) return {};
    const area = (catAreas || []).find((a) => a.id === p.area_id);
    const p2 = con252 ? puestoPorNombre(otroPuesto(row, 2), catPuestos || []) : null;
    const p3 = con252 ? puestoPorNombre(otroPuesto(row, 3), catPuestos || []) : null;
    const ids = { puesto_id: p.id, ...(con252 ? { puesto_2_id: p2 && p2.id !== p.id ? p2.id : null, puesto_3_id: p3 && ![p.id, p2?.id].includes(p3.id) ? p3.id : null } : {}) };
    const planta = plantaPara(ids, ctxPlanta);
    // Sin 2°/3° en el archivo, solo el 1° de la planta y solo si el puesto tiene etapa (como antes)
    const deLaPlanta = !planta ? {} : con252 ? planta : planta.puesto_planta !== "sin_etapa" ? { puesto_planta: planta.puesto_planta } : {};
    return { ...ids, ...(area ? { area: area.nombre } : {}), ...deLaPlanta };
  };
  let added = 0;

  // Validar todas las filas primero, acumular batch para insert masivo
  const batch = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowNum = i + 2;

    const legajo = parseInt(row.legajo, 10);
    if (isNaN(legajo) || legajo <= 0) {
      results.errors.push(`Fila ${rowNum}: legajo inválido ("${row.legajo}")`);
      continue;
    }

    const nombre = row.nombre?.trim();
    if (!nombre) {
      results.errors.push(`Fila ${rowNum}: nombre vacío`);
      continue;
    }

    if (legajosExistentes.has(legajo)) {
      results.skipped++;
      continue;
    }

    if (actuales + added >= maxEmpleados) {
      results.errors.push(`Fila ${rowNum}: límite de empleados alcanzado (${maxEmpleados})`);
      continue;
    }

    const rol = ROLES_VALIDOS.includes(row.rol) ? row.rol : "operativo";
    // Misma regla que POST /api/empleados: solo el dueño crea cuentas de dueño.
    // Con el código de activación en la respuesta, permitirlo sería escalar privilegios.
    if (rol === "gerencial" && sesion.rol !== "gerencial") {
      results.errors.push(`Fila ${rowNum}: solo el dueño puede dar de alta usuarios gerenciales`);
      continue;
    }

    const emailRaw = row.email?.trim() || null;
    if (emailRaw && !validarFormatoEmail(emailRaw)) {
      results.errors.push(`Fila ${rowNum}: email inválido ("${emailRaw}")`);
      continue;
    }

    batch.push({ rowNum, legajo, nombre, emailRaw, rol, row });
    added++;
    legajosExistentes.add(legajo);
  }

  // Hash passwords en paralelo y hacer bulk insert en lotes de 50
  const BATCH_SIZE = 50;
  for (let b = 0; b < batch.length; b += BATCH_SIZE) {
    const chunk = batch.slice(b, b + BATCH_SIZE);

    const withHashes = await Promise.all(
      chunk.map(async (item) => ({
        ...item,
        passwordHash: await bcrypt.hash(passwordInicial(), 10),
        activacion: nuevaActivacion(),
      }))
    );

    const payloads = withHashes.map(({ legajo, nombre, emailRaw, rol, row, passwordHash, activacion }) => ({
      empresa_id: empresaId,
      legajo,
      nombre,
      apodo: nombre.split(" ")[0],
      email: emailRaw,
      area: row.area?.trim() || "produccion",
      division: row.division?.trim() || null,
      rol,
      activo: true,
      password: passwordHash,
      debe_cambiar_password: true,
      estado_activacion: "pendiente_activacion",
      ...activacion.columnas,
      ...(diagrama ? { diagrama, horas_semanales: horasSemanales(diagrama) } : {}),
      ...delPuesto(row),
    }));
    // PostgREST pide las mismas columnas en todas las filas de un insert masivo:
    // las de puesto que falten van vacías
    const claves = new Set(payloads.flatMap((x) => Object.keys(x)));
    for (const x of payloads) for (const k of claves) if (/^puesto_/.test(k) && !(k in x)) x[k] = null;

    try {
      const created = await sbPost("empleados", payloads, { sesion });
      if (Array.isArray(created)) {
        results.created += created.length;
        // Códigos en texto plano: se muestran una sola vez al admin.
        for (const { legajo, nombre, activacion } of withHashes) {
          results.activaciones.push({
            legajo,
            nombre,
            codigo: activacion.codigo,
            link: slug ? linkActivacion(APP_BASE, slug, activacion.codigo) : null,
          });
        }
      } else {
        results.errors.push(`Lote ${Math.floor(b / BATCH_SIZE) + 1}: respuesta inesperada del servidor`);
      }
    } catch (e) {
      const rowNums = chunk.map((c) => c.rowNum).join(",");
      logger.error(`[empleados/import-csv] Error en lote (filas ${rowNums})`, e);
      results.errors.push(`Filas ${rowNums}: ${safeErrorMessage(e)}`);
    }
  }

  return NextResponse.json({
    ok: true,
    ...results,
    vigencia_dias: DIAS_VIGENCIA,
    total_procesadas: rows.length,
  });
}
