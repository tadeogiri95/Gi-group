// app/lib/finanzasLibro.js — Finanzas, parte F2c: Gypi alimenta el libro
// contable (Google Sheets). Sin migración: la clave del script va en
// config_sistema ("finanzas_libro"), como la planilla MRP y el Plan de trabajo.
//
// Un script de Apps Script en el libro le pide a Gypi cada 15 minutos lo que
// se cargó acá y lo deja en las hojas, como si se hubiera cargado a mano:
//   - T-OPERACIONES: cada operación de Gypi es un renglón con
//     referencia_externa "GY-F-<id>". Las cuentas van por nombre en
//     cuenta_debe_override / cuenta_haber_override (el libro las busca en
//     dim_plan_cuentas). Si la operación cambia (otro tipo), se reescribe; si
//     se anula, el renglón se borra. Los saldos iniciales no se mandan: salieron
//     del libro.
//   - R-CHEQUES: cada cheque cargado en Gypi es un renglón con id_op_origen
//     "GY-C-<id>" y el estado como lo usa el libro (ACTIVO, ENTREGADO, PAGADO,
//     RECHAZADO). Los que se copiaron del libro no se repiten: solo se les
//     actualiza el estado y "ENTREGADO A" (se buscan por el número de renglón).
// Las fórmulas del libro (Total, mes, cuentas finales, flujo) se copian del
// renglón de arriba: el script nunca escribe encima de una fórmula.
//
// Libro como copia completa de Gypi (19/11, pedido de Tadeo: "Gypi es el único
// lugar donde se carga"). Cuando el Dueño lo pide (Configuración → Pasar Gypi
// al libro), espejo_completo_at queda en config_sistema y:
//   - también se mandan lo que vino del libro y los saldos iniciales, para que
//     al corregirlos en Gypi el libro se entere;
//   - el script reescribe T-OPERACIONES entera una sola vez: antes deja una
//     copia de respaldo (hoja que termina en "_bk_espejo_"), agrega todo lo de
//     Gypi en orden de fecha con las fórmulas del libro y borra los renglones
//     de antes;
//   - el Histórico del libro ya no se vuelve a pasar (pisaría lo de Gypi).
//   - E2 (auditoría 04/12): T-OPERACIONES y R-CHEQUES quedan protegidas en
//     modo "solo advertencia" (gypiLibroSoloLectura_): a mano se puede, pero
//     Google avisa antes. Gypi queda como único libro desde esa fecha.
// Siempre: la entidad de un cobro es el cliente elegido (no solo el nombre
// escrito) y las operaciones en dólares llevan su tipo de cambio.
export { generarClave, empresaDeClave, claveValida } from "./planillaMrp";
import { COLUMNAS_MANUAL, NOTA_MANUAL } from "./finanzasLibroManual";

export const CLAVE_LIBRO_FIN = "finanzas_libro";
export const PREFIJO_OPERACION = "GY-F-";
export const PREFIJO_CHEQUE = "GY-C-";

const TIPO_LIBRO = {
  echeq_diferido: "E-CHEQ PAGO DIFERIDO",
  echeq_comun: "E-CHEQ COMÚN",
  cheque_diferido: "CHEQUE PAGO DIFERIDO",
  cheque_fisico: "CHEQUE FÍSICO",
};
const ESTADO_LIBRO = {
  pendiente: "ACTIVO", en_cartera: "ACTIVO", entregado: "ENTREGADO",
  debitado: "PAGADO", depositado: "PAGADO", rechazado: "RECHAZADO", anulado: "ANULADO",
};

const n2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const txt = (v, max = 500) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const fechaAr = (iso) => (iso ? new Date(new Date(iso).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10) : "");
/** Marca de versión: cambia cada vez que la fila cambia en Gypi. */
const version = (x) => String(x.updated_at || x.created_at || "");

/** Estado del cheque como lo escribe el libro. */
export const estadoLibro = (estado) => ESTADO_LIBRO[estado] || String(estado || "").toUpperCase();

/**
 * El renglón de T-OPERACIONES de una operación de Gypi.
 * @returns {{ id: number, v: string, valores: object }}
 */
export function filaOperacion(op, { cuentas = new Map(), proveedores = new Map(), proyectos = new Map(), clientes = new Map() } = {}) {
  const descripcion = [op.descripcion, op.referencia ? `Ref. ${op.referencia}` : null].filter(Boolean).join(" · ");
  return {
    id: op.id,
    v: version(op),
    valores: {
      fecha: op.fecha,
      usuario: txt(op.cargada_por_nombre, 120) || "Gypi",
      tipo: op.tipo,
      // El proveedor o el cliente de la lista; si no, el nombre escrito
      entidad: txt(proveedores.get(Number(op.proveedor_id)) || clientes.get(Number(op.cliente_id)) || op.entidad, 120),
      proyecto: op.proyecto_id ? txt(proyectos.get(Number(op.proyecto_id)), 60) : "",
      centro_costo: txt(op.centro_costo, 60),
      neto: n2(op.neto),
      impuestos: n2((Number(op.iva) || 0) + (Number(op.otros_impuestos) || 0)),
      moneda: op.moneda || "ARS",
      tc: op.moneda === "USD" && Number(op.tipo_cambio) > 0 ? Number(op.tipo_cambio) : "",
      // Por nombre: el libro las convierte a código con dim_plan_cuentas
      debe: cuentas.get(op.cuenta_debe) || op.cuenta_debe,
      haber: cuentas.get(op.cuenta_haber) || op.cuenta_haber,
      descripcion: txt(descripcion),
      referencia: `${PREFIJO_OPERACION}${op.id}`,
      estado: op.estado === "para_revisar" ? "" : "CONFIRMADO",
    },
  };
}

/** El renglón de R-CHEQUES de un cheque cargado en Gypi. */
export function filaCheque(ch, { empresa = "", proveedores = new Map() } = {}) {
  const propio = ch.clase === "propio";
  return {
    id: ch.id,
    v: version(ch),
    valores: {
      fecha_transac: fechaAr(ch.created_at) || ch.fecha_emision || ch.fecha_pago,
      fecha_emision: ch.fecha_emision || "",
      tipo: TIPO_LIBRO[ch.tipo] || "",
      librador: txt(propio ? empresa || ch.librador : ch.librador || ch.recibido_de, 120),
      banco: txt(ch.banco, 60),
      beneficiario: txt(propio ? ch.beneficiario || proveedores.get(Number(ch.proveedor_id)) : ch.beneficiario || empresa, 120),
      numero: txt(ch.numero, 40),
      vencimiento: ch.fecha_pago,
      monto: n2(ch.importe),
      estado: estadoLibro(ch.estado),
      entregado_a: ch.estado === "entregado" ? txt(ch.entregado_a || proveedores.get(Number(ch.proveedor_id)), 120) : "",
      referencia: `${PREFIJO_CHEQUE}${ch.id}`,
    },
  };
}

/**
 * Lo que el script baja al libro.
 * @returns {{ operaciones: object[], cheques: object[], cheques_libro: { ref: string, estado: string, entregado_a: string }[] }}
 */
export function datosParaLibro({ operaciones = [], cheques = [], cuentas = [], proveedores = [], proyectos = [], clientes = [], empresa = "", tiposNuevos = null, cambiosCuentas = null, espejoCompleto = null } = {}) {
  const ctx = {
    cuentas: new Map(cuentas.map((c) => [c.codigo, c.nombre])),
    proveedores: new Map(proveedores.map((p) => [Number(p.id), p.nombre])),
    proyectos: new Map(proyectos.map((p) => [Number(p.id), p.ot])),
    clientes: new Map(clientes.map((c) => [Number(c.id), c.nombre])),
    empresa,
  };
  return {
    operaciones: operaciones
      // Lo que vino del libro (saldos y renglones pasados a Gypi) no vuelve,
      // salvo con el libro como copia completa de Gypi (19/11)
      .filter((op) => !op.anulada_at && (espejoCompleto || (op.origen !== "saldo_inicial" && op.origen !== "libro")))
      .map((op) => filaOperacion(op, ctx)),
    // La reescritura de T-OPERACIONES entera (una vez por versión)
    ...(espejoCompleto ? { espejo_completo: { version: String(espejoCompleto) } } : {}),
    // Los anulados cargados en Gypi no van (si ya estaban, el script los borra)
    cheques: cheques.filter((ch) => ch.origen !== "libro" && ch.estado !== "anulado").map((ch) => filaCheque(ch, ctx)),
    cheques_libro: cheques
      .filter((ch) => ch.origen === "libro" && ch.referencia)
      .map((ch) => ({ ref: String(ch.referencia), estado: estadoLibro(ch.estado), entregado_a: ch.estado === "entregado" ? txt(ch.entregado_a || ctx.proveedores.get(Number(ch.proveedor_id)), 120) : "" })),
    // Los tipos nuevos (parte 2): el script los suma a dim_tipos_op y
    // dim_flujo, y con reescribir = true pasa T-OPERACIONES una vez
    ...(tiposNuevos ? { tipos_nuevos: tiposNuevos } : {}),
    // Los cambios de cuentas aprobados el 11/11 (el script los aplica una vez por versión)
    ...(cambiosCuentas ? { cambios_cuentas: cambiosCuentas } : {}),
  };
}

/**
 * ¿Se puede pasar el libro a copia completa de Gypi? Hace falta que el
 * script ya corra, que el Histórico del libro esté pasado (si no, al
 * reescribir T-OPERACIONES se perderían renglones que Gypi no tiene) y que no
 * queden renglones cargados a mano en el libro sin incorporar ni ignorar.
 * @param {{ cfg: object|null, hayHistorico: boolean }} d
 * @returns {{ ok: boolean, motivo?: string }}
 */
export function requisitosEspejo({ cfg, hayHistorico }) {
  if (!cfg?.hash) return { ok: false, motivo: "Primero conectá el libro: generá el código y pegalo en Apps Script." };
  if (!cfg.ultima_lectura) return { ok: false, motivo: "El script del libro todavía no corrió. Esperá la primera vuelta (hasta 15 minutos)." };
  if (!hayHistorico) return { ok: false, motivo: "Primero pasá el Histórico del libro a Gypi (Configuración → 📚 Histórico del libro): si no, al reescribir el libro se perderían renglones que Gypi no tiene." };
  const pendientes = Number(cfg.manuales?.total) || 0;
  if (pendientes > 0) return { ok: false, motivo: `Hay ${pendientes} ${pendientes === 1 ? "renglón cargado" : "renglones cargados"} a mano en el libro que Gypi no tiene. Incorporalos o ignoralos antes (Contabilidad → Libro de Google).` };
  return { ok: true };
}

const lista = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);

/**
 * Lo que el script cuenta de cada vuelta (12/11), limpio para guardar:
 * errores y avisos como texto, los repetidos que encontró en T-OPERACIONES
 * (renglones sin marca de Gypi iguales al de arriba) y los que borró.
 */
export function estadoValido(d = {}) {
  const repetido = (r) => ({
    fila: Math.trunc(Number(r?.fila)), copias: Math.trunc(Number(r?.copias)), firma: txt(r?.firma, 400),
    fecha: txt(r?.fecha, 30), descripcion: txt(r?.descripcion, 200), total: txt(r?.total, 40),
  });
  const bueno = (r) => r.fila >= 2 && r.copias >= 1 && r.copias <= 5000 && r.firma;
  return {
    errores: lista(d.errores, 10).map((x) => txt(x, 500)).filter(Boolean),
    avisos: lista(d.avisos, 50).map((x) => txt(x, 300)).filter(Boolean),
    repetidos: lista(d.repetidos, 200).map(repetido).filter(bueno),
    borrados: lista(d.borrados, 200).map(repetido).filter(bueno),
  };
}

/** Lo que el script cuenta del respaldo, limpio para guardar. */
export function respaldoValido(d = {}) {
  return {
    nombre: txt(d.nombre, 120), carpeta: txt(d.carpeta, 120), error: txt(d.error, 500),
    bytes: Math.max(0, Math.trunc(Number(d.bytes) || 0)), at: new Date().toISOString(),
  };
}

/**
 * Código para pegar en Apps Script del libro (Extensiones → Apps Script).
 * instalarLibroGypi() se corre una vez: pide permiso, deja la tarea de cada
 * 15 minutos y pasa lo que haya. Sin template strings adentro, para que el
 * texto salga igual.
 */
export function scriptLibro({ url, clave }) {
  return `// Gypi → libro contable: baja a T-OPERACIONES las operaciones cargadas en
// Gypi (compras, pagos, cheques…) y a R-CHEQUES los cheques. Cada renglón de
// Gypi lleva su marca (GY-F-n en referencia_externa, GY-C-n en id_op_origen):
// si cambia en Gypi se reescribe y si se anula se borra. Los renglones
// cargados a mano no se tocan. Las fórmulas se copian del renglón de arriba
// (solo las fórmulas: nunca se copia un renglón con sus datos). Si un dato no
// está en la lista desplegable de su columna entra igual, con el triángulo
// rojo, y se avisa en Gypi. Si algo falla, lo agregado se deshace y el error
// se ve en Gypi (Configuración → Pasar Gypi al libro), junto con los
// renglones repetidos del libro para borrar las copias.
// También suma los tipos de operación nuevos a dim_tipos_op y dim_flujo y,
// cuando en Gypi se aprieta "Pasar a los tipos nuevos", reescribe una sola
// vez cod_tipo_op de T-OPERACIONES (antes deja una copia de respaldo de las
// hojas, con "_bk_tipos_" y la fecha en el nombre).
// Una sola vez también arregla el plan de cuentas (códigos y nombres
// repetidos, cuentas nuevas), las cuentas por defecto de los tipos y suma a
// CHK_CARGA el control de Ajuste De Capital. Antes deja su copia de respaldo
// (hojas que terminan en "_bk_cuentas_") y lo que hizo queda en la hoja
// gypi_cambios_cuentas.
// Gypi es el libro oficial (14/11): lo que se cargue a mano en T-OPERACIONES
// no entra solo. En cada vuelta se le manda a Gypi, que muestra lo que le
// falta para incorporarlo o ignorarlo; acá esos renglones quedan con la celda
// referencia_externa en amarillo y la nota "No viene de Gypi".
// Respaldo (14/11): una vez por semana (domingo de madrugada) guarda en tu
// Google Drive, en la carpeta "Gypi - respaldos", un .zip con todos los datos
// de Gypi (un archivo por tabla, se abren con Excel). Quedan los últimos 8.
// Pegalo en un archivo nuevo de Apps Script, guardá y ejecutá
// instalarLibroGypi una sola vez. Después corre solo cada 15 minutos.
// La clave es privada: no compartas este código.
var GYPI_LIBRO_URL = ${JSON.stringify(url)};
var GYPI_LIBRO_CLAVE = ${JSON.stringify(clave)};

// Columnas de cada hoja (por título) que escribe Gypi, en orden
var GYPI_COLS_OPS = [
  ["fecha_operación", "fecha"], ["usuario", "usuario"], ["cod_tipo_op", "tipo"], ["id_entidad", "entidad"],
  ["id_proyecto", "proyecto"], ["centro_costo", "centro_costo"], ["importe_neto", "neto"],
  ["impuestos, retenciones y/o percepciones", "impuestos"], ["moneda", "moneda"], ["tipo_cambio", "tc"],
  ["cuenta_debe_override", "debe"], ["cuenta_haber_override", "haber"], ["descripcion", "descripcion"],
  ["referencia_externa", "referencia"], ["estado", "estado"]
];
var GYPI_COLS_CHEQUES = [
  ["fecha_transac", "fecha_transac"], ["fecha_emision", "fecha_emision"], ["tipo", "tipo"], ["cant", "cant"],
  ["librador", "librador"], ["banco", "banco"], ["beneficiario", "beneficiario"], ["nro cheque", "numero"],
  ["vencimiento", "vencimiento"], ["monto", "monto"], ["estado", "estado"], ["entregado a", "entregado_a"],
  ["id_op_origen", "referencia"]
];
var GYPI_FECHAS = { fecha: 1, fecha_transac: 1, fecha_emision: 1, vencimiento: 1 };
// Lo cargado a mano que se le manda a Gypi y la nota de los que le faltan
var GYPI_COLS_MANUAL = ${JSON.stringify(COLUMNAS_MANUAL)};
var GYPI_NOTA_MANUAL = ${JSON.stringify(NOTA_MANUAL)};

var GYPI_CARPETA_RESPALDOS = "Gypi - respaldos";
var GYPI_RESPALDOS_QUEDAN = 8;

function instalarLibroGypi() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var f = t.getHandlerFunction();
    if (f === "pasarLibroGypi" || f === "respaldarGypi") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("pasarLibroGypi").timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger("respaldarGypi").timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(3).create();
  pasarLibroGypi();
  respaldarGypi();
}

// El respaldo semanal: baja el .zip de Gypi y lo deja en Drive (quedan los últimos 8)
function respaldarGypi() {
  var r = { accion: "respaldo", carpeta: GYPI_CARPETA_RESPALDOS };
  try {
    var res = UrlFetchApp.fetch(GYPI_LIBRO_URL + "?respaldo=1", { method: "get", headers: { Authorization: "Bearer " + GYPI_LIBRO_CLAVE }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error("Gypi respondió " + res.getResponseCode() + ": " + res.getContentText().slice(0, 200));
    var nombre = "gypi-respaldo-" + Utilities.formatDate(new Date(), "America/Argentina/Buenos_Aires", "yyyy-MM-dd") + ".zip";
    var blob = res.getBlob().setName(nombre).setContentType("application/zip");
    var carpetas = DriveApp.getFoldersByName(GYPI_CARPETA_RESPALDOS);
    var carpeta = carpetas.hasNext() ? carpetas.next() : DriveApp.createFolder(GYPI_CARPETA_RESPALDOS);
    carpeta.createFile(blob);
    r.nombre = nombre;
    r.bytes = blob.getBytes().length;
    // Quedan los últimos
    var archivos = [];
    var it = carpeta.getFiles();
    while (it.hasNext()) archivos.push(it.next());
    archivos.sort(function (a, b) { return b.getDateCreated().getTime() - a.getDateCreated().getTime(); });
    archivos.slice(GYPI_RESPALDOS_QUEDAN).forEach(function (f) { f.setTrashed(true); });
  } catch (e) {
    r.error = String(e && e.message || e);
  }
  try {
    UrlFetchApp.fetch(GYPI_LIBRO_URL, {
      method: "post", contentType: "application/json", muteHttpExceptions: true,
      headers: { Authorization: "Bearer " + GYPI_LIBRO_CLAVE }, payload: JSON.stringify(r),
    });
  } catch (e2) { /* Gypi no contestó: se ve en la próxima */ }
}

function pasarLibroGypi() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  // Lo que pasó en esta vuelta vuelve a Gypi (Configuración → Pasar Gypi al libro)
  var estado = { errores: [], avisos: [], repetidos: [], borrados: [] };
  try {
    var r = gypiLibroPedir_();
    var libro = SpreadsheetApp.getActiveSpreadsheet();
    if (r.tipos_nuevos) gypiLibroTipos_(libro, r.tipos_nuevos);
    if (r.cambios_cuentas) gypiLibroCuentas_(libro, r.cambios_cuentas);
    var ops = libro.getSheetByName("T-OPERACIONES");
    if (ops) {
      // Libro como copia completa de Gypi (19/11): una sola vez por versión
      if (r.espejo_completo) {
        gypiLibroIntentar_(estado, "Copia completa de Gypi", function () {
          gypiLibroColumna_(ops, "tipo_cambio");
          gypiLibroReescribirTodo_(libro, ops, r.operaciones || [], r.espejo_completo.version, estado);
        });
      }
      // E2 (auditoría 04/12): como copia de Gypi, T-OPERACIONES y R-CHEQUES
      // avisan al que quiere escribir a mano (protección "solo advertencia")
      gypiLibroIntentar_(estado, "Solo lectura", function () {
        gypiLibroSoloLectura_(libro, ["T-OPERACIONES", "R-CHEQUES"], Boolean(r.espejo_completo), estado);
      });
      gypiLibroIntentar_(estado, "T-OPERACIONES", function () {
        gypiLibroBorrarRepetidos_(ops, GYPI_COLS_OPS, "referencia_externa", "GY-F-", "fecha_operación", r.borrar_repetidos || [], estado);
        gypiLibroEspejo_(ops, GYPI_COLS_OPS, "referencia_externa", "GY-F-", r.operaciones || [], "fecha_operación", estado);
      });
      gypiLibroIntentar_(estado, "T-OPERACIONES", function () {
        estado.repetidos = gypiLibroRepetidos_(ops, GYPI_COLS_OPS, "referencia_externa", "GY-F-", "fecha_operación");
      });
      if (r.manuales_desde) {
        gypiLibroIntentar_(estado, "Cargado a mano en el libro", function () {
          gypiLibroManuales_(libro, ops, r.manuales_desde);
        });
      }
    }
    var ch = libro.getSheetByName("R-CHEQUES");
    if (ch) {
      gypiLibroIntentar_(estado, "R-CHEQUES", function () {
        gypiLibroEspejo_(ch, GYPI_COLS_CHEQUES, "id_op_origen", "GY-C-", (r.cheques || []).map(function (c) { c.valores.cant = 1; return c; }), "vencimiento", estado);
        gypiLibroEstados_(ch, r.cheques_libro || []);
        SpreadsheetApp.flush();
      });
    }
  } catch (e) {
    estado.errores.push(String(e && e.message || e));
  } finally {
    try { gypiLibroAvisar_(estado); } catch (e2) { /* Gypi no contestó: se avisa en la próxima vuelta */ }
    lock.releaseLock();
  }
}

// E2 (auditoría 04/12): con el libro como copia completa de Gypi, las hojas
// que llena Gypi quedan protegidas en modo "solo advertencia": quien quiere
// escribir a mano ve el aviso de Google y puede seguir (no se bloquea a nadie).
// El script no ve el aviso. Si el libro deja de ser copia, se saca.
var GYPI_PROTECCION = "Copia de Gypi: cargá y corregí en Gypi, no acá";
function gypiLibroSoloLectura_(libro, nombres, activa, estado) {
  nombres.forEach(function (n) {
    var hoja = libro.getSheetByName(n);
    if (!hoja || !hoja.protect || !hoja.getProtections) return;
    var nuestras = hoja.getProtections(SpreadsheetApp.ProtectionType.SHEET).filter(function (p) {
      return p.getDescription() === GYPI_PROTECCION;
    });
    if (!activa) {
      nuestras.forEach(function (p) { p.remove(); });
      return;
    }
    if (nuestras.length) return;
    hoja.protect().setDescription(GYPI_PROTECCION).setWarningOnly(true);
    estado.avisos.push(n + " quedó con aviso al escribir a mano: el libro es copia de Gypi.");
  });
}

// Si una hoja falla, se anota y se sigue con la otra
function gypiLibroIntentar_(estado, nombre, fn) {
  try { fn(); } catch (e) { estado.errores.push(nombre + ": " + String(e && e.message || e)); }
}

function gypiLibroNorm_(s) { return String(s).replace(/\\s+/g, " ").trim().toLowerCase(); }

function gypiLibroTitulos_(hoja) {
  var t = hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0].map(gypiLibroNorm_);
  var col = {};
  t.forEach(function (x, i) { if (x && col[x] === undefined) col[x] = i + 1; });
  return col;
}

// Último renglón con dato en esa columna (no cuenta las fórmulas sueltas de más abajo)
function gypiLibroUltima_(hoja, c) {
  var n = hoja.getLastRow();
  if (n < 2) return 1;
  var v = hoja.getRange(2, c, n - 1, 1).getValues();
  for (var i = v.length - 1; i >= 0; i--) if (v[i][0] !== "" && v[i][0] !== null) return i + 2;
  return 1;
}

function gypiLibroValor_(k, v) {
  if (v === null || v === undefined) return "";
  if (GYPI_FECHAS[k] && /^\\d{4}-\\d{2}-\\d{2}$/.test(String(v))) {
    var p = String(v).split("-");
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  }
  return v;
}

// Las columnas a escribir agrupadas en tramos seguidos (sin pisar fórmulas del medio)
function gypiLibroTramos_(cols, col) {
  var lista = cols.map(function (c) { return { n: col[c[0]], k: c[1] }; }).filter(function (x) { return x.n; });
  lista.sort(function (a, b) { return a.n - b.n; });
  var tramos = [];
  lista.forEach(function (x) {
    var t = tramos[tramos.length - 1];
    if (t && t.desde + t.ks.length === x.n) t.ks.push(x.k); else tramos.push({ desde: x.n, ks: [x.k] });
  });
  return tramos;
}

function gypiLibroEscribir_(hoja, fila, tramos, items) {
  tramos.forEach(function (t) {
    hoja.getRange(fila, t.desde, items.length, t.ks.length).setValues(items.map(function (it) {
      return t.ks.map(function (k) { return gypiLibroValor_(k, it.valores[k]); });
    }));
  });
}

// Las listas desplegables de las columnas que escribe Gypi pasan a "mostrar
// advertencia" en esos renglones: el dato entra igual (con el triángulo rojo)
// en vez de frenar todo el pase. Lo que quedó fuera de la lista se avisa.
function gypiLibroAflojar_(hoja, fila, n, tramos, items, estado) {
  tramos.forEach(function (t) {
    var rango = hoja.getRange(fila, t.desde, n, t.ks.length);
    var reglas = rango.getDataValidations();
    var cambio = false;
    for (var i = 0; i < reglas.length; i++) {
      for (var j = 0; j < reglas[i].length; j++) {
        var regla = reglas[i][j];
        if (!regla) continue;
        if (estado && items && !gypiLibroEnLista_(regla, gypiLibroValor_(t.ks[j], items[i].valores[t.ks[j]]))) {
          estado.avisos.push("Renglón " + (fila + i) + " (" + hoja.getName() + "): \\"" + items[i].valores[t.ks[j]] + "\\" no está en la lista de la columna " + t.ks[j]);
        }
        if (regla.getAllowInvalid()) continue;
        reglas[i][j] = regla.copy().setAllowInvalid(true).build();
        cambio = true;
      }
    }
    if (cambio) rango.setDataValidations(reglas);
  });
}

function gypiLibroEnLista_(regla, v) {
  if (v === "" || v === null || v === undefined) return true;
  var tipo = regla.getCriteriaType();
  var crit = regla.getCriteriaValues();
  var lista = null;
  if (tipo === SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST) lista = crit[0] || [];
  else if (tipo === SpreadsheetApp.DataValidationCriteria.VALUE_IN_RANGE && crit[0]) lista = crit[0].getDisplayValues().map(function (x) { return x[0]; });
  if (!lista) return true;
  var s = String(v).trim();
  return lista.some(function (x) { return String(x).trim() === s; });
}

function gypiLibroEspejo_(hoja, cols, tituloMarca, prefijo, items, tituloFecha, estado) {
  var col = gypiLibroTitulos_(hoja);
  var cMarca = col[gypiLibroNorm_(tituloMarca)];
  var cFecha = col[gypiLibroNorm_(tituloFecha)];
  if (!cMarca || !cFecha) throw new Error("La hoja " + hoja.getName() + " no tiene las columnas " + tituloMarca + " y " + tituloFecha);
  var tramos = gypiLibroTramos_(cols, col);
  var vivos = {};
  items.forEach(function (it) { vivos[prefijo + it.id] = it; });

  // 1) Borrar los renglones de Gypi que ya no están (anulados) y los de Gypi
  //    repetidos (queda el de más arriba), de abajo para arriba
  var ultima = gypiLibroUltima_(hoja, cMarca);
  if (ultima >= 2) {
    var marcas = hoja.getRange(2, cMarca, ultima - 1, 1).getDisplayValues();
    var cuantas = {};
    marcas.forEach(function (x) { var m = String(x[0]).trim(); cuantas[m] = (cuantas[m] || 0) + 1; });
    for (var i = marcas.length - 1; i >= 0; i--) {
      var m = String(marcas[i][0]).trim();
      if (m.indexOf(prefijo) !== 0) continue;
      if (!vivos[m] || cuantas[m] > 1) {
        hoja.deleteRow(i + 2);
        cuantas[m]--;
      }
    }
  }

  // 2) Reescribir los que cambiaron (la versión va en la nota de la marca)
  ultima = gypiLibroUltima_(hoja, cMarca);
  var ya = {};
  if (ultima >= 2) {
    var rango = hoja.getRange(2, cMarca, ultima - 1, 1);
    var ms = rango.getDisplayValues();
    var notas = rango.getNotes();
    for (var j = 0; j < ms.length; j++) {
      var mk = String(ms[j][0]).trim();
      var it = vivos[mk];
      if (!it) continue;
      ya[mk] = true;
      if (notas[j][0] === it.v) continue;
      gypiLibroAflojar_(hoja, j + 2, 1, tramos, [it], estado);
      gypiLibroEscribir_(hoja, j + 2, tramos, [it]);
      hoja.getRange(j + 2, cMarca).setNote(it.v);
    }
  }
  SpreadsheetApp.flush();

  // 3) Agregar los nuevos al final. Primero los datos y después las fórmulas
  //    del último renglón: nunca se copia un renglón con sus datos (antes, si
  //    algo fallaba en el medio, quedaba el último renglón repetido).
  var nuevos = items.filter(function (it) { return !ya[prefijo + it.id]; });
  gypiLibroAgregar_(hoja, tramos, cMarca, cFecha, nuevos, estado, null);
}

// Agrega renglones al final: primero los datos y después las fórmulas del
// último renglón (solo en las columnas que no escribe Gypi). numeroDesde:
// desde qué número sigue la primera columna (null: después del más alto).
function gypiLibroAgregar_(hoja, tramos, cMarca, cFecha, nuevos, estado, numeroDesde) {
  if (!nuevos.length) return;
  var fin = Math.max(gypiLibroUltima_(hoja, cFecha), gypiLibroUltima_(hoja, cMarca));
  var desde = fin + 1;
  var n = nuevos.length;
  if (hoja.getMaxRows() < fin + n) hoja.insertRowsAfter(hoja.getMaxRows(), fin + n - hoja.getMaxRows());
  var ancho = hoja.getLastColumn();
  var numerar = cMarca !== 1 && cFecha !== 1 && fin >= 2;
  try {
    if (fin >= 2) {
      var modelo = hoja.getRange(fin, 1, 1, ancho);
      var destino = hoja.getRange(desde, 1, n, ancho);
      modelo.copyTo(destino, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
      modelo.copyTo(destino, SpreadsheetApp.CopyPasteType.PASTE_DATA_VALIDATION, false);
    }
    gypiLibroAflojar_(hoja, desde, n, tramos, nuevos, estado);
    // Numeración de la primera columna (C o |): sigue la del libro
    if (numerar) {
      var nums = hoja.getRange(2, 1, fin - 1, 1).getValues().map(function (x) { return Number(x[0]) || 0; });
      var max = numeroDesde === null ? Math.max.apply(null, nums.concat([0])) : numeroDesde;
      hoja.getRange(desde, 1, n, 1).setValues(nuevos.map(function (_, k) { return [max + k + 1]; }));
    }
    gypiLibroEscribir_(hoja, desde, tramos, nuevos);
    hoja.getRange(desde, cMarca, n, 1).setNotes(nuevos.map(function (it) { return [it.v]; }));
    // Las fórmulas del renglón de arriba, solo en las columnas que no escribe Gypi
    if (fin >= 2) {
      var escritas = {};
      tramos.forEach(function (t) { for (var q = 0; q < t.ks.length; q++) escritas[t.desde + q] = true; });
      var formulas = hoja.getRange(fin, 1, 1, ancho).getFormulas()[0];
      for (var c = 1; c <= ancho; c++) {
        if (formulas[c - 1] && !escritas[c] && !(numerar && c === 1)) {
          hoja.getRange(fin, c).copyTo(hoja.getRange(desde, c, n, 1), SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
        }
      }
    }
    // Los errores de una celda salen recién al guardar: se fuerza acá para poder deshacer
    SpreadsheetApp.flush();
  } catch (e) {
    // Deshacer: los renglones agregados quedan vacíos (nada a medias ni repetido)
    try {
      tramos.forEach(function (t) { hoja.getRange(desde, t.desde, n, t.ks.length).clearContent(); });
      if (numerar) hoja.getRange(desde, 1, n, 1).clearContent();
      hoja.getRange(desde, cMarca, n, 1).clearNote();
      SpreadsheetApp.flush();
    } catch (e2) { /* lo que no se pudo limpiar lo muestra la lista de repetidos */ }
    throw e;
  }
}

// Si falta la columna (por título), se agrega al final con su título
function gypiLibroColumna_(hoja, titulo) {
  var col = gypiLibroTitulos_(hoja);
  if (col[gypiLibroNorm_(titulo)]) return;
  hoja.getRange(1, hoja.getLastColumn() + 1).setValue(titulo);
}

// Libro como copia completa de Gypi (19/11): una sola vez por versión, se deja
// la copia de respaldo, se agrega todo lo de Gypi (en orden de fecha, con las
// fórmulas del libro) debajo de lo que había y después se borra lo de antes.
function gypiLibroReescribirTodo_(libro, hoja, items, version, estado) {
  var props = PropertiesService.getDocumentProperties();
  if (props.getProperty("gypi_espejo_version") === String(version)) return;
  var col = gypiLibroTitulos_(hoja);
  var cMarca = col[gypiLibroNorm_("referencia_externa")];
  var cFecha = col[gypiLibroNorm_("fecha_operación")];
  if (!cMarca || !cFecha) throw new Error("T-OPERACIONES no tiene las columnas referencia_externa y fecha_operación");
  var sello = Utilities.formatDate(new Date(), libro.getSpreadsheetTimeZone(), "yyyyMMdd_HHmm");
  gypiLibroRespaldo_(libro, "T-OPERACIONES", sello, "_bk_espejo_");
  // Con la copia hecha no se vuelve a intentar sola (si algo falla, queda la copia)
  props.setProperty("gypi_espejo_version", String(version));
  var antes = Math.max(gypiLibroUltima_(hoja, cFecha), gypiLibroUltima_(hoja, cMarca));
  var ordenados = items.slice().sort(function (a, b) {
    var fa = String(a.valores.fecha), fb = String(b.valores.fecha);
    return fa < fb ? -1 : fa > fb ? 1 : a.id - b.id;
  });
  gypiLibroAgregar_(hoja, gypiLibroTramos_(GYPI_COLS_OPS, col), cMarca, cFecha, ordenados, estado, 0);
  if (antes >= 2) hoja.deleteRows(2, antes - 1);
  SpreadsheetApp.flush();
  estado.avisos.push("T-OPERACIONES quedó como copia completa de Gypi (" + ordenados.length + " renglones). La de antes quedó en la hoja T-OPERACIONES_bk_espejo_" + sello + ".");
}

// Lo que identifica a un renglón: las columnas que escribe Gypi (sin la marca)
function gypiLibroFirmas_(hoja, cols, col, cMarca, desde, hasta) {
  var nums = cols.map(function (c) { return col[c[0]]; }).filter(function (x) { return x && x !== cMarca; });
  var ancho = hoja.getLastColumn();
  var v = hoja.getRange(desde, 1, hasta - desde + 1, ancho).getDisplayValues();
  return v.map(function (f) {
    return { marca: String(f[cMarca - 1]).trim(), firma: nums.map(function (k) { return String(f[k - 1]).trim(); }).join(" | ").slice(0, 400), fila: f };
  });
}

// Renglones cargados a mano (sin marca de Gypi) iguales al de arriba en todo:
// pueden ser copias que dejó un pase cortado. Se listan en Gypi; se borran
// solo los que el Dueño confirme.
function gypiLibroRepetidos_(hoja, cols, tituloMarca, prefijo, tituloFecha) {
  var col = gypiLibroTitulos_(hoja);
  var cMarca = col[gypiLibroNorm_(tituloMarca)];
  var cFecha = col[gypiLibroNorm_(tituloFecha)];
  var cDesc = col["descripcion"];
  var cTotal = col["total"];
  var fin = gypiLibroUltima_(hoja, cFecha);
  if (fin < 3) return [];
  var filas = gypiLibroFirmas_(hoja, cols, col, cMarca, 2, fin);
  var lista = [];
  var i = 0;
  while (i < filas.length) {
    var k = i + 1;
    while (k < filas.length && filas[k].firma === filas[i].firma && filas[k].marca.indexOf(prefijo) !== 0 && filas[i].marca.indexOf(prefijo) !== 0) k++;
    if (k - i > 1 && String(filas[i].fila[cFecha - 1]).trim()) {
      lista.push({
        fila: i + 2, copias: k - i - 1, firma: filas[i].firma,
        fecha: String(filas[i].fila[cFecha - 1]), descripcion: cDesc ? String(filas[i].fila[cDesc - 1]).slice(0, 200) : "",
        total: cTotal ? String(filas[i].fila[cTotal - 1]) : "",
      });
    }
    i = k;
  }
  return lista.slice(0, 200);
}

// Borra las copias que el Dueño confirmó en Gypi (queda el primer renglón).
// Antes vuelve a mirar que sigan siendo iguales: si algo cambió, no toca nada.
function gypiLibroBorrarRepetidos_(hoja, cols, tituloMarca, prefijo, tituloFecha, pedidos, estado) {
  if (!pedidos.length) return;
  var col = gypiLibroTitulos_(hoja);
  var cMarca = col[gypiLibroNorm_(tituloMarca)];
  var fin = gypiLibroUltima_(hoja, col[gypiLibroNorm_(tituloFecha)]);
  var orden = pedidos.slice().sort(function (a, b) { return b.fila - a.fila; });
  orden.forEach(function (p) {
    var fila = Number(p.fila), copias = Number(p.copias);
    if (!(fila >= 2) || !(copias >= 1) || fila + copias > fin) return;
    var filas = gypiLibroFirmas_(hoja, cols, col, cMarca, fila, fila + copias);
    var iguales = filas.every(function (x) { return x.firma === p.firma && x.marca.indexOf(prefijo) !== 0; });
    if (!iguales) return;
    hoja.deleteRows(fila + 1, copias);
    estado.borrados.push({ fila: fila, copias: copias, firma: p.firma });
  });
  SpreadsheetApp.flush();
}

// Le cuenta a Gypi cómo salió la vuelta
function gypiLibroAvisar_(estado) {
  UrlFetchApp.fetch(GYPI_LIBRO_URL, {
    method: "post", contentType: "application/json", muteHttpExceptions: true,
    headers: { Authorization: "Bearer " + GYPI_LIBRO_CLAVE },
    payload: JSON.stringify({ accion: "estado", errores: estado.errores, avisos: estado.avisos.slice(0, 50), repetidos: estado.repetidos, borrados: estado.borrados }),
  });
}

// Lo cargado a mano en T-OPERACIONES: los renglones CONFIRMADO desde la fecha
// del Histórico van a Gypi (los de antes y los no confirmados van vacíos, para
// que Gypi cuente los renglones igual que el Histórico). Gypi contesta cuáles
// le faltan: esos quedan en amarillo con la nota; los que ya entraron (o se
// ignoraron) vuelven a quedar como estaban.
function gypiLibroManuales_(libro, hoja, desde) {
  var col = gypiLibroTitulos_(hoja);
  var cMarca = col["referencia_externa"];
  var cEstado = col["estado"];
  var cFecha = col["fecha_operación"];
  if (!cMarca || !cEstado || !cFecha) return;
  var idx = GYPI_COLS_MANUAL.map(function (t) {
    if (t !== "impuestos") return col[t] || 0;
    for (var k in col) if (k.indexOf("impuestos") === 0) return col[k];
    return 0;
  });
  var n = gypiLibroUltima_(hoja, cFecha);
  if (n < 2) return;
  var tz = libro.getSpreadsheetTimeZone();
  var texto = function (x) { return x instanceof Date ? Utilities.formatDate(x, tz, "yyyy-MM-dd") : x; };
  var v = hoja.getRange(2, 1, n - 1, hoja.getLastColumn()).getValues();
  var filas = v.map(function (f) {
    if (String(f[cEstado - 1]).trim().toUpperCase() !== "CONFIRMADO") return [];
    if (String(texto(f[cFecha - 1])) < desde) return [];
    return idx.map(function (c) { return c ? texto(f[c - 1]) : ""; });
  });
  var res = UrlFetchApp.fetch(GYPI_LIBRO_URL, {
    method: "post", contentType: "application/json", muteHttpExceptions: true,
    headers: { Authorization: "Bearer " + GYPI_LIBRO_CLAVE },
    payload: JSON.stringify({ accion: "manuales", grilla: [GYPI_COLS_MANUAL].concat(filas) }),
  });
  if (res.getResponseCode() !== 200) throw new Error("Gypi respondió " + res.getResponseCode() + ": " + res.getContentText());
  var d = JSON.parse(res.getContentText());
  if (!d.revisado) return;
  var faltan = {};
  (d.pendientes || []).forEach(function (f) { faltan[f] = true; });
  var notas = hoja.getRange(2, cMarca, n - 1, 1).getNotes();
  for (var i = 0; i < notas.length; i++) {
    var marcada = notas[i][0] === GYPI_NOTA_MANUAL;
    if (!!faltan[i + 2] === marcada) continue;
    var celda = hoja.getRange(i + 2, cMarca);
    if (faltan[i + 2]) { celda.setNote(GYPI_NOTA_MANUAL); celda.setBackgroundRGB(255, 242, 168); }
    else { celda.clearNote(); celda.setBackground(null); }
  }
}

// Cheques copiados del libro a Gypi: se actualiza el estado y "ENTREGADO A"
function gypiLibroEstados_(hoja, lista) {
  if (!lista.length) return;
  var col = gypiLibroTitulos_(hoja);
  var cEst = col["estado"], cEnt = col["entregado a"];
  var ultima = hoja.getLastRow();
  if (!cEst || ultima < 2) return;
  var por = {};
  lista.forEach(function (x) { por[String(x.ref)] = x; });
  var refs = hoja.getRange(2, 1, ultima - 1, 1).getDisplayValues();
  var ests = hoja.getRange(2, cEst, ultima - 1, 1).getDisplayValues();
  var ents = cEnt ? hoja.getRange(2, cEnt, ultima - 1, 1).getDisplayValues() : null;
  for (var i = 0; i < refs.length; i++) {
    var x = por[String(refs[i][0]).trim()];
    if (!x) continue;
    if (String(ests[i][0]).trim().toUpperCase() !== x.estado) hoja.getRange(i + 2, cEst).setValue(x.estado);
    if (ents && x.entregado_a && String(ents[i][0]).trim() !== x.entregado_a) hoja.getRange(i + 2, cEnt).setValue(x.entregado_a);
  }
}

// ── Tipos de operación nuevos ──────────────────────────────────────────
function gypiLibroClaveTipo_(s) {
  return String(s || "").normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toUpperCase().replace(/\\s+/g, " ").trim();
}

function gypiLibroTipos_(libro, t) {
  if (!t || !t.lista) return;
  gypiLibroDimTipos_(libro, t);
  gypiLibroDimFlujo_(libro, t.lista);
  if (!t.reescribir) return;
  var props = PropertiesService.getDocumentProperties();
  if (Number(props.getProperty("gypi_tipos_version") || 0) >= Number(t.version)) return;
  gypiLibroReescribirTipos_(libro, t, props);
}

// Los códigos que ya están en una columna (por clave, sin tildes)
function gypiLibroCodigos_(hoja, c) {
  var ya = {};
  var u = gypiLibroUltima_(hoja, c);
  if (u >= 2) hoja.getRange(2, c, u - 1, 1).getDisplayValues().forEach(function (x, i) { ya[gypiLibroClaveTipo_(x[0])] = i + 2; });
  return { ya: ya, ultima: u };
}

// dim_tipos_op: los tipos nuevos que faltan, con las cuentas por defecto del primer tipo viejo que las tenga
function gypiLibroDimTipos_(libro, t) {
  var h = libro.getSheetByName("dim_tipos_op");
  if (!h) return;
  var col = gypiLibroTitulos_(h);
  var cCod = col["cod_tipo_op"];
  if (!cCod) return;
  var c = gypiLibroCodigos_(h, cCod);
  var copiar = ["subcuenta_debe_default", "nombre_debe", "subcuenta_haber_default", "nombre_haber"].filter(function (k) { return col[k]; });
  var fila = c.ultima;
  t.lista.forEach(function (x) {
    if (c.ya[gypiLibroClaveTipo_(x.codigo)]) return;
    fila++;
    h.getRange(fila, cCod).setValue(x.codigo);
    if (col["nombre"]) h.getRange(fila, col["nombre"]).setValue(x.nombre);
    if (col["grupo"]) h.getRange(fila, col["grupo"]).setValue(x.grupo);
    var fuente = (x.viejos || []).map(function (v) { return c.ya[gypiLibroClaveTipo_(v)]; }).filter(function (n) { return n; })[0];
    if (fuente) copiar.forEach(function (k) {
      var v = h.getRange(fuente, col[k]).getValue();
      if (v !== "" && v !== null) h.getRange(fila, col[k]).setValue(v);
    });
    c.ya[gypiLibroClaveTipo_(x.codigo)] = fila;
  });
}

// dim_flujo: la línea del flujo de cada tipo nuevo que falta (los que no mueven caja no van)
function gypiLibroDimFlujo_(libro, lista) {
  var h = libro.getSheetByName("dim_flujo");
  if (!h) return;
  var col = gypiLibroTitulos_(h);
  var cCod = col["cod_tipo_op"], cLinea = col["linea_flujo"], cSigno = col["signo_esperado"];
  if (!cCod || !cLinea) return;
  var c = gypiLibroCodigos_(h, cCod);
  var fila = c.ultima;
  lista.forEach(function (x) {
    if (!x.linea || c.ya[gypiLibroClaveTipo_(x.codigo)]) return;
    fila++;
    h.getRange(fila, cCod).setValue(x.codigo);
    h.getRange(fila, cLinea).setValue(x.linea);
    if (cSigno) h.getRange(fila, cSigno).setValue(x.signo);
    c.ya[gypiLibroClaveTipo_(x.codigo)] = fila;
  });
}

// Copia de respaldo con los valores (sin fórmulas, para que no recalcule)
function gypiLibroRespaldo_(libro, nombre, sello, sufijo) {
  var h = libro.getSheetByName(nombre);
  if (!h) return;
  var bk = h.copyTo(libro).setName(nombre + (sufijo || "_bk_tipos_") + sello);
  var r = bk.getDataRange();
  r.copyTo(r, { contentsOnly: true });
}

function gypiLibroReescribirTipos_(libro, t, props) {
  var ops = libro.getSheetByName("T-OPERACIONES");
  if (!ops) return;
  var col = gypiLibroTitulos_(ops);
  var cT = col["cod_tipo_op"];
  if (!cT) throw new Error("T-OPERACIONES no tiene la columna cod_tipo_op");
  var ultima = ops.getLastRow();
  if (ultima < 2) return;
  var rT = ops.getRange(2, cT, ultima - 1, 1);
  if (rT.getFormulas().some(function (f) { return f[0]; })) throw new Error("cod_tipo_op tiene fórmulas: no se reescribe");
  var sello = Utilities.formatDate(new Date(), libro.getSpreadsheetTimeZone(), "yyyyMMdd_HHmm");
  ["T-OPERACIONES", "dim_tipos_op", "dim_flujo", "FLUJO_V2"].forEach(function (n) { gypiLibroRespaldo_(libro, n, sello); });
  // Con la copia hecha no se vuelve a intentar sola (si algo falla, queda la copia)
  props.setProperty("gypi_tipos_version", String(t.version));

  var mapa = {};
  Object.keys(t.mapa).forEach(function (k) { mapa[gypiLibroClaveTipo_(k)] = t.mapa[k]; });
  var tipos = rT.getValues();
  var cambia = tipos.map(function (x) { var n = mapa[gypiLibroClaveTipo_(x[0])]; return n && n !== x[0] ? n : null; });

  // Los renglones sin cuenta escrita toman la del tipo: se fija la de hoy antes de cambiarlo
  var nombres = {}, repetidos = {};
  var pc = libro.getSheetByName("dim_plan_cuentas");
  if (pc && pc.getLastRow() >= 2) pc.getRange(2, 1, pc.getLastRow() - 1, 2).getDisplayValues().forEach(function (x) {
    var nom = String(x[1]).trim();
    if (!x[0] || !nom) return;
    if (repetidos[nom] !== undefined) repetidos[nom] = true; else repetidos[nom] = false;
    nombres[String(x[0]).trim()] = nom;
  });
  [["cuenta_debe_override", "cuenta_debe_final"], ["cuenta_haber_override", "cuenta_haber_final"]].forEach(function (par) {
    var cO = col[par[0]], cF = col[par[1]];
    if (!cO || !cF) return;
    var over = ops.getRange(2, cO, ultima - 1, 1).getValues();
    var fin = ops.getRange(2, cF, ultima - 1, 1).getDisplayValues();
    for (var i = 0; i < over.length; i++) {
      if (!cambia[i] || over[i][0] !== "") continue;
      var nom = nombres[String(fin[i][0]).trim()];
      if (nom && !repetidos[nom]) ops.getRange(i + 2, cO).setValue(nom);
    }
  });

  var cambios = cambia.filter(function (x) { return x; }).length;
  rT.setValues(tipos.map(function (x, i) { return [cambia[i] || x[0]]; }));

  // La tabla de equivalencias, a la vista
  var m = libro.getSheetByName("mapa_tipos") || libro.insertSheet("mapa_tipos");
  m.clearContents();
  var filas = [["tipo_viejo", "tipo_nuevo"]].concat(Object.keys(t.mapa).map(function (k) { return [k, t.mapa[k]]; }));
  m.getRange(1, 1, filas.length, 2).setValues(filas);

  // FLUJO_V2: los renglones que ahora juntan todas las formas de pago cambian de nombre
  var f = libro.getSheetByName("FLUJO_V2");
  if (f && t.lineas && f.getLastRow() >= 1) {
    var bc = f.getRange(1, 2, f.getLastRow(), 2).getValues();
    for (var j = 0; j < bc.length; j++) {
      var nuevo = t.lineas[String(bc[j][0]).trim()];
      if (nuevo && bc[j][1] !== nuevo) f.getRange(j + 1, 3).setValue(nuevo);
    }
  }
  libro.toast("Tipos nuevos: se cambiaron " + cambios + " renglones. La copia de respaldo está en las hojas que terminan en _bk_tipos_" + sello + ".", "Gypi", 15);
}

// ── Cambios de cuentas (buenas prácticas, aprobados el 11/11) ──────────
// Se aplican una sola vez por versión. Antes, copia de respaldo de las hojas
// que toca (terminan en _bk_cuentas_ y la fecha). Lo que hizo queda en la
// hoja gypi_cambios_cuentas.
function gypiLibroCuentas_(libro, c) {
  if (!c || !c.version) return;
  var props = PropertiesService.getDocumentProperties();
  if (Number(props.getProperty("gypi_cuentas_version") || 0) >= Number(c.version)) return;
  var pc = libro.getSheetByName("dim_plan_cuentas");
  var ops = libro.getSheetByName("T-OPERACIONES");
  if (!pc || !ops) return;
  var colP = gypiLibroTitulos_(pc);
  var cCod = colP["codigo"], cNom = colP["nombre"];
  if (!cCod || !cNom) throw new Error("dim_plan_cuentas no tiene las columnas codigo y nombre");
  var sello = Utilities.formatDate(new Date(), libro.getSpreadsheetTimeZone(), "yyyyMMdd_HHmm");
  ["dim_plan_cuentas", "dim_tipos_op", "T-OPERACIONES", "CHK_CARGA"].forEach(function (n) { gypiLibroRespaldo_(libro, n, sello, "_bk_cuentas_"); });
  // Con la copia hecha no se vuelve a intentar sola (si algo falla, queda la copia)
  props.setProperty("gypi_cuentas_version", String(c.version));
  var log = [];
  var anota = function (cambio, que, resultado) { log.push([cambio, que, resultado]); };
  try {
    var colO = gypiLibroTitulos_(ops);
    // Los nombres de cuenta escritos a mano en las operaciones (el libro los busca por nombre)
    var usados = {};
    ["cuenta_debe_override", "cuenta_haber_override"].forEach(function (t) {
      var cc = colO[t];
      if (!cc || ops.getLastRow() < 2) return;
      ops.getRange(2, cc, ops.getLastRow() - 1, 1).getDisplayValues().forEach(function (x) {
        var n = String(x[0]).trim();
        if (n) usados[n] = (usados[n] || 0) + 1;
      });
    });
    var plan = function () {
      var n = pc.getLastRow();
      var v = n >= 2 ? pc.getRange(2, 1, n - 1, pc.getLastColumn()).getDisplayValues() : [];
      return v.map(function (x, i) { return { fila: i + 2, codigo: String(x[cCod - 1]).trim(), nombre: String(x[cNom - 1]).trim() }; });
    };
    var buscar = function (p, codigo, nombre) {
      for (var i = 0; i < p.length; i++) if (p[i].codigo === codigo && p[i].nombre === nombre) return p[i];
      return null;
    };
    var conCodigo = function (p, codigo) { return p.some(function (x) { return x.codigo === codigo; }); };
    var primera = function (p, nombre) {
      var k = gypiLibroClaveTipo_(nombre);
      for (var i = 0; i < p.length; i++) if (gypiLibroClaveTipo_(p[i].nombre) === k) return p[i].fila;
      return 0;
    };

    // 1) Cada cuenta con su código propio
    var p = plan();
    (c.recodificar || []).forEach(function (x) {
      var f = buscar(p, x.de, x.nombre);
      if (!f) return anota("1. Código propio", x.nombre, "No está con el código " + x.de + ": no se tocó");
      if (conCodigo(p, x.a)) return anota("1. Código propio", x.nombre, "El código " + x.a + " ya es de otra cuenta: no se tocó");
      pc.getRange(f.fila, cCod).setValue(x.a);
      f.codigo = x.a;
      anota("1. Código propio", x.nombre, x.de + " → " + x.a);
    });

    // 2) Las que se sacan (solo si ninguna operación las usa), de abajo para arriba
    var sacar = [];
    (c.sacar || []).forEach(function (x) {
      var f = buscar(p, x.codigo, x.nombre);
      if (!f) return anota("2. Se saca", x.nombre, "No está: nada que sacar");
      if (usados[x.nombre]) return anota("2. Se saca", x.nombre, "La usan " + usados[x.nombre] + " operaciones: no se sacó");
      sacar.push(f.fila);
      anota("2. Se saca", x.nombre, "Sacada del plan (queda " + x.queda + ")");
    });
    sacar.sort(function (a, b) { return b - a; }).forEach(function (fila) { pc.deleteRow(fila); });

    // 3) Nombres repetidos: cambia la que no toman las operaciones
    p = plan();
    (c.renombrar || []).forEach(function (x) {
      var f = buscar(p, x.codigo, x.nombre);
      if (!f) return anota("3. Nombre propio", x.codigo + " " + x.nombre, "No está así: no se tocó");
      if (primera(p, x.nuevo)) return anota("3. Nombre propio", x.codigo + " " + x.nombre, "Ya hay una cuenta " + x.nuevo + ": no se tocó");
      if (primera(p, x.nombre) === f.fila && usados[x.nombre]) return anota("3. Nombre propio", x.codigo + " " + x.nombre, "Es la que usan las operaciones: no se tocó");
      pc.getRange(f.fila, cNom).setValue(x.nuevo);
      f.nombre = x.nuevo;
      anota("3. Nombre propio", x.codigo, x.nombre + " → " + x.nuevo);
    });

    // 4) Cuentas nuevas, abajo de su vecina y con la clasificación de una parecida
    (c.nuevas || []).forEach(function (x) {
      var q = plan();
      if (primera(q, x.nombre)) return anota("4. Cuenta nueva", x.nombre, "Ya estaba");
      if (conCodigo(q, x.codigo)) return anota("4. Cuenta nueva", x.nombre, "El código " + x.codigo + " ya es de otra cuenta: no se agregó");
      var despues = 0;
      q.forEach(function (y) { if (y.codigo === x.despues) despues = y.fila; });
      var base = x.como ? primera(q, x.como) : 0;
      var ancho = pc.getLastColumn();
      var valores = base ? pc.getRange(base, 1, 1, ancho).getValues()[0] : [];
      while (valores.length < ancho) valores.push("");
      var fila;
      if (despues) { pc.insertRowAfter(despues); fila = despues + 1; } else fila = pc.getLastRow() + 1;
      valores[cCod - 1] = x.codigo;
      valores[cNom - 1] = x.nombre;
      if (colP["rubro"]) valores[colP["rubro"] - 1] = x.rubro;
      if (colP["nota_mapeo"]) valores[colP["nota_mapeo"] - 1] = "Agregada por Gypi";
      pc.getRange(fila, 1, 1, ancho).setValues([valores]);
      anota("4. Cuenta nueva", x.nombre, "Agregada con el código " + x.codigo);
    });

    // 5) Cuentas por defecto de los tipos
    gypiLibroCuentasTipos_(libro, pc, ops, colO, c.tipos || [], anota);

    // 6) CHK_CARGA: las que van contra Ajuste De Capital sin ser apertura, saldos ni socios
    gypiLibroChkAjuste_(libro, pc, colO, c.ajuste, anota);
  } catch (err) {
    anota("Error", "", String(err && err.message || err) + ". Quedó la copia de respaldo _bk_cuentas_" + sello);
    throw err;
  } finally {
    var h = libro.getSheetByName("gypi_cambios_cuentas") || libro.insertSheet("gypi_cambios_cuentas");
    h.clearContents();
    var filas = [["Cambio", "Cuenta o tipo", "Qué pasó"]].concat(log);
    h.getRange(1, 1, filas.length, 3).setValues(filas);
    libro.toast("Cambios de cuentas: el detalle está en la hoja gypi_cambios_cuentas y la copia de respaldo en las hojas que terminan en _bk_cuentas_" + sello + ".", "Gypi", 20);
  }
}

function gypiLibroCuentasTipos_(libro, pc, ops, colO, lista, anota) {
  var h = libro.getSheetByName("dim_tipos_op");
  if (!h || !lista.length) return;
  var col = gypiLibroTitulos_(h);
  var cT = col["cod_tipo_op"];
  if (!cT) return;
  var colP = gypiLibroTitulos_(pc);
  var pv = pc.getLastRow() >= 2 ? pc.getRange(2, 1, pc.getLastRow() - 1, pc.getLastColumn()).getDisplayValues() : [];
  var porNombre = {}, porCodigo = {}, repetido = {};
  pv.forEach(function (x) {
    var cod = String(x[colP["codigo"] - 1]).trim(), nom = String(x[colP["nombre"] - 1]).trim();
    if (!cod || !nom) return;
    var k = gypiLibroClaveTipo_(nom);
    if (porNombre[k] && porNombre[k].codigo !== cod) repetido[k] = true;
    else porNombre[k] = { codigo: cod, nombre: nom };
    if (porCodigo[cod] === undefined) porCodigo[cod] = nom;
  });
  var filasTipo = {};
  var ut = gypiLibroUltima_(h, cT);
  if (ut >= 2) h.getRange(2, cT, ut - 1, 1).getDisplayValues().forEach(function (x, i) {
    var k = gypiLibroClaveTipo_(x[0]);
    if (k && !filasTipo[k]) filasTipo[k] = i + 2;
  });
  var lados = [
    ["debe", "subcuenta_debe_default", "nombre_debe", "cuenta_debe_override", "cuenta_debe_final"],
    ["haber", "subcuenta_haber_default", "nombre_haber", "cuenta_haber_override", "cuenta_haber_final"]
  ];
  var cambios = {};
  lista.forEach(function (t) {
    var k = gypiLibroClaveTipo_(t.codigo);
    if (!filasTipo[k]) return anota("5. Cuentas del tipo", t.codigo, "El tipo no está en dim_tipos_op");
    var x = {};
    lados.forEach(function (l) {
      var n = t[l[0]];
      if (!n) return;
      var kn = gypiLibroClaveTipo_(n);
      if (!porNombre[kn] || repetido[kn]) { anota("5. Cuentas del tipo", t.codigo + " (" + l[0] + ")", "No encontré una sola cuenta " + n + ": no se tocó"); return; }
      x[l[0]] = porNombre[kn];
    });
    if (x.debe || x.haber) cambios[k] = { codigo: t.codigo, fila: filasTipo[k], x: x };
  });
  if (!Object.keys(cambios).length) return;

  // Los renglones de esos tipos sin cuenta escrita: se les escribe la que tienen hoy
  var ultima = ops.getLastRow();
  var cTipo = colO["cod_tipo_op"];
  var fijados = 0, corregidos = 0;
  if (cTipo && ultima >= 2) {
    var tiposOps = ops.getRange(2, cTipo, ultima - 1, 1).getDisplayValues();
    lados.forEach(function (l) {
      var cO = colO[l[3]], cF = colO[l[4]];
      if (!cO || !cF) return;
      var rO = ops.getRange(2, cO, ultima - 1, 1);
      var over = rO.getValues();
      var formulas = rO.getFormulas();
      var fin = ops.getRange(2, cF, ultima - 1, 1).getDisplayValues();
      var filas = [];
      for (var i = 0; i < over.length; i++) {
        var ct = cambios[gypiLibroClaveTipo_(tiposOps[i][0])];
        if (!ct || !ct.x[l[0]] || over[i][0] !== "" || formulas[i][0]) continue;
        var cod = String(fin[i][0]).trim();
        if (cod === ct.x[l[0]].codigo) continue;
        var nom = porCodigo[cod];
        if (nom && !repetido[gypiLibroClaveTipo_(nom)]) { over[i][0] = nom; filas.push(i); fijados++; } else corregidos++;
      }
      if (!filas.length) return;
      if (formulas.some(function (f) { return f[0]; })) filas.forEach(function (i) { ops.getRange(i + 2, cO).setValue(over[i][0]); });
      else rO.setValues(over);
    });
  }

  Object.keys(cambios).forEach(function (k) {
    var ct = cambios[k];
    lados.forEach(function (l) {
      var cu = ct.x[l[0]], cCodigo = col[l[1]], cNombre = col[l[2]];
      if (!cu || !cCodigo) return;
      var antes = h.getRange(ct.fila, cCodigo).getDisplayValue();
      if (antes === cu.codigo) return;
      h.getRange(ct.fila, cCodigo).setValue(cu.codigo);
      if (cNombre) h.getRange(ct.fila, cNombre).setValue(cu.nombre);
      anota("5. Cuentas del tipo", ct.codigo + " (" + l[0] + ")", (antes || "vacío") + " → " + cu.codigo + " " + cu.nombre);
    });
  });
  if (fijados || corregidos) anota("5. Cuentas del tipo", "T-OPERACIONES", fijados + " renglones viejos quedaron con la cuenta que tenían" + (corregidos ? "; " + corregidos + " apuntaban a una cuenta que no existe y pasan a la nueva" : ""));
}

function gypiLibroLetra_(n) {
  var s = "";
  while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

function gypiLibroChkAjuste_(libro, pc, colO, aj, anota) {
  var h = libro.getSheetByName("CHK_CARGA");
  if (!aj) return;
  if (!h) return anota("6. CHK_CARGA", aj.nombre, "No está la hoja CHK_CARGA");
  var colP = gypiLibroTitulos_(pc);
  var codigo = "";
  if (pc.getLastRow() >= 2) pc.getRange(2, 1, pc.getLastRow() - 1, pc.getLastColumn()).getDisplayValues().forEach(function (x) {
    if (!codigo && gypiLibroClaveTipo_(x[colP["nombre"] - 1]) === gypiLibroClaveTipo_(aj.nombre)) codigo = String(x[colP["codigo"] - 1]).trim();
  });
  if (!codigo) return anota("6. CHK_CARGA", aj.nombre, "No encontré la cuenta en el plan");
  var letra = function (t) { return colO[t] ? gypiLibroLetra_(colO[t]) : ""; };
  var F = letra("fecha_operación"), T = letra("estado"), U = letra("cuenta_debe_final"), V = letra("cuenta_haber_final"), E = letra("cod_tipo_op");
  if (!F || !T || !U || !V || !E) return anota("6. CHK_CARGA", aj.nombre, "T-OPERACIONES no tiene las columnas que hacen falta");
  var b = h.getRange(1, 2, Math.max(1, h.getLastRow()), 1).getDisplayValues();
  var filaErr = 0;
  for (var i = 0; i < b.length; i++) {
    var t = String(b[i][0]).trim();
    if (t === "[AJUSTE DE CAPITAL]") return anota("6. CHK_CARGA", aj.nombre, "Ya estaba");
    // Abajo del total (no es una alerta de la columna chk_carga, se cuenta aparte)
    if (/^total filas con alerta/i.test(t) || (t === "[CUENTA ERROR]" && !filaErr)) filaErr = i + 1;
  }
  if (!filaErr) return anota("6. CHK_CARGA", aj.nombre, "No encontré el renglón [CUENTA ERROR] para poner el nuevo abajo");
  var r = function (L) { return "'T-OPERACIONES'!$" + L + "$2:$" + L; };
  var formula = "=ARRAYFORMULA(SUMPRODUCT((" + r(F) + '>=$C$2)*(' + r(T) + '="CONFIRMADO")*(((IFERROR(' + r(U) + '&"","")="' + codigo + '")+(IFERROR(' + r(V) + '&"","")="' + codigo + '"))>0)*NOT(REGEXMATCH(UPPER(' + r(E) + '&""),"' + aj.permitidos + '"))))';
  h.insertRowAfter(filaErr);
  h.getRange(filaErr + 1, 2).setValue("[AJUSTE DE CAPITAL]");
  h.getRange(filaErr + 1, 3).setFormula(formula);
  h.getRange(filaErr + 1, 4).setValue("Va contra Ajuste De Capital y no es apertura, saldo inicial ni movimiento con socios (no entra en el total de arriba). Cambiar la contrapartida: Proveedores, Acreedores Varios, la cuenta a pagar que corresponda o Faltantes y Sobrantes de Caja.");
  anota("6. CHK_CARGA", aj.nombre, "Agregado el control [AJUSTE DE CAPITAL] (cuenta " + codigo + ")");
}

function gypiLibroPedir_() {
  var res = UrlFetchApp.fetch(GYPI_LIBRO_URL, { method: "get", headers: { Authorization: "Bearer " + GYPI_LIBRO_CLAVE }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error("Gypi respondió " + res.getResponseCode() + ": " + res.getContentText());
  return JSON.parse(res.getContentText());
}
`;
}
