// app/lib/finanzasLibroScript.js — el código de Apps Script que se pega en el
// libro contable (Configuración → Pasar Gypi al libro). Salió de
// finanzasLibro.js en la auditoría 24/12 (C1): es casi todo texto.
import { COLUMNAS_MANUAL, NOTA_MANUAL } from "./finanzasLibroManual";
import { SCRIPT_TIPOS_Y_CUENTAS } from "./finanzasLibroScriptTipos";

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

${SCRIPT_TIPOS_Y_CUENTAS}
function gypiLibroPedir_() {
  var res = UrlFetchApp.fetch(GYPI_LIBRO_URL, { method: "get", headers: { Authorization: "Bearer " + GYPI_LIBRO_CLAVE }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error("Gypi respondió " + res.getResponseCode() + ": " + res.getContentText());
  return JSON.parse(res.getContentText());
}
`;
}
