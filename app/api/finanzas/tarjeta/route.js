// /api/finanzas/tarjeta — Finanzas: cargar los consumos de una tarjeta de
// crédito desde la planilla (una hoja por titular). Reglas en
// app/lib/finanzasTarjeta.js. Sin migración (pedido de Tadeo del 16/12).
//
//   POST { accion: "tarjetas" } → las cuentas "Tarjeta … a pagar" del plan.
//   POST { accion: "ver", cuenta, hojas: [{ nombre, filas }] } → cada consumo
//       con lo que pasa (nuevo, ya está, ¿ya está?, ya importado) y la cuenta
//       sugerida; y las cuentas que se pueden elegir.
//   POST { accion: "importar", cuenta, hojas, claves, cuentas: { clave: código },
//       recordar: [claves] } → carga los elegidos: Debe la cuenta, Haber la
//       tarjeta. "recordar" guarda la cuenta de ese comercio para la próxima.
//
// Solo el rol Dueño, con el pase del usuario (la base también lo exige).
import { NextResponse } from "next/server";
import { sbGet, sbGetAll, sbPatch, sbPost } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { sesionDueno, errorFinanzas } from "../../../lib/finanzasApi";
import { cuentasProveedores } from "../../../lib/finanzasProveedores";
import {
  CLAVE_REGLAS_TARJETA, ORIGEN_TARJETA, compararTarjeta, cuentasTarjeta, leerPlanillaTarjeta, operacionTarjeta, sugerirCuentas,
} from "../../../lib/finanzasTarjeta";
import { registrarOperaciones } from "../../../lib/finanzasMotor";

const MAX_CELDAS = 400_000;
const COLUMNAS = "id,fecha,tipo,total,total_ars,cuenta_debe,cuenta_haber,descripcion,origen,origen_id,anulada_at";
const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);

/** Las hojas que manda la pantalla, con un tope (son textos de la planilla). */
function hojasDe(d) {
  if (!Array.isArray(d?.hojas)) return null;
  let celdas = 0;
  const out = [];
  for (const h of d.hojas.slice(0, 50)) {
    const filas = Array.isArray(h?.filas) ? h.filas.slice(0, 5000).map((f) => (Array.isArray(f) ? f.slice(0, 30).map((c) => String(c ?? "").slice(0, 300)) : [])) : [];
    celdas += filas.reduce((s, f) => s + f.length, 0);
    if (celdas > MAX_CELDAS) return null;
    out.push({ nombre: String(h?.nombre ?? "").slice(0, 100), filas });
  }
  return out;
}

const leerReglas = (valor) => (valor && typeof valor === "object" && valor.reglas && typeof valor.reglas === "object" ? valor.reglas : {});

async function leerTodo(sesion, cuenta) {
  const e = sesion.empresa_id;
  const [cuentas, tesoreria, cfg] = await Promise.all([
    leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre,rubro,activa&order=codigo.asc`),
    leer(sesion, `fin_tesoreria?empresa_id=eq.${e}&select=cuenta`),
    sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_REGLAS_TARJETA}&select=valor&limit=1`, { sesion, silent: true, fallback: [] }),
  ]);
  const tarjetas = cuentasTarjeta(cuentas);
  const codigos = tarjetas.map((t) => t.codigo);
  let operaciones = [];
  if (cuenta && codigos.includes(cuenta)) {
    const lista = codigos.map(encodeURIComponent).join(",");
    const [deTarjetas, importadas] = await Promise.all([
      leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&or=(cuenta_debe.in.(${lista}),cuenta_haber.in.(${lista}))&select=${COLUMNAS}&order=fecha.asc,id.asc`, 100000),
      // Lo importado de una planilla, también lo anulado o corregido: no vuelve a entrar
      leer(sesion, `fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_TARJETA}&select=${COLUMNAS}&order=fecha.asc,id.asc`, 100000),
    ]);
    const ya = new Set(deTarjetas.map((o) => o.id));
    operaciones = [...deTarjetas, ...importadas.filter((o) => !ya.has(o.id))];
  }
  return { cuentas, tesoreria, tarjetas, operaciones, reglas: leerReglas(cfg?.[0]?.valor) };
}

/** Los consumos con su estado y la cuenta sugerida; y las cuentas que se pueden elegir. */
function plan(hojas, cuenta, datos) {
  const { filas, errores } = leerPlanillaTarjeta(hojas);
  const tarjetas = new Set(datos.tarjetas.map((t) => t.codigo));
  const cajas = new Set(datos.tesoreria.map((t) => t.cuenta));
  // Lo sugerido no es "Proveedores" (en el libro se usó como genérica), ni una caja o un banco
  const excluir = new Set([...cuentasProveedores(datos.cuentas), ...cajas]);
  const deEsta = datos.operaciones.filter((o) => o.origen === ORIGEN_TARJETA || o.cuenta_haber === cuenta || o.cuenta_debe === cuenta);
  const comparadas = compararTarjeta(filas, { operaciones: deEsta, cuenta });
  const conCuenta = sugerirCuentas(comparadas, { cuentas: datos.cuentas, operaciones: datos.operaciones, tarjetas, reglas: datos.reglas, excluir });
  // Las que se pueden elegir a mano: activas, sin tarjetas, cajas ni bancos (Proveedores sí, por si hace falta)
  const opciones = datos.cuentas
    .filter((c) => c.activa !== false && !tarjetas.has(c.codigo) && !cajas.has(c.codigo) && !String(c.codigo).startsWith("01.01.01."))
    .map((c) => ({ codigo: c.codigo, nombre: c.nombre }));
  return { filas: conCuenta, errores, opciones };
}

export async function POST(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  const d = await request.json().catch(() => null);
  if (!["tarjetas", "ver", "importar"].includes(d?.accion)) return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });
  const e = sesion.empresa_id;
  try {
    const cuenta = typeof d.cuenta === "string" ? d.cuenta.slice(0, 40) : "";
    const datos = await leerTodo(sesion, d.accion === "tarjetas" ? "" : cuenta);
    if (d.accion === "tarjetas") return NextResponse.json({ tarjetas: datos.tarjetas.map((t) => ({ codigo: t.codigo, nombre: t.nombre })) });
    const tarjeta = datos.tarjetas.find((t) => t.codigo === cuenta);
    if (!tarjeta) return NextResponse.json({ error: "Elegí la tarjeta (una cuenta «Tarjeta … a pagar» del plan de cuentas)" }, { status: 400 });
    const hojas = hojasDe(d);
    if (!hojas) return NextResponse.json({ error: "Falta la planilla o es demasiado grande" }, { status: 400 });
    const p = plan(hojas, cuenta, datos);
    if (!p.filas.length) return NextResponse.json({ error: p.errores[0] || "La planilla no tiene consumos" }, { status: 400 });
    if (d.accion === "ver") return NextResponse.json({ ...p, tarjeta });

    // ─── Importar los elegidos ───
    const claves = new Set(Array.isArray(d.claves) ? d.claves.map(String).slice(0, 5000) : []);
    const elegidas = p.filas.filter((f) => claves.has(f.clave) && (f.estado === "nueva" || f.estado === "dudosa"));
    if (!elegidas.length) return NextResponse.json({ error: "No elegiste consumos nuevos" }, { status: 400 });
    const validas = new Set(p.opciones.map((c) => c.codigo));
    const pedidas = d.cuentas && typeof d.cuentas === "object" ? d.cuentas : {};
    for (const f of elegidas) {
      const c = pedidas[f.clave];
      if (c === undefined || c === null || c === "" || c === f.cuenta) continue;
      if (!validas.has(String(c))) return NextResponse.json({ error: `La cuenta ${String(c).slice(0, 40)} no sirve: elegí una del plan de cuentas que no sea una tarjeta, una caja o un banco` }, { status: 400 });
      f.cuenta = String(c);
    }
    const sinCuenta = elegidas.filter((f) => !f.cuenta || !validas.has(f.cuenta));
    if (sinCuenta.length) return NextResponse.json({ error: `Hay ${sinCuenta.length} consumos sin cuenta: elegí la cuenta de cada uno` }, { status: 400 });

    // Recordar la cuenta elegida para ese comercio
    const recordar = new Set(Array.isArray(d.recordar) ? d.recordar.map(String).slice(0, 5000) : []);
    const nuevas = {};
    for (const f of elegidas) if (recordar.has(f.clave) && f.clave_comercio) nuevas[f.clave_comercio] = f.cuenta;
    const recordadas = Object.keys(nuevas).length;
    if (recordadas) {
      const filtro = `config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_REGLAS_TARJETA}`;
      const valor = { reglas: { ...datos.reglas, ...nuevas }, actualizado_at: new Date().toISOString() };
      const [ya] = (await sbGet(`${filtro}&select=clave&limit=1`, { sesion, silent: true, fallback: [] })) || [];
      if (ya) await sbPatch(filtro, { valor }, { sesion });
      else await sbPost("config_sistema", { empresa_id: e, clave: CLAVE_REGLAS_TARJETA, valor }, { sesion });
    }

    const filas = elegidas.map((f) => operacionTarjeta(f, { cuentaTarjeta: cuenta, cuenta: f.cuenta }));
    const g = await registrarOperaciones(sesion, filas, { quien: `Gypi (planilla de ${tarjeta.nombre})`.slice(0, 120) });
    if (g.respuesta) return g.respuesta;
    const total = Math.round(filas.reduce((s, op) => s + (op.cuenta_haber === cuenta ? op.total : -op.total), 0) * 100) / 100;
    return NextResponse.json({ ok: true, cargadas: filas.length, total, ...(recordadas ? { cuentas_recordadas: recordadas } : {}) });
  } catch (err) {
    return errorFinanzas(err, `tarjeta ${d.accion}`);
  }
}
