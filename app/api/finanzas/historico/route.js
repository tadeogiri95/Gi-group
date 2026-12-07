// /api/finanzas/historico — Finanzas: pasar el histórico del libro a Gypi
// (reglas en app/lib/finanzasHistorico.js). Sin migración.
//
//   GET → lo que la pantalla necesita para armar el plan en el navegador:
//       plan de cuentas, cajas y bancos, proveedores, clientes y lo que ya se
//       pasó (operaciones vivas de origen "libro" y "saldo_inicial"), y lo
//       que entró a las cajas por otro lado ("otras", para no repetirlo) y
//       las claves de lo del libro anulado a mano en Gypi ("anuladas").
//   POST { accion: "anular", ids } → anula esas operaciones (solo de origen
//       libro o saldo_inicial). No se borran.
//   POST { accion: "cargar", operaciones } → carga hasta 400 por vez, ya
//       validadas una por una (solo origen libro o saldo_inicial).
//
// Desde que el libro es copia completa de Gypi (19/11, espejo_completo_at en
// config_sistema "finanzas_libro"), anular y cargar quedan cerrados: el
// histórico pisaría lo corregido en Gypi.
//
// Solo el rol Dueño, con el pase del usuario (la base también lo exige).
import { NextResponse } from "next/server";
import { sbGet, sbGetAll, sbPatch } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { broadcastRefresh } from "../../../lib/broadcast";
import { sesionDueno, errorFinanzas } from "../../../lib/finanzasApi";
import { LOTE_HISTORICO, ORIGEN_LIBRO, limpiarOperacionHistorico } from "../../../lib/finanzasHistorico";
import { leerBaseHistorico } from "../../../lib/finanzasHistoricoBase";
import { ORIGEN_SALDO_INICIAL } from "../../../lib/finanzasProveedores";
import { CLAVE_LIBRO_FIN } from "../../../lib/finanzasLibro";
import { registrarOperaciones } from "../../../lib/finanzasMotor";

const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);
const ORIGENES = `origen=in.(${ORIGEN_LIBRO},${ORIGEN_SALDO_INICIAL})`;
const AVISO_ESPEJO = "El libro ya es una copia completa de Gypi: el histórico no se vuelve a pasar. Corregí las operaciones en Gypi y el libro se actualiza solo.";

/** ¿El libro ya es copia completa de Gypi? */
async function esEspejoCompleto(sesion) {
  const [cfg] = (await sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_LIBRO_FIN}&select=valor&limit=1`, { sesion, silent: true, fallback: [] })) || [];
  return !!cfg?.valor?.espejo_completo_at;
}

export async function GET(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const e = sesion.empresa_id;
  try {
    return NextResponse.json(await leerBaseHistorico(e, sesion));
  } catch (err) {
    return errorFinanzas(err, "historico GET");
  }
}

export async function POST(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  const d = await request.json().catch(() => null);
  const e = sesion.empresa_id;
  const ahora = new Date().toISOString();
  try {
    if ((d?.accion === "anular" || d?.accion === "cargar") && await esEspejoCompleto(sesion)) {
      return NextResponse.json({ error: AVISO_ESPEJO, espejo_completo: true }, { status: 409 });
    }
    if (d?.accion === "anular") {
      const ids = [...new Set((Array.isArray(d.ids) ? d.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
      if (!ids.length) return NextResponse.json({ ok: true, anuladas: 0 });
      if (ids.length > 2000) return NextResponse.json({ error: "Hasta 2000 por vez" }, { status: 400 });
      for (let i = 0; i < ids.length; i += 200) {
        await sbPatch(`fin_operaciones?empresa_id=eq.${e}&${ORIGENES}&anulada_at=is.null&id=in.(${ids.slice(i, i + 200).join(",")})`, {
          anulada_at: ahora, anulada_por_nombre: "Gypi (histórico del libro)", updated_at: ahora,
        }, { sesion });
      }
      broadcastRefresh(e, "fin_operaciones");
      return NextResponse.json({ ok: true, anuladas: ids.length });
    }
    if (d?.accion === "cargar") {
      const lista = Array.isArray(d.operaciones) ? d.operaciones : [];
      if (!lista.length) return NextResponse.json({ error: "No vino ninguna operación" }, { status: 400 });
      if (lista.length > LOTE_HISTORICO) return NextResponse.json({ error: `Hasta ${LOTE_HISTORICO} por vez` }, { status: 400 });
      const [cuentas, proveedores, clientes] = await Promise.all([
        leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo`),
        leer(sesion, `proveedores?empresa_id=eq.${e}&select=id`, 10000),
        leer(sesion, `fin_clientes?empresa_id=eq.${e}&select=id`, 10000),
      ]);
      const ctx = { codigos: new Set(cuentas.map((c) => c.codigo)), proveedores: new Set(proveedores.map((p) => Number(p.id))), clientes: new Set(clientes.map((c) => Number(c.id))) };
      const filas = [];
      for (const [i, o] of lista.entries()) {
        const r = limpiarOperacionHistorico(o, ctx);
        if (r.error) return NextResponse.json({ error: `Operación ${i + 1}: ${r.error}` }, { status: 400 });
        filas.push({ ...r.fila, created_at: ahora });
      }
      // 07/12 (H2f): por el motor único. Un renglón del libro con el debe y el
      // haber en la misma cuenta no mueve nada: se saltea en vez de frenar el lote
      const g = await registrarOperaciones(sesion, filas, { quien: "Gypi (histórico del libro)", avisar: false, omitirMalas: true });
      const omitidas = g.omitidas?.length || 0;
      return NextResponse.json({ ok: true, cargadas: filas.length - omitidas, ...(omitidas ? { omitidas } : {}) });
    }
    if (d?.accion === "terminar") {
      broadcastRefresh(e, "fin_operaciones");
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });
  } catch (err) {
    return errorFinanzas(err, "historico POST");
  }
}
