// /api/finanzas/banco — Finanzas, parte F5a: subir el extracto del banco,
// ver qué ya está en Gypi y cargar lo que falta (reglas en
// app/lib/finanzasBanco.js y app/lib/finanzasExtracto.js). Sin migración.
//
//   POST multipart { file, cuenta } → lee el extracto (resumen en PDF, Excel
//       .xlsx o .xls, CSV o el ".xls" que es una tabla HTML) y devuelve cada renglón
//       con la operación de Gypi que le corresponde o la sugerencia de tipo,
//       lo de Gypi que no apareció en el banco y el control del saldo.
//   POST { accion: "confirmar", cuenta, filas: [{ fecha, descripcion,
//       comprobante, importe, marca, tipo, contra, entidad?, proveedor_id?,
//       cliente_id?, forzar? }] } → una operación por renglón (origen "banco").
//       Lo que se confirma enseña para la próxima. 13/11: un renglón igual a
//       algo que ya está en la cuenta (mismo importe, hasta 3 días) da 409
//       salvo que venga con forzar ("es otro distinto").
//   13/11 (parte 5): cada renglón sin pareja que coincide con algo que Gypi
//       espera (cheque por debitar o en cartera, orden de pago por
//       transferencia, plazo fijo vencido) trae "pendiente": se completa con
//       su pantalla en vez de cargarse nuevo. "confirmar" recibe también
//       archivo, desde, hasta y movimientos, y deja registrada la carga
//       (migración 188, fin_cargas_banco).
//   13/11 (parte 7): lo mismo sirve para una caja con una planilla (Fecha,
//       Concepto, Ingreso, Egreso). En una caja no se buscan cheques, órdenes
//       ni plazos fijos: esos pasan por el banco.
//   30/11: también la planilla de la aplicación de gastos (Fecha, Hora, Cuenta,
//       Categoría, Ingreso, Gasto, Descripción). La categoría y la otra caja
//       de un pase sugieren tipo y cuenta (se aprenden al confirmar). Si la
//       planilla trae varias cajas responde elegir_de: [{ nombre, n }] y se
//       vuelve a subir con "de".
//   20/11: manda el banco. Un renglón con el mismo día y texto que uno de un
//       extracto anterior pero otro importe (el impuesto a los débitos y
//       créditos o el IVA, que se van sumando en el día) trae "reemplaza": al
//       confirmarlo se anula el viejo. Lo de un extracto anterior que el banco
//       ya no muestra viene en sin_banco con del_banco y se anula con
//       "anular: [id]". Renglones iguales del mismo extracto (comisiones) no
//       son sospechosos, y "emparejadas: [id]" (lo que ya tiene su renglón)
//       no cuenta como repetido. Deshacer la carga entera devuelve lo anulado.
//   20/11: después de "confirmar", si entró la devolución de un plazo fijo
//       con el interés junto, Gypi registra el interés aparte (del registro
//       de plazos fijos) y responde plazos: { intereses, corregidas, interes }.
//   30/11: el débito de un cheque que Gypi ya tiene se reconoce hasta 35
//       días después, y el renglón con capital e interés de un plazo fijo
//       se reconoce contra los dos movimientos de Gypi (op + junto). Si el
//       banco pagó otro interés viene ajuste_interes: { id, de, a }.
//   07/12: el cliente o proveedor de cada renglón se elige en pantalla (la
//       lectura trae clientes y proveedores), y un ingreso se puede repartir
//       entre varios clientes: la fila trae reparto: [{ cliente_id, pct }]
//       (suman 100) y se guarda una operación por cliente; la 1ª lleva la
//       marca y las demás marca:p2, marca:p3… (finanzasReparto.js).
//   22/12 (T5): la lectura trae diario: el saldo de Gypi contra el del banco
//       día por día y los movimientos que lo separan (finanzasSaldoDiario.js).
//       Los saldos del banco quedan guardados al leer (si el extracto es de
//       esta cuenta: la mitad de los renglones ya está en Gypi) o al confirmar.
//   GET ?saldos=X → los saldos guardados del banco contra lo que hoy dice Gypi.
//   GET ?resumen=1 → 22/12 (T7): cada banco en uso con su saldo, hasta qué día
//       está subido el extracto y si coincide (finanzasBancoResumen.js).
//   GET ?cuenta=X → las últimas cargas de esa cuenta. GET ?carga=id → la
//       carga con sus operaciones.
//   POST { accion: "deshacer", id, ops?: [id] } → anula las operaciones de
//       la carga (todas o las elegidas). Si no queda ninguna viva, la carga
//       queda deshecha.
//   POST { accion: "aprender", cuenta, reglas } → suma las reglas que la
//       pantalla sacó del libro (la hoja T-OPERACIONES se lee en el teléfono o
//       la computadora: el libro pesa demasiado para subirlo).
//
// Solo el rol Dueño. Las operaciones van con su pase (la base también lo
// exige); las reglas, en config_sistema con la llave del servidor.
import { NextResponse } from "next/server";
import { sbGet, sbGetAll, sbPatch, sbPost } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { broadcastRefresh } from "../../../lib/broadcast";
import { sesionFinanzas, soloElDueno, errorFinanzas } from "../../../lib/finanzasApi";
import { accionContable } from "../../../lib/finanzasContable";
import { FECHA, hoyAr } from "../../../lib/finanzasOperaciones";
import { marcaBase, operacionesRepartidas, partesDeLista } from "../../../lib/finanzasReparto";
import { idsAnuladosPorCarga, idsParaDeshacer, pendientesDelExtracto } from "../../../lib/finanzasExtractoPendientes";
import { CLAVE_PLAZOS_FIJOS, leerGuardados, leerOpsPlazos, vencidosPendientes } from "../../../lib/finanzasPlazosFijos";
import { registrarInteresesDelBanco } from "../../../lib/finanzasPlazosFijosServidor";
import { cajasDePlanilla, claseDeArchivo, grillaDeArchivo, movimientosDeGrilla, movimientosDePdf } from "../../../lib/finanzasExtracto";
import {
  CHEQUE_DESPUES, CLAVE_REGLAS_BANCO, DIAS_EMPAREJAR, DIAS_SOSPECHA, MAX_MOVIMIENTOS, ORIGEN_BANCO, controlSaldo, emparejarExtracto, entidadDe, juntarReglas,
  operacionDeMovimiento, parecidosEnGypi, reglasDeConfirmados, repetidosEnCuenta, saldoPorOrigen, sugerir,
} from "../../../lib/finanzasBanco";

import { respuestaRepetidos } from "../../../lib/finanzasRepetidos";
import { cotizacionValida, cotizacionVigente } from "../../../lib/cotizacion";
import { repetidosEnBase } from "../../../lib/finanzasRepetidosServidor";
import { registrarOperaciones } from "../../../lib/finanzasMotor";
import { CLAVE_SALDOS_BANCO, controlDiario, juntarSaldos, revisarGuardados, saldosParaGuardar } from "../../../lib/finanzasSaldoDiario";
import { resumenBancos } from "../../../lib/finanzasBancoResumen";

export const runtime = "nodejs";

const MAX_BYTES = 4 * 1024 * 1024;
// 13/11 (parte 7): también una caja (u "otro") se pone al día con una planilla de fecha, concepto, ingreso y egreso
const CON_PLANILLA = new Set(["banco", "caja", "otro"]);
// Todo lo de la operación: desde el extracto se abre su detalle para corregirla o anularla (12/11)
const COLUMNAS = "*";
const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data);
const mover = (fecha, d) => new Date(Date.parse(`${fecha}T12:00:00Z`) + d * 86400000).toISOString().slice(0, 10);

async function nombreEmpleado(sesion) {
  if (!sesion.empleado_id) return null;
  const [emp] = (await leer(sesion, `empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${sesion.empresa_id}&select=nombre&limit=1`)) || [];
  return emp?.nombre ? String(emp.nombre).slice(0, 120) : null;
}

async function leerReglas(sesion) {
  const [fila] = (await sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_REGLAS_BANCO}&select=valor&limit=1`, { sesion, silent: true, fallback: [] })) || [];
  return fila?.valor && typeof fila.valor === "object" ? fila.valor : null;
}

async function guardarReglas(sesion, cuenta, nuevas, actual) {
  const valor = { ...(actual || {}), [cuenta]: juntarReglas(actual?.[cuenta] || {}, nuevas) };
  if (actual) await sbPatch(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_REGLAS_BANCO}`, { valor }, { sesion });
  else await sbPost("config_sistema", { empresa_id: sesion.empresa_id, clave: CLAVE_REGLAS_BANCO, valor }, { sesion });
  return Object.keys(valor[cuenta]).length;
}

async function leerSaldosBanco(sesion) {
  const [fila] = (await sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_SALDOS_BANCO}&select=valor&limit=1`, { sesion })) || [];
  return fila ? fila.valor || {} : null;
}

/** 22/12 (T5): los saldos del banco por día. Son una ayuda: si no se guardan, el extracto sigue igual. */
async function guardarSaldosBanco(sesion, cuenta, saldos) {
  const nuevos = saldosParaGuardar(saldos, hoyAr());
  if (!Object.keys(nuevos).length) return;
  try {
    const actual = await leerSaldosBanco(sesion);
    const valor = juntarSaldos(actual, cuenta, nuevos);
    if (JSON.stringify(valor) === JSON.stringify(actual)) return;
    if (actual) await sbPatch(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_SALDOS_BANCO}`, { valor }, { sesion });
    else await sbPost("config_sistema", { empresa_id: sesion.empresa_id, clave: CLAVE_SALDOS_BANCO, valor }, { sesion });
  } catch {
    // Se guardan con el próximo extracto
  }
}

const FALTA_188 = "Los movimientos se cargaron, pero para que quede registrada la carga (y se pueda deshacer entera) falta correr la migración 188 en Supabase.";
const falta188 = (err) => /fin_cargas_banco/.test(String(err?.message)) && /does not exist|42P01|PGRST20[05]|schema cache/.test(String(err?.message));
const txt = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const idsDe = (v) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, MAX_MOVIMIENTOS);

/** Lo que Gypi espera que pase por el banco: cheques vivos, órdenes sin pagar y plazos vencidos sin registrar. */
async function loQueSeEspera(sesion) {
  const e = sesion.empresa_id;
  const [cheques, ordenes, plazos] = await Promise.all([
    leer(sesion, `fin_cheques?empresa_id=eq.${e}&estado=in.(pendiente,en_cartera)&select=id,clase,estado,numero,beneficiario,recibido_de,librador,fecha_pago,importe,cuenta_banco`, 5000).catch(() => []),
    // 23/11: también las marcadas pagadas sin registrar (esperan el extracto)
    leer(sesion, `fin_ordenes_pago?empresa_id=eq.${e}&or=(estado.in.(borrador,para_aprobar,aprobada,rechazada),generado->>sin_registro.eq.true)&estado=neq.anulada&select=id,numero,proveedor_nombre,fecha,estado,formas,generado,pagada_fecha`, 2000).catch(() => []),
    (async () => {
      const hoy = hoyAr();
      const [tesoreria, cfg] = await Promise.all([
        leer(sesion, `fin_tesoreria?empresa_id=eq.${e}&tipo=eq.plazo_fijo&select=cuenta`),
        sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_PLAZOS_FIJOS}&select=valor&limit=1`, { sesion, silent: true, fallback: [] }),
      ]);
      const guardados = leerGuardados(cfg?.[0]?.valor);
      if (!guardados.length) return [];
      const cuentasPf = tesoreria.map((t) => t.cuenta);
      const { ops, cuentasInteres } = await leerOpsPlazos((path) => leer(sesion, path, 20000), e, cuentasPf, hoy);
      return vencidosPendientes(guardados, ops, cuentasPf, hoy, { cuentasInteres });
    })().catch(() => []),
  ]);
  return { cheques, ordenes, plazos };
}

/** El dólar oficial BNA guardado para ese día o el más cercano antes; si no hay, el de hoy. null si no hay ninguno. */
async function tipoCambioDel(fecha) {
  try {
    const [c] = (await sbGet(`cotizaciones?fecha=lte.${fecha}&select=fecha,usd_ars,fuente&order=fecha.desc&limit=1`, { silent: true, fallback: [] })) || [];
    if (c && cotizacionValida(c.usd_ars)) return { valor: Number(c.usd_ars), fecha: c.fecha, fuente: c.fuente };
    const hoy = await cotizacionVigente();
    return hoy ? { valor: hoy.usd_ars, fecha: hoy.fecha, fuente: hoy.fuente } : null;
  } catch {
    return null;
  }
}

async function bancoDe(sesion, cuenta) {
  const [t] = await leer(sesion, `fin_tesoreria?empresa_id=eq.${sesion.empresa_id}&cuenta=eq.${encodeURIComponent(cuenta)}&select=cuenta,nombre,tipo,moneda,activa&limit=1`);
  return t || null;
}

/** Los textos de cada página del PDF, con su posición. */
async function paginasDelPdf(bytes) {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(bytes);
  const paginas = [];
  for (let i = 1; i <= Math.min(pdf.numPages, 60); i++) {
    const tc = await (await pdf.getPage(i)).getTextContent();
    paginas.push(tc.items.map((it) => ({ str: it.str, x: it.transform?.[4], y: it.transform?.[5], w: it.width })));
  }
  return paginas;
}

async function extractoDe(bytes) {
  if (claseDeArchivo(bytes) === "pdf") return movimientosDePdf(await paginasDelPdf(bytes));
  try {
    return movimientosDeGrilla((await grillaDeArchivo(bytes, { maxFilas: MAX_MOVIMIENTOS + 50, maxCols: 30 })) || []);
  } catch {
    return { movimientos: [], error: "No pude leer ese archivo: probá guardarlo como .xlsx o .csv y subirlo de nuevo." };
  }
}

async function leerExtracto(sesion, request) {
  const e = sesion.empresa_id;
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const cuenta = String(form?.get("cuenta") || "");
  if (!file || typeof file === "string") return NextResponse.json({ error: "Elegí el archivo del extracto" }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "El archivo pesa más de 4 MB" }, { status: 413 });
  const banco = await bancoDe(sesion, cuenta);
  if (!banco || !CON_PLANILLA.has(banco.tipo || "banco")) return NextResponse.json({ error: "Elegí la caja o el banco" }, { status: 400 });
  // 20/11: una cuenta en dólares también: el extracto viene en dólares y se compara en dólares
  const usd = banco.moneda === "USD";

  let ext;
  try {
    ext = await extractoDe(new Uint8Array(await file.arrayBuffer()));
  } catch {
    return NextResponse.json({ error: "No pude leer el archivo. Probá con el Excel o el PDF que baja el banco." }, { status: 400 });
  }
  if (ext.error) return NextResponse.json({ error: ext.error }, { status: 400 });
  // 30/11: la planilla con varias cajas (columna Cuenta): solo los renglones de la que se eligió
  const cajasPlanilla = cajasDePlanilla(ext.movimientos);
  if (cajasPlanilla.length > 1) {
    const de = txt(form?.get("de"), 120);
    if (!de || !cajasPlanilla.some((x) => x.nombre === de)) {
      return NextResponse.json({ ok: true, elegir_de: cajasPlanilla, archivo: txt(file.name, 200) || null });
    }
    ext = { ...ext, movimientos: ext.movimientos.filter((m) => m.de === de), saldo_anterior: null, saldo_final: null };
  }
  if (!ext.movimientos.length) return NextResponse.json({ error: "No encontré movimientos en el archivo" }, { status: 400 });
  if (ext.movimientos.length > MAX_MOVIMIENTOS) return NextResponse.json({ error: `Hasta ${MAX_MOVIMIENTOS} movimientos por vez: subí un mes por vez` }, { status: 400 });

  const fechas = ext.movimientos.map((m) => m.fecha).sort();
  const desde = mover(fechas[0], -DIAS_EMPAREJAR);
  const hasta = mover(fechas[fechas.length - 1], DIAS_EMPAREJAR);
  const c = encodeURIComponent(`"${cuenta.replace(/"/g, "")}"`);
  // Toda la cuenta hasta el fin del extracto: para el saldo de Gypi y los repetidos
  const [todas, reglasTodas, proveedores, clientes, espera] = await Promise.all([
    leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&fecha=lte.${hasta}&or=(cuenta_debe.in.(${c}),cuenta_haber.in.(${c}))&select=${COLUMNAS}&order=fecha.asc,id.asc`, 50000),
    leerReglas(sesion),
    leer(sesion, `proveedores?empresa_id=eq.${e}&select=id,nombre&order=nombre.asc`, 5000).catch(() => []),
    leer(sesion, `fin_clientes?empresa_id=eq.${e}&select=id,nombre,alias,activo,unido_a&order=nombre.asc`, 5000).catch(() => []),
    // Cheques, órdenes por transferencia y plazos fijos pasan por el banco, no por una caja
    (banco.tipo || "banco") === "banco" && !usd ? loQueSeEspera(sesion) : {},
  ]);
  const reglas = reglasTodas?.[cuenta] || {};
  // 30/11: el débito de un cheque llega hasta 35 días después de lo que dice Gypi
  const desdeCheque = mover(fechas[0], -CHEQUE_DESPUES);
  const operaciones = todas.filter((o) => o.fecha >= (o.origen === "cheque" ? desdeCheque : desde));
  // 22/12 (T1): el renglón de un plazo fijo se busca por su número en toda la cuenta
  const { filas, sin_banco } = emparejarExtracto(ext.movimientos, operaciones, cuenta, { usd, todas });
  const parecidos = parecidosEnGypi(filas, sin_banco, cuenta, usd);
  const pendientes = pendientesDelExtracto(filas, { ...espera, cuenta });
  const finExtracto = ext.hasta || fechas[fechas.length - 1];
  const ops = (o) => (o ? { ...o, empresa_id: undefined } : null);
  // 22/12 (T5): el saldo día por día. Si los renglones no llegan al saldo final, el archivo está incompleto y no se compara
  const control = controlSaldo(ext);
  const diario = control?.ok ? controlDiario(ext, filas, todas, cuenta, { usd, parecidos }) : null;
  // La mitad ya en Gypi: el extracto es de esta cuenta (si no, los saldos se guardan al confirmar)
  if (diario && banco.tipo === "banco" && filas.filter((f) => f.op).length * 2 >= filas.length) await guardarSaldosBanco(sesion, cuenta, diario.saldos);
  return NextResponse.json({
    ok: true,
    archivo: txt(file.name, 200) || null,
    banco: { cuenta: banco.cuenta, nombre: banco.nombre, moneda: usd ? "USD" : "ARS" },
    // En dólares: el tipo de cambio sugerido (dólar oficial BNA del último día del extracto o el más cercano antes)
    tipo_cambio: usd ? await tipoCambioDel(ext.hasta || fechas[fechas.length - 1]) : null,
    cuenta_extracto: ext.cuenta || null,
    desde: ext.desde || fechas[0], hasta: ext.hasta || fechas[fechas.length - 1],
    control,
    diario: diario && { ...diario, dias: diario.dias.map((x) => ({ ...x, causas: x.causas.map((k) => (k.op ? { ...k, op: ops(k.op) } : k)) })) },
    reglas: Object.keys(reglas).length,
    filas: filas.map((f, i) => {
      // 20/11: el renglón que corrige uno de un extracto anterior se carga como aquel
      const r = f.reemplaza;
      const s = f.op ? null : r?.tipo && r?.cuenta_debe ? { tipo: r.tipo, contra: r.cuenta_debe === cuenta ? r.cuenta_haber : r.cuenta_debe, por: "reemplaza", entidad: r.entidad || null } : sugerir(f, reglas);
      return {
        fecha: f.fecha, comprobante: f.comprobante, descripcion: f.descripcion, importe: f.importe, marca: f.marca,
        categoria: f.categoria || null, otra: f.otra || null,
        op: ops(f.op), junto: f.junto ? f.junto.map(ops) : null, repartida: f.repartida ? f.repartida.map(ops) : null, ajuste_interes: f.ajuste_interes || null, ya: f.ya, reemplaza: ops(r), parecido: ops(parecidos.get(i)), pendiente: pendientes.get(i) || null,
        sospecha: f.sospecha ? { nivel: f.sospecha.nivel, motivo: f.sospecha.motivo, parecida: ops(f.sospecha.parecida) } : null,
        sugerencia: s ? { tipo: s.tipo, contra: s.contra, por: s.por, ...entidadDe(s.entidad, { proveedores, clientes }), ...(r?.proveedor_id ? { proveedor_id: r.proveedor_id } : {}), ...(r?.cliente_id ? { cliente_id: r.cliente_id } : {}) } : null,
      };
    }),
    sin_banco: sin_banco.map(ops),
    // Cómo se arma el saldo de Gypi al último día del extracto, y lo que parece cargado dos veces
    saldo_gypi: saldoPorOrigen(todas, cuenta, finExtracto, usd),
    repetidos: repetidosEnCuenta(todas, cuenta, { usd }).map((g) => ({ ...g, ops: g.ops.map(ops) })),
    // 07/12: para elegir o corregir de quién es cada renglón
    clientes: clientes.filter((x) => !x.unido_a).map((x) => ({ id: x.id, nombre: x.nombre, activo: x.activo })),
    proveedores: proveedores.map((x) => ({ id: x.id, nombre: x.nombre })),
  });
}

async function confirmar(sesion, d) {
  const e = sesion.empresa_id;
  const cuenta = String(d.cuenta || "");
  const filas = Array.isArray(d.filas) ? d.filas : [];
  // 20/11: lo de un extracto anterior que el banco corrigió (reemplaza) o ya no muestra (anular) se anula
  const pedidasAnular = idsDe([...(Array.isArray(d.anular) ? d.anular : []), ...filas.map((f) => f?.reemplaza)]);
  if (!filas.length && !pedidasAnular.length) return NextResponse.json({ error: "Elegí qué movimientos cargar" }, { status: 400 });
  if (filas.length > MAX_MOVIMIENTOS) return NextResponse.json({ error: `Hasta ${MAX_MOVIMIENTOS} movimientos por vez` }, { status: 400 });
  const banco = await bancoDe(sesion, cuenta);
  if (!banco) return NextResponse.json({ error: "Elegí la cuenta del banco" }, { status: 400 });
  const [tipos, cuentas] = await Promise.all([
    leer(sesion, `fin_tipos_operacion?empresa_id=eq.${e}&select=codigo,activo`),
    leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,activa`),
  ]);
  const hayTipo = new Set(tipos.filter((t) => t.activo !== false).map((t) => t.codigo));
  const hayCuenta = new Set(cuentas.filter((c) => c.activa !== false).map((c) => c.codigo));
  // 20/11: en una cuenta en dólares cada renglón va en dólares, con el tipo de cambio para los informes en pesos
  const usd = banco.moneda === "USD";
  const tc = Number(d.tipo_cambio);
  if (usd && filas.length && !cotizacionValida(tc)) return NextResponse.json({ error: "Falta el tipo de cambio para pasar los dólares a pesos" }, { status: 400 });
  const dolares = usd ? { tipo_cambio: tc } : null;
  // 07/12: los clientes, solo si algún ingreso viene repartido
  const conReparto = filas.some((f) => Array.isArray(f?.reparto) && f.reparto.length > 1);
  const clientes = conReparto ? await leer(sesion, `fin_clientes?empresa_id=eq.${e}&unido_a=is.null&select=id,nombre&order=id.asc`, 5000) : [];
  const ops = [];
  const conHechoDespues = new Map();
  for (const [i, f] of filas.entries()) {
    const imp = Number(f?.importe);
    if (!FECHA.test(String(f?.fecha || "")) || !Number.isFinite(imp) || Math.abs(imp) < 0.01 || Math.abs(imp) >= 1e13) {
      return NextResponse.json({ error: `Renglón ${i + 1}: falta la fecha o el importe` }, { status: 400 });
    }
    if (!/^[0-9a-z:]{6,60}$/.test(String(f?.marca || ""))) return NextResponse.json({ error: `Renglón ${i + 1}: volvé a subir el extracto` }, { status: 400 });
    if (!hayTipo.has(f?.tipo)) return NextResponse.json({ error: `Renglón ${i + 1}: elegí el tipo de operación` }, { status: 400 });
    if (!hayCuenta.has(f?.contra) || f.contra === cuenta) return NextResponse.json({ error: `Renglón ${i + 1}: elegí la cuenta de enfrente` }, { status: 400 });
    const op = operacionDeMovimiento({ ...f, importe: imp }, cuenta, dolares);
    // 22/12 (T1): el renglón que reemplaza a uno anterior toma su marca de plazo
    // fijo recién cuando el anterior se anula (si no, la base lo vería repetido)
    if (op.hecho && f?.reemplaza) { conHechoDespues.set(op.origen_id, op.hecho); delete op.hecho; }
    if (Array.isArray(f?.reparto) && f.reparto.length > 1) {
      if (imp < 0) return NextResponse.json({ error: `Renglón ${i + 1}: solo un ingreso se reparte entre clientes` }, { status: 400 });
      const { partes, error } = partesDeLista(f.reparto, clientes);
      if (error) return NextResponse.json({ error: `Renglón ${i + 1}: ${error}` }, { status: 400 });
      ops.push(...operacionesRepartidas(op, partes));
    } else ops.push(op);
  }
  // Lo que ya se cargó desde otro extracto no se repite
  // 07/12: las partes de un ingreso repartido se miran por la marca del renglón
  const marcas = [...new Set(ops.map((o) => marcaBase(o.origen_id)))].map((m) => `"${m}"`);
  const ya = new Set();
  for (let i = 0; i < marcas.length; i += 200) {
    const r = await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_BANCO}&anulada_at=is.null&origen_id=in.(${encodeURIComponent(marcas.slice(i, i + 200).join(","))})&select=origen_id`);
    r.forEach((o) => ya.add(o.origen_id));
  }
  const nuevas = ops.filter((o) => !ya.has(marcaBase(o.origen_id)));
  // Lo que se cuenta son renglones del banco, no partes
  const renglones = (lista) => new Set(lista.map((o) => marcaBase(o.origen_id))).size;
  // Solo se anula lo que vino de un extracto, de esta cuenta, vivo y dentro de las fechas del extracto
  let anular = [];
  if (pedidasAnular.length) {
    const c = encodeURIComponent(`"${cuenta.replace(/"/g, "")}"`);
    const r = await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_BANCO}&anulada_at=is.null&id=in.(${pedidasAnular.join(",")})&or=(cuenta_debe.in.(${c}),cuenta_haber.in.(${c}))&select=id,fecha`);
    const desde = FECHA.test(String(d.desde || "")) ? d.desde : null;
    const hasta = FECHA.test(String(d.hasta || "")) ? d.hasta : null;
    const validas = r.filter((o) => (!desde || o.fecha >= desde) && (!hasta || o.fecha <= hasta));
    if (validas.length !== pedidasAnular.length) return NextResponse.json({ error: "Algo de Gypi cambió mientras revisabas: volvé a subir el extracto" }, { status: 409 });
    anular = validas.map((o) => Number(o.id));
  }
  // 13/11: lo que se parece a algo ya cargado en esta cuenta (mismo importe,
  // hasta 3 días) solo entra con "es otro distinto" en ese renglón
  const forzadas = new Set(filas.filter((f) => f?.forzar === true).map((f) => String(f.marca)));
  // 20/11: lo que ya tiene su renglón en este extracto (emparejadas) y lo que se anula no cuentan como repetido
  const { repetidos, nombres } = await repetidosEnBase(sesion, nuevas, { tesoreria: [banco], excluir: [...idsDe(d.emparejadas), ...anular] });
  const sinOk = repetidos.filter((r) => !forzadas.has(marcaBase(nuevas[r.i].origen_id)));
  if (sinOk.length) {
    return NextResponse.json({
      ...respuestaRepetidos(sinOk, nombres),
      error: `${sinOk.length === 1 ? "Un movimiento se parece" : `${sinOk.length} movimientos se parecen`} a lo que ya está en Gypi (mismo importe, ${DIAS_SOSPECHA} días o menos). Volvé a subir el extracto y tildá "Es otro distinto" solo en los que de verdad faltan.`,
      marcas: [...new Set(sinOk.map((r) => marcaBase(nuevas[r.i].origen_id)))],
    }, { status: 409 });
  }
  const ahora = new Date().toISOString();
  const quien = await nombreEmpleado(sesion);
  // 07/12 (H2f): por el motor único (los repetidos ya se miraron arriba, renglón por renglón)
  const ids = [];
  const idPorMarca = new Map();
  if (nuevas.length) {
    const r = await registrarOperaciones(sesion, nuevas.map((o) => ({ ...o, created_at: ahora })), { quien, avisar: false });
    if (r.respuesta) return r.respuesta;
    ids.push(...r.filas.map((o) => Number(o.id)).filter(Boolean));
    r.filas.forEach((o) => { if (o?.origen_id && o?.id) idPorMarca.set(o.origen_id, Number(o.id)); });
  }
  // Lo nuevo ya entró: recién ahora se anula lo que el banco corrigió o ya no muestra
  let anuladas = 0;
  for (let i = 0; i < anular.length; i += 200) {
    const r = await sbPatch(`fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_BANCO}&anulada_at=is.null&id=in.(${anular.slice(i, i + 200).join(",")})`,
      { anulada_at: ahora, anulada_por_nombre: quien ? `${quien} (como dice el banco)`.slice(0, 120) : "Gypi (como dice el banco)", updated_at: ahora }, { sesion });
    anuladas += Array.isArray(r) ? r.length : 0;
  }
  // 22/12 (T1): la marca del plazo fijo pasa al renglón nuevo. Sin la 254 no hay columna: no pasa nada
  if (conHechoDespues.size && idPorMarca.size) {
    for (const [marca, hecho] of conHechoDespues) {
      const id = idPorMarca.get(marca);
      if (!id) continue;
      await sbPatch(`fin_operaciones?empresa_id=eq.${e}&id=eq.${id}`, { hecho }, { sesion }).catch(() => null);
    }
  }
  // 13/11 (parte 5, migración 188): la carga queda registrada para poder deshacerla.
  // 20/11: lo anulado va en op_ids con signo menos, así deshacer la carga entera lo devuelve
  let carga = null;
  let aviso = null;
  if (nuevas.length || anular.length) {
    try {
      const [fila] = (await sbPost("fin_cargas_banco", {
        empresa_id: e, cuenta, archivo: txt(d.archivo, 200) || null,
        desde: FECHA.test(String(d.desde || "")) ? d.desde : null, hasta: FECHA.test(String(d.hasta || "")) ? d.hasta : null,
        movimientos: Math.max(Number.isInteger(d.movimientos) ? d.movimientos : 0, filas.length), cargadas: renglones(nuevas), op_ids: [...ids, ...anular.map((n) => -n)],
        cargada_por_nombre: quien, created_at: ahora, updated_at: ahora,
      }, { sesion })) || [];
      carga = fila?.id || null;
    } catch (err) {
      if (!falta188(err)) throw err;
      aviso = FALTA_188;
    }
  }
  // Lo confirmado enseña para el próximo extracto
  try {
    // 07/12: un ingreso repartido no enseña un cliente (fue de varios)
    await guardarReglas(sesion, cuenta, reglasDeConfirmados(filas.map((f) => ({ ...f, importe: Number(f.importe), ...(Array.isArray(f.reparto) && f.reparto.length > 1 ? { entidad: null } : {}) }))), await leerReglas(sesion));
  } catch {
    // Las reglas son una ayuda: si no se guardan, las operaciones ya están
  }
  if (d.saldos && banco.tipo === "banco") await guardarSaldosBanco(sesion, cuenta, d.saldos);
  if (nuevas.length || anuladas) broadcastRefresh(e, "fin_operaciones");
  // 20/11: si vino la devolución de un plazo fijo (capital e interés juntos),
  // el interés se registra solo, aparte, con el importe del registro de
  // plazos fijos. El saldo del banco no cambia. Si falla, lo cargado ya está.
  // En dólares no: el registro de plazos fijos compara en pesos.
  let plazos = null;
  if (nuevas.length && banco.tipo === "banco" && !usd) {
    try {
      const r = await registrarInteresesDelBanco(sesion, { quien });
      if (r.cargadas || r.corregidas) plazos = { intereses: r.cargadas, corregidas: r.corregidas, interes: r.interes };
    } catch {
      // Queda el botón "Registrar" de Finanzas → Plazos fijos
    }
  }
  return NextResponse.json({ ok: true, cargadas: renglones(nuevas), repetidas: renglones(ops) - renglones(nuevas), anuladas, carga, aviso, plazos });
}

async function deshacer(sesion, d) {
  const e = sesion.empresa_id;
  const id = Number(d.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Falta la carga" }, { status: 400 });
  const [carga] = (await leer(sesion, `fin_cargas_banco?id=eq.${id}&empresa_id=eq.${e}&select=*&limit=1`)) || [];
  if (!carga) return NextResponse.json({ error: "No encontré esa carga" }, { status: 404 });
  const ids = idsParaDeshacer(carga, Array.isArray(d.ops) ? d.ops : null);
  // 20/11: deshacer la carga entera devuelve lo que esa carga había anulado "como dice el banco"
  const devolver = Array.isArray(d.ops) ? [] : idsAnuladosPorCarga(carga);
  if (!ids.length && !devolver.length) return NextResponse.json({ error: "Elegí qué movimientos deshacer" }, { status: 400 });
  const ahora = new Date().toISOString();
  const quien = await nombreEmpleado(sesion);
  let anuladas = 0;
  for (let i = 0; i < ids.length; i += 200) {
    const r = await sbPatch(`fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_BANCO}&anulada_at=is.null&id=in.(${ids.slice(i, i + 200).join(",")})`,
      { anulada_at: ahora, anulada_por_nombre: quien, updated_at: ahora }, { sesion });
    anuladas += Array.isArray(r) ? r.length : 0;
  }
  // ¿Queda alguna viva de la carga?
  const todas = idsParaDeshacer(carga);
  let vivas = 0;
  for (let i = 0; i < todas.length; i += 200) {
    vivas += (await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&id=in.(${todas.slice(i, i + 200).join(",")})&select=id`)).length;
  }
  for (let i = 0; i < devolver.length; i += 200) {
    await sbPatch(`fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_BANCO}&id=in.(${devolver.slice(i, i + 200).join(",")})`,
      { anulada_at: null, anulada_por_nombre: null, updated_at: ahora }, { sesion });
  }
  if (!vivas) await sbPatch(`fin_cargas_banco?id=eq.${id}&empresa_id=eq.${e}`, { deshecha_at: ahora, deshecha_por_nombre: quien, updated_at: ahora }, { sesion });
  if (anuladas || devolver.length) broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true, anuladas, devueltas: devolver.length, vivas, deshecha: !vivas });
}

/** 22/12 (T7): los bancos en uso, para la pantalla Banco. */
async function resumen(sesion) {
  const e = sesion.empresa_id;
  const tesoreria = await leer(sesion, `fin_tesoreria?empresa_id=eq.${e}&tipo=eq.banco&select=cuenta,nombre,tipo,moneda,activa&order=nombre.asc`);
  if (!tesoreria.length) return [];
  const lista = encodeURIComponent(tesoreria.map((t) => `"${String(t.cuenta).replace(/"/g, "")}"`).join(","));
  const [operaciones, cargas, saldos] = await Promise.all([
    leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&or=(cuenta_debe.in.(${lista}),cuenta_haber.in.(${lista}))&select=id,fecha,total,total_ars,cuenta_debe,cuenta_haber&order=fecha.asc,id.asc`, 60000),
    leer(sesion, `fin_cargas_banco?empresa_id=eq.${e}&cuenta=in.(${lista})&deshecha_at=is.null&select=cuenta,hasta&order=id.asc`).catch((err) => { if (falta188(err)) return []; throw err; }),
    leerSaldosBanco(sesion),
  ]);
  return resumenBancos({ tesoreria, operaciones, cargas, saldos, hoy: hoyAr() });
}

export async function GET(request) {
  const { sesion, response } = await sesionFinanzas(request);
  if (response) return response;
  const e = sesion.empresa_id;
  const q = new URL(request.url).searchParams;
  try {
    const id = Number(q.get("carga"));
    if (Number.isInteger(id) && id > 0) {
      const [carga] = (await leer(sesion, `fin_cargas_banco?id=eq.${id}&empresa_id=eq.${e}&select=*&limit=1`)) || [];
      if (!carga) return NextResponse.json({ error: "No encontré esa carga" }, { status: 404 });
      const ids = idsParaDeshacer(carga);
      const operaciones = [];
      for (let i = 0; i < ids.length; i += 200) {
        operaciones.push(...(await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&id=in.(${ids.slice(i, i + 200).join(",")})&select=id,fecha,tipo,entidad,descripcion,total,cuenta_debe,cuenta_haber,anulada_at&order=fecha.asc,id.asc`)));
      }
      return NextResponse.json({ carga, operaciones });
    }
    if (q.get("resumen")) return NextResponse.json({ bancos: await resumen(sesion) });
    const deSaldos = txt(q.get("saldos"), 40);
    if (deSaldos) {
      const [banco, valor] = await Promise.all([bancoDe(sesion, deSaldos), leerSaldosBanco(sesion)]);
      const guardados = valor?.[deSaldos];
      if (!banco || !guardados) return NextResponse.json({ control: null });
      const c = encodeURIComponent(`"${deSaldos.replace(/"/g, "")}"`);
      const operaciones = await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&or=(cuenta_debe.in.(${c}),cuenta_haber.in.(${c}))&select=id,fecha,total,total_ars,cuenta_debe,cuenta_haber&order=fecha.asc,id.asc`, 50000);
      return NextResponse.json({ control: revisarGuardados(guardados, operaciones, deSaldos, banco.moneda === "USD") });
    }
    const cuenta = txt(q.get("cuenta"), 40);
    if (!cuenta) return NextResponse.json({ error: "Falta la cuenta" }, { status: 400 });
    const cargas = await leer(sesion, `fin_cargas_banco?empresa_id=eq.${e}&cuenta=eq.${encodeURIComponent(cuenta)}&select=id,cuenta,archivo,desde,hasta,movimientos,cargadas,cargada_por_nombre,deshecha_at,deshecha_por_nombre,created_at&order=created_at.desc&limit=30`, 30)
      .catch((err) => {
        if (falta188(err)) return null;
        throw err;
      });
    return NextResponse.json({ cargas: cargas || [], falta_migracion: cargas === null });
  } catch (err) {
    return errorFinanzas(err, "banco GET");
  }
}

async function aprender(sesion, d) {
  const e = sesion.empresa_id;
  const cuenta = String(d.cuenta || "");
  if (!(await bancoDe(sesion, cuenta))) return NextResponse.json({ error: "Elegí la cuenta del banco" }, { status: 400 });
  const entrada = d.reglas && typeof d.reglas === "object" && !Array.isArray(d.reglas) ? d.reglas : null;
  if (!entrada) return NextResponse.json({ error: "No hay nada para aprender" }, { status: 400 });
  // Solo lo que tiene la forma de una regla
  const reglas = {};
  for (const [k, r] of Object.entries(entrada).slice(0, 2000)) {
    if (!/^[+-].{1,120}$/.test(k) || typeof r?.tipo !== "string" || typeof r?.contra !== "string") continue;
    reglas[k] = { tipo: r.tipo.slice(0, 80), contra: r.contra.slice(0, 40), ...(r.entidad ? { entidad: String(r.entidad).slice(0, 120) } : {}), n: Number(r.n) || 1 };
  }
  const total = await guardarReglas(sesion, cuenta, reglas, await leerReglas(sesion));
  return NextResponse.json({ ok: true, reglas: total });
}

export async function POST(request) {
  const { sesion, response } = await sesionFinanzas(request);
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  try {
    if (String(request.headers.get("content-type") || "").includes("multipart/form-data")) return await leerExtracto(sesion, request);
    const d = await request.json().catch(() => null);
    if (!d || typeof d !== "object") return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
    // P1 parte 2 (20/12): Administración contable sube y confirma extractos; deshacer una carga, el Dueño
    if (!accionContable("banco", d.accion, sesion)) return soloElDueno(sesion, "Deshacer una carga del banco");
    if (d.accion === "confirmar") return await confirmar(sesion, d);
    if (d.accion === "aprender") return await aprender(sesion, d);
    if (d.accion === "deshacer") return await deshacer(sesion, d);
    return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });
  } catch (err) {
    return errorFinanzas(err, "banco");
  }
}
