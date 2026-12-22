// /api/finanzas/arqueo — K4 (22/12): contar la plata de una caja (reglas en
// app/lib/finanzasArqueo.js). Sin migración. Solo el Dueño.
//
//   GET ?cuenta= → { saldo, arqueos (los últimos), pases (sin confirmar), puede_ajustar }
//   POST { cuenta, billetes: { valor: cantidad }, otros?, saldo_visto, ajustar?,
//       tipo_cambio?, nota?, op_id } → guarda el arqueo y, si se pidió, el
//       ajuste por la diferencia. Si el saldo cambió mientras se contaba, 409
//       con el saldo nuevo.
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { sbGet, sbGetAll, sbPatch, sbPost } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { broadcastRefresh } from "../../../lib/broadcast";
import { errorFinanzas, sesionDueno } from "../../../lib/finanzasApi";
import { hoyAr } from "../../../lib/finanzasOperaciones";
import { saldosTesoreria } from "../../../lib/finanzasTesoreria";
import { CLAVE_PASES, leerPases } from "../../../lib/finanzasPases";
import { opIdsDe, registrarOperaciones, yaRegistradas } from "../../../lib/finanzasMotor";
import { CLAVE_ARQUEOS, cuentaDelAjuste, diferenciaArqueo, guardarArqueos, leerArqueos, operacionAjuste, pasesSinConfirmar, sumarConteo } from "../../../lib/finanzasArqueo";

const VISTOS = 10;
const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);

async function configDe(sesion, clave) {
  const [fila] = (await sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${clave}&select=valor&limit=1`, { sesion })) || [];
  return fila || null;
}

async function cajaDe(sesion, cuenta) {
  if (!cuenta) return null;
  const [caja] = await leer(sesion, `fin_tesoreria?empresa_id=eq.${sesion.empresa_id}&cuenta=eq.${encodeURIComponent(cuenta)}&select=cuenta,nombre,tipo,moneda,activa&limit=1`);
  return caja?.tipo === "caja" && caja.activa !== false ? caja : null;
}

/** El saldo de la caja a hoy (lo cargado con fecha de más adelante todavía no está en la caja). */
async function saldoHoy(sesion, caja) {
  const c = encodeURIComponent(`"${String(caja.cuenta).replace(/"/g, "")}"`);
  const ops = await leer(sesion, `fin_operaciones?empresa_id=eq.${sesion.empresa_id}&anulada_at=is.null&fecha=lte.${hoyAr()}&or=(cuenta_debe.in.(${c}),cuenta_haber.in.(${c}))&select=id,fecha,total,total_ars,cuenta_debe,cuenta_haber,anulada_at&order=id.asc`, 60000);
  return saldosTesoreria(ops, [caja])[0].saldo;
}

const cuentasDe = (sesion) => leer(sesion, `fin_cuentas?empresa_id=eq.${sesion.empresa_id}&select=codigo,nombre,activa`);

const NO_ES_CAJA = "Elegí una caja activa: los bancos se controlan con el extracto";

export async function GET(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  try {
    const caja = await cajaDe(sesion, new URL(request.url).searchParams.get("cuenta"));
    if (!caja) return NextResponse.json({ error: NO_ES_CAJA }, { status: 400 });
    const [saldo, arqueos, pases, cuentas] = await Promise.all([
      saldoHoy(sesion, caja), configDe(sesion, CLAVE_ARQUEOS), configDe(sesion, CLAVE_PASES).catch(() => null), cuentasDe(sesion),
    ]);
    return NextResponse.json({
      saldo,
      arqueos: leerArqueos(arqueos?.valor).filter((a) => a.cuenta === caja.cuenta).slice(0, VISTOS),
      pases: pasesSinConfirmar(leerPases(pases?.valor), caja.cuenta),
      puede_ajustar: !!cuentaDelAjuste(cuentas),
    });
  } catch (err) {
    return errorFinanzas(err, "arqueo GET");
  }
}

export async function POST(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  const d = (await request.json().catch(() => null)) || {};
  const mal = (error, status = 400, extra = {}) => NextResponse.json({ error, ...extra }, { status });
  try {
    const caja = await cajaDe(sesion, d.cuenta);
    if (!caja) return mal(NO_ES_CAJA);
    const conteo = sumarConteo(d, caja.moneda);
    if (conteo.errores.length) return mal(conteo.errores[0]);
    if (d.saldo_visto == null || !Number.isFinite(Number(d.saldo_visto))) return mal("Falta el saldo con el que se comparó");
    const visto = Number(d.saldo_visto);
    const opId = d.op_id ? String(d.op_id).slice(0, 80) : null;

    // Doble toque o señal cortada: si ya quedó, se devuelve lo de antes
    const guardado = await configDe(sesion, CLAVE_ARQUEOS);
    const arqueos = leerArqueos(guardado?.valor);
    const ya = opId ? arqueos.find((a) => a.pedido === opId) : null;
    if (ya) return NextResponse.json({ ok: true, ya: true, arqueo: ya });
    const ajuste = opId && d.ajustar ? (await yaRegistradas(sesion, opIdsDe(opId, 1)))[0] : null;

    // El ajuste ya grabado movió el saldo: ahí no se vuelve a comparar
    if (!ajuste) {
      const saldo = await saldoHoy(sesion, caja);
      if (diferenciaArqueo(saldo, visto)) return mal("El saldo de la caja cambió mientras contabas: mirá la diferencia nueva y guardá de nuevo", 409, { saldo });
    }
    const [emp] = sesion.empleado_id ? await leer(sesion, `empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${sesion.empresa_id}&select=nombre&limit=1`) : [];
    const quien = emp?.nombre ? String(emp.nombre).slice(0, 120) : null;
    const nota = String(d.nota || "").trim().slice(0, 300);
    let op = ajuste;
    if (d.ajustar && !op) {
      const r = operacionAjuste({ caja, contado: conteo.total, saldo: visto, fecha: hoyAr(), tipo_cambio: d.tipo_cambio, nota }, await cuentasDe(sesion));
      if (r.error) return mal(r.error);
      const g = await registrarOperaciones(sesion, [r.op], { quien, opId, suelta: true });
      if (g.respuesta) return g.respuesta;
      op = g.filas[0];
    }
    const arqueo = {
      id: randomUUID(), cuenta: caja.cuenta, fecha: hoyAr(), at: new Date().toISOString(), quien, moneda: caja.moneda === "USD" ? "USD" : "ARS",
      contado: conteo.total, saldo: visto, dif: diferenciaArqueo(conteo.total, visto), billetes: conteo.billetes, otros: conteo.otros,
      nota, ajuste_op: op?.id ?? null, pedido: opId,
    };
    const valor = guardarArqueos(arqueos, arqueo);
    if (guardado) await sbPatch(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_ARQUEOS}`, { valor }, { sesion });
    else await sbPost("config_sistema", { empresa_id: sesion.empresa_id, clave: CLAVE_ARQUEOS, valor }, { sesion });
    if (op) broadcastRefresh(sesion.empresa_id, "fin_operaciones");
    return NextResponse.json({ ok: true, arqueo });
  } catch (err) {
    return errorFinanzas(err, "arqueo POST");
  }
}
