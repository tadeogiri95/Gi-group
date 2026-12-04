// tests/finanzas-libro.test.jsx — Finanzas, parte F2c: el script del libro
// baja de Gypi las operaciones (T-OPERACIONES) y los cheques (R-CHEQUES).
// El script se prueba contra una hoja de mentira con la forma del libro.
import "./helpers/domSetup.js";
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { datosParaLibro, filaOperacion, filaCheque, estadoLibro, scriptLibro, generarClave, requisitosEspejo, CLAVE_LIBRO_FIN } from "../app/lib/finanzasLibro.js";
import { COLUMNAS_MANUAL, NOTA_MANUAL } from "../app/lib/finanzasLibroManual.js";
import { CLAVE_LIBRO_FIN as CLAVE_PANTALLA } from "../app/components/FinanzasLibroScript.jsx";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/libro/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const CUENTAS = [{ codigo: "02.01.02.001.001", nombre: "Proveedores" }, { codigo: "01.01.01.001.001.01", nombre: "Caja Principal" }, { codigo: "05.01.01", nombre: "Materias Primas" }];
const OP = {
  id: 5, fecha: "2026-11-09", tipo: "PAGO EFECTIVO", proveedor_id: 3, entidad: null, proyecto_id: 8, centro_costo: "MUEBLES",
  neto: 1000, iva: 210, otros_impuestos: 15, moneda: "ARS", cuenta_debe: "02.01.02.001.001", cuenta_haber: "01.01.01.001.001.01",
  descripcion: "Orden de pago N° 4", referencia: "OP 4", origen: "orden_pago", estado: "confirmada", cargada_por_nombre: "Tadeo", updated_at: "2026-11-09T10:00:00Z",
};
const CHEQUE = { id: 50, clase: "propio", tipo: "echeq_diferido", banco: "Credicoop", numero: "77", importe: 400000, fecha_emision: "2026-11-09", fecha_pago: "2026-12-15", proveedor_id: 3, beneficiario: "EGGER", estado: "pendiente", origen: "pago", created_at: "2026-11-09T12:00:00Z", updated_at: "2026-11-09T12:00:00Z" };

// ─── Reglas ───

test("renglón de T-OPERACIONES — cuentas por nombre, impuestos juntos, marca GY-F", () => {
  const f = filaOperacion(OP, { cuentas: new Map(CUENTAS.map((c) => [c.codigo, c.nombre])), proveedores: new Map([[3, "EGGER"]]), proyectos: new Map([[8, "M-7495"]]) });
  assert.equal(f.v, "2026-11-09T10:00:00Z");
  assert.deepEqual(f.valores, {
    fecha: "2026-11-09", usuario: "Tadeo", tipo: "PAGO EFECTIVO", entidad: "EGGER", proyecto: "M-7495", centro_costo: "MUEBLES",
    neto: 1000, impuestos: 225, moneda: "ARS", tc: "", debe: "Proveedores", haber: "Caja Principal",
    descripcion: "Orden de pago N° 4 · Ref. OP 4", referencia: "GY-F-5", estado: "CONFIRMADO",
  });
});

test("renglón de R-CHEQUES — estado como el libro; los copiados del libro solo actualizan estado", () => {
  assert.deepEqual(["pendiente", "en_cartera", "entregado", "debitado", "depositado", "rechazado"].map(estadoLibro), ["ACTIVO", "ACTIVO", "ENTREGADO", "PAGADO", "PAGADO", "RECHAZADO"]);
  const f = filaCheque(CHEQUE, { empresa: "Gi amoblamientos S.R.L", proveedores: new Map() });
  assert.deepEqual([f.valores.tipo, f.valores.librador, f.valores.beneficiario, f.valores.estado, f.valores.referencia, f.valores.fecha_transac], ["E-CHEQ PAGO DIFERIDO", "Gi amoblamientos S.R.L", "EGGER", "ACTIVO", "GY-C-50", "2026-11-09"]);
  const d = datosParaLibro({
    operaciones: [OP, { ...OP, id: 6, anulada_at: "x" }, { ...OP, id: 7, origen: "saldo_inicial" }],
    cheques: [CHEQUE, { ...CHEQUE, id: 51, estado: "anulado" }, { id: 52, origen: "libro", referencia: "27", estado: "entregado", entregado_a: "ACERCO", clase: "tercero" }],
    cuentas: CUENTAS,
  });
  assert.deepEqual(d.operaciones.map((o) => o.id), [5], "ni anuladas ni saldos iniciales");
  assert.deepEqual(d.cheques.map((c) => c.id), [50]);
  assert.deepEqual(d.cheques_libro, [{ ref: "27", estado: "ENTREGADO", entregado_a: "ACERCO" }]);
  assert.equal(CLAVE_PANTALLA, CLAVE_LIBRO_FIN);
});

// ─── El script, contra una hoja de mentira ───

// Una regla de lista desplegable de mentira (como DataValidation de Apps Script)
const regla = (lista, allowInvalid = false) => ({
  lista, allowInvalid,
  getAllowInvalid: () => allowInvalid,
  getCriteriaType: () => "VALUE_IN_LIST",
  getCriteriaValues: () => [lista],
  copy: () => { let a = allowInvalid; const b = { setAllowInvalid: (x) => { a = x; return b; }, build: () => regla(lista, a) }; return b; },
});

class Hoja {
  constructor(nombre, filas, formulas = {}, reglas = {}) {
    this.nombre = nombre;
    this.v = filas.map((f) => [...f]);
    this.f = this.v.map((f, i) => f.map((_, j) => formulas[`${i + 1},${j + 1}`] || ""));
    this.notas = new Map();
    this.ancho = filas[0].length;
    this.reglas = reglas; // columna → regla (para todos los renglones de datos)
    this.propias = new Map(); // "r,c" → regla cambiada en esa celda
    this.fallarNotas = false;
  }
  regla(r, c) { return r < 2 ? null : this.propias.has(`${r},${c}`) ? this.propias.get(`${r},${c}`) : this.reglas[c] || null; }
  getName() { return this.nombre; }
  getMaxRows() { return this.v.length; }
  getLastColumn() { return this.ancho; }
  getLastRow() {
    for (let i = this.v.length - 1; i >= 0; i--) if (this.v[i].some((x) => x !== "") || this.f[i].some(Boolean)) return i + 1;
    return 0;
  }
  insertRowsAfter(_, n) { for (let k = 0; k < n; k++) { this.v.push(Array(this.ancho).fill("")); this.f.push(Array(this.ancho).fill("")); } }
  deleteRow(r) {
    this.v.splice(r - 1, 1); this.f.splice(r - 1, 1);
    const nuevas = new Map();
    for (const [k, val] of this.notas) { const [a, b] = k.split(",").map(Number); if (a < r) nuevas.set(k, val); else if (a > r) nuevas.set(`${a - 1},${b}`, val); }
    this.notas = nuevas;
  }
  deleteRows(r, n) { for (let k = 0; k < n; k++) this.deleteRow(r); }
  getRange(r, c, nr = 1, nc = 1) {
    const h = this;
    const celdas = (fn) => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => fn(r + i, c + j)));
    const asegurar = (fila) => { while (h.v.length < fila) h.insertRowsAfter(0, 1); };
    const poner = (a, b, x) => {
      const rg = h.regla(a, b);
      if (rg && !rg.allowInvalid && x !== "" && !rg.lista.includes(x)) {
        throw new Error(`Los datos que ingresaste en la celda ${String.fromCharCode(64 + b)}${a} infringen las reglas de validación de datos establecidas. Ingresa uno de los siguientes valores: ${rg.lista.join(", ")}.`);
      }
      h.v[a - 1][b - 1] = x; h.f[a - 1][b - 1] = "";
    };
    return {
      getValues: () => celdas((a, b) => h.v[a - 1]?.[b - 1] ?? ""),
      getDisplayValues: () => celdas((a, b) => { const x = h.v[a - 1]?.[b - 1] ?? ""; return x instanceof Date ? x.toISOString().slice(0, 10) : String(x); }),
      getFormulas: () => celdas((a, b) => h.f[a - 1]?.[b - 1] ?? ""),
      getNotes: () => celdas((a, b) => h.notas.get(`${a},${b}`) || ""),
      getDataValidations: () => celdas((a, b) => h.regla(a, b)),
      setDataValidations: (m) => m.forEach((fila, i) => fila.forEach((x, j) => h.propias.set(`${r + i},${c + j}`, x))),
      setValues: (m) => { asegurar(r + nr - 1); m.forEach((fila, i) => fila.forEach((x, j) => poner(r + i, c + j, x))); },
      setValue: (x) => { h.v[r - 1][c - 1] = x; },
      setNote: (x) => { h.notas.set(`${r},${c}`, x); },
      setNotes: (m) => { if (h.fallarNotas) throw new Error("Falla de prueba"); m.forEach((fila, i) => h.notas.set(`${r + i},${c}`, fila[0])); },
      clearNote: () => { for (let i = 0; i < nr; i++) h.notas.delete(`${r + i},${c}`); },
      setBackgroundRGB: (...rgb) => { h.fondos = h.fondos || new Map(); h.fondos.set(`${r},${c}`, rgb.join(",")); },
      setBackground: (x) => { h.fondos = h.fondos || new Map(); if (x) h.fondos.set(`${r},${c}`, x); else h.fondos.delete(`${r},${c}`); },
      clearContent: () => celdas((a, b) => { h.v[a - 1][b - 1] = ""; h.f[a - 1][b - 1] = ""; }),
      // Solo lo que se pide: formato (nada acá), listas desplegables o fórmulas
      copyTo: (dest, tipo) => dest._pegar(r, c, nc, tipo),
      _pegar: (rf, cf, ncf, tipo) => {
        asegurar(r + nr - 1);
        for (let i = 0; i < nr; i++) {
          for (let j = 0; j < ncf; j++) {
            if (tipo === "PASTE_FORMULA") { const fo = h.f[rf - 1][cf + j - 1]; if (fo) { h.f[r + i - 1][c + j - 1] = fo; h.v[r + i - 1][c + j - 1] = ""; } }
            if (tipo === "PASTE_DATA_VALIDATION" && h.propias.has(`${rf},${cf + j}`)) h.propias.set(`${r + i},${c + j}`, h.propias.get(`${rf},${cf + j}`));
          }
        }
      },
    };
  }
}

const TITULOS_OPS = ["C", "mes_cierre", "fecha_operación", "usuario", "cod_tipo_op", "id_entidad", "id_proyecto", "centro_costo", "banco_caja", "importe_neto", "Impuestos, retenciones y/o percepciones", "Total", "moneda", "cuenta_debe_override", "cuenta_haber_override", "nombre_debe_auto", "nombre_haber_auto", "descripcion", "referencia_externa", "estado"];
const TITULOS_CHEQUES = ["|", "fecha_transac", "fecha_emision", "tipo", "cant", "librador", "banco", "beneficiario", "Nro Cheque", "vencimiento", "monto", "estado", "dias_al_vto", "ENTREGADO A", "id_op_origen"];
const fila = (titulos, datos) => titulos.map((t) => datos[t] ?? "");

function libroDePrueba() {
  const ops = new Hoja("T-OPERACIONES", [
    TITULOS_OPS,
    fila(TITULOS_OPS, { C: 84, "fecha_operación": new Date(2025, 8, 2), cod_tipo_op: "COMPRA MP", importe_neto: 10, referencia_externa: "HORAS", estado: "CONFIRMADO" }),
    fila(TITULOS_OPS, { C: 85, "fecha_operación": new Date(2026, 10, 1), cod_tipo_op: "PAGO TRANSF", referencia_externa: "GY-F-5", estado: "CONFIRMADO" }),
    fila(TITULOS_OPS, { C: 86, "fecha_operación": new Date(2026, 10, 2), cod_tipo_op: "PAGO EFECTIVO", banco_caja: "CAJA PRINCIPAL", referencia_externa: "GY-F-6", estado: "CONFIRMADO" }),
    Array(TITULOS_OPS.length).fill(""),
  ], { "2,12": "=J2+K2", "3,12": "=J3+K3", "4,12": "=J4+K4" });
  ops.notas.set("3,19", "viejo");
  ops.notas.set("4,19", "v6");
  const cheques = new Hoja("R-CHEQUES", [
    TITULOS_CHEQUES,
    fila(TITULOS_CHEQUES, { "|": 27, vencimiento: new Date(2026, 10, 20), monto: 1000, estado: "ACTIVO" }),
  ], { "2,13": "=J2-TODAY()" });
  return { ops, cheques };
}

function correrScript(hojas, respuesta) {
  const pedidos = [];
  const globales = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({ getSheetByName: (n) => hojas[n] || null, getSpreadsheetTimeZone: () => "America/Argentina/Buenos_Aires" }),
      flush: () => {},
      CopyPasteType: { PASTE_FORMAT: "PASTE_FORMAT", PASTE_DATA_VALIDATION: "PASTE_DATA_VALIDATION", PASTE_FORMULA: "PASTE_FORMULA" },
      DataValidationCriteria: { VALUE_IN_LIST: "VALUE_IN_LIST", VALUE_IN_RANGE: "VALUE_IN_RANGE" },
      ProtectionType: { SHEET: "SHEET", RANGE: "RANGE" },
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    UrlFetchApp: { fetch: (url, o) => { pedidos.push({ url, o }); return { getResponseCode: () => 200, getContentText: () => JSON.stringify(respuesta) }; } },
    ScriptApp: {},
    Utilities: { formatDate: (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` },
  };
  const codigo = scriptLibro({ url: "https://gypi.test/api/finanzas/libro", clave: "gyp_clave" });
  const fn = new Function(...Object.keys(globales), `${codigo}\nreturn pasarLibroGypi;`);
  fn(...Object.values(globales))();
  return pedidos;
}

/** Lo que el script le contó a Gypi al terminar la vuelta. */
const enviado = (pedidos, accion) => pedidos.filter((p) => p.o.method === "post").map((p) => JSON.parse(p.o.payload)).find((x) => x.accion === accion);
const estadoEnviado = (pedidos) => enviado(pedidos, "estado");

test("script — agrega lo nuevo con las fórmulas de arriba, reescribe lo cambiado y borra lo anulado", () => {
  const { ops, cheques } = libroDePrueba();
  const respuesta = datosParaLibro({ operaciones: [OP, { ...OP, id: 7, tipo: "PAGO TRANSF", updated_at: "v7" }], cheques: [CHEQUE, { id: 52, origen: "libro", referencia: "27", estado: "debitado", clase: "propio" }], cuentas: CUENTAS });
  const pedidos = correrScript({ "T-OPERACIONES": ops, "R-CHEQUES": cheques }, respuesta);
  assert.equal(pedidos[0].o.headers.Authorization, "Bearer gyp_clave");

  const marcas = ops.v.slice(1).map((f) => f[18]).filter(Boolean);
  assert.deepEqual(marcas, ["HORAS", "GY-F-5", "GY-F-7"], "el GY-F-6 (anulado) se borró; el manual quedó");
  const r5 = ops.v[2];
  assert.equal(r5[4], "PAGO EFECTIVO", "se reescribió con el tipo nuevo");
  assert.equal(r5[0], 85, "la numeración del renglón no se toca");
  assert.equal(ops.notas.get("3,19"), "2026-11-09T10:00:00Z");
  const r7 = ops.v[3];
  assert.equal(r7[0], 86, "sigue la numeración");
  assert.ok(r7[2] instanceof Date, "la fecha va como fecha");
  assert.deepEqual([r7[9], r7[10], r7[13], r7[14], r7[19]], [1000, 225, "Proveedores", "Caja Principal", "CONFIRMADO"]);
  assert.equal(ops.f[3][11], "=J3+K3", "la fórmula del Total se copió del renglón de arriba");
  assert.equal(r7[8], "", "banco_caja del renglón de arriba no se arrastra");
  assert.equal(ops.notas.get("4,19"), "v7");

  assert.equal(cheques.v[1][11], "PAGADO", "el cheque copiado del libro cambia de estado");
  const nuevo = cheques.v[2];
  assert.deepEqual([nuevo[0], nuevo[3], nuevo[4], nuevo[10], nuevo[11], nuevo[14]], [28, "E-CHEQ PAGO DIFERIDO", 1, 400000, "ACTIVO", "GY-C-50"]);
  assert.equal(cheques.f[2][12], "=J2-TODAY()");

  // Otra pasada sin cambios: nada nuevo
  const antes = JSON.stringify([ops.v, cheques.v]);
  correrScript({ "T-OPERACIONES": ops, "R-CHEQUES": cheques }, respuesta);
  assert.equal(JSON.stringify([ops.v, cheques.v]), antes);
});

test("script — un dato fuera de la lista desplegable no frena el pase ni deja copias (12/11)", () => {
  const { ops, cheques } = libroDePrueba();
  // Como el libro real: la columna usuario (D) solo acepta "Tadeo"
  ops.reglas[4] = regla(["Tadeo"]);
  const op = { ...OP, id: 9, cargada_por_nombre: "Gypi (de Mantenimiento)", updated_at: "v9" };
  const respuesta = datosParaLibro({ operaciones: [OP, op], cheques: [], cuentas: CUENTAS });
  const antes = ops.getLastRow();
  const pedidos = correrScript({ "T-OPERACIONES": ops, "R-CHEQUES": cheques }, respuesta);
  const est = estadoEnviado(pedidos);
  assert.deepEqual(est.errores, []);
  assert.equal(est.avisos.length, 1);
  assert.match(est.avisos[0], /Gypi \(de Mantenimiento\)/);
  const marcas = ops.v.slice(1).map((f) => f[18]).filter(Boolean);
  assert.deepEqual(marcas, ["HORAS", "GY-F-5", "GY-F-9"], "entró una sola vez");
  assert.equal(ops.getLastRow(), antes, "uno borrado (GY-F-6) y uno nuevo");
  assert.equal(ops.v[3][3], "Gypi (de Mantenimiento)");
  assert.equal(ops.regla(4, 4).allowInvalid, true, "en ese renglón la lista pasa a advertencia");
  assert.equal(ops.regla(2, 4).allowInvalid, false, "los renglones a mano no se tocan");
  // Vueltas siguientes: nada se repite
  const foto = JSON.stringify(ops.v);
  correrScript({ "T-OPERACIONES": ops, "R-CHEQUES": cheques }, respuesta);
  correrScript({ "T-OPERACIONES": ops, "R-CHEQUES": cheques }, respuesta);
  assert.equal(JSON.stringify(ops.v), foto);
});

test("script — si algo falla al agregar, se deshace y el error llega a Gypi (sin renglones repetidos)", () => {
  const { ops, cheques } = libroDePrueba();
  ops.fallarNotas = true;
  const respuesta = datosParaLibro({ operaciones: [OP, { ...OP, id: 7, updated_at: "v7" }, { ...OP, id: 8, updated_at: "v8" }], cheques: [CHEQUE], cuentas: CUENTAS });
  for (let k = 0; k < 3; k++) {
    const est = estadoEnviado(correrScript({ "T-OPERACIONES": ops, "R-CHEQUES": cheques }, respuesta));
    assert.match(est.errores[0], /T-OPERACIONES: Falla de prueba/);
  }
  const conDatos = ops.v.slice(1).filter((f) => f[2] !== "" || f[18] !== "");
  assert.deepEqual(conDatos.map((f) => f[18]), ["HORAS", "GY-F-5"], "los renglones agregados quedaron vacíos, ni copias del de arriba");
  assert.equal(cheques.v[2][14], "GY-C-50", "R-CHEQUES pasa igual");
});

test("script — borra sus propias marcas repetidas y lista las copias a mano para confirmar", () => {
  const { ops, cheques } = libroDePrueba();
  const copia = fila(TITULOS_OPS, { C: 90, "fecha_operación": new Date(2026, 10, 12), usuario: "Tadeo", cod_tipo_op: "RESCATE PLAZO FIJO", importe_neto: 1798837.65, descripcion: "Vencimiento Plazo Fijo (Exento) Operacion: 17546006", estado: "CONFIRMADO" });
  ops.v.splice(4, 1, [...ops.v[2]], copia, { ...copia, 0: 91 }, { ...copia, 0: 92 });
  ops.v = ops.v.map((f) => (Array.isArray(f) ? f : TITULOS_OPS.map((_, i) => f[i])));
  ops.f = ops.v.map((f) => f.map(() => ""));
  const respuesta = datosParaLibro({ operaciones: [OP], cheques: [], cuentas: CUENTAS });
  const est = estadoEnviado(correrScript({ "T-OPERACIONES": ops, "R-CHEQUES": cheques }, respuesta));
  assert.deepEqual(ops.v.slice(1).map((f) => f[18]).filter((m) => m.startsWith("GY")), ["GY-F-5"], "el GY-F-5 repetido se borró");
  assert.equal(est.repetidos.length, 1);
  const [r] = est.repetidos;
  assert.equal(r.copias, 2);
  assert.match(r.descripcion, /17546006/);
  assert.equal(ops.v[r.fila - 1][0], 90, "el primero de los iguales");

  // El Dueño confirma: se borran las 2 copias y queda el primero
  const est2 = estadoEnviado(correrScript({ "T-OPERACIONES": ops, "R-CHEQUES": cheques }, { ...respuesta, borrar_repetidos: [{ fila: r.fila, copias: r.copias, firma: r.firma }] }));
  assert.equal(est2.borrados.length, 1);
  assert.equal(est2.repetidos.length, 0);
  assert.equal(ops.v.filter((f) => /17546006/.test(f[17])).length, 1);
  // Un pedido viejo que ya no coincide no borra nada
  const foto = JSON.stringify(ops.v);
  correrScript({ "T-OPERACIONES": ops, "R-CHEQUES": cheques }, { ...respuesta, borrar_repetidos: [{ fila: r.fila, copias: 2, firma: r.firma }] });
  assert.equal(JSON.stringify(ops.v), foto);
});

test("script — lo cargado a mano va a Gypi y lo que le falta queda en amarillo con la nota (etapa 7)", () => {
  const { ops, cheques } = libroDePrueba();
  const base = datosParaLibro({ operaciones: [OP, { ...OP, id: 6, updated_at: "v6" }], cuentas: CUENTAS });
  // Sin fecha del Histórico no se manda nada
  assert.equal(enviado(correrScript({ "T-OPERACIONES": ops, "R-CHEQUES": cheques }, base), "manuales"), undefined);
  const pedidos = correrScript({ "T-OPERACIONES": ops, "R-CHEQUES": cheques }, { ...base, manuales_desde: "2025-01-01", revisado: true, pendientes: [2] });
  const m = enviado(pedidos, "manuales");
  assert.deepEqual(m.grilla[0], COLUMNAS_MANUAL);
  assert.equal(m.grilla[1][0], "2025-09-02", "la fecha va como AAAA-MM-DD");
  assert.equal(m.grilla[1][9], "HORAS");
  assert.equal(m.grilla.length, 4, "un renglón por renglón del libro, así Gypi los numera igual");
  assert.equal(ops.notas.get("2,19"), NOTA_MANUAL);
  assert.equal(ops.fondos.get("2,19"), "255,242,168", "amarillo");
  assert.equal(ops.notas.get("3,19"), "2026-11-09T10:00:00Z", "los renglones de Gypi no se tocan");
  // Antes de la fecha del Histórico va vacío
  const antes = enviado(correrScript({ "T-OPERACIONES": ops, "R-CHEQUES": cheques }, { ...base, manuales_desde: "2026-01-01", revisado: true, pendientes: [2] }), "manuales");
  assert.deepEqual(antes.grilla[1], []);
  // Cuando ya entró a Gypi (o se ignoró) se despinta
  correrScript({ "T-OPERACIONES": ops, "R-CHEQUES": cheques }, { ...base, manuales_desde: "2025-01-01", revisado: true, pendientes: [] });
  assert.equal(ops.notas.get("2,19"), undefined);
  assert.equal(ops.fondos.has("2,19"), false);
});

// ─── Servidor ───

test("/api/finanzas/libro — GET solo con la clave de la empresa; POST solo el Dueño", async () => {
  const { clave, hash } = generarClave(E);
  const leidas = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes(`/rest/v1/config_sistema`), respond: (u, o) => (o?.method && o.method !== "GET" ? { status: 200, body: [] } : { status: 200, body: [{ clave: CLAVE_LIBRO_FIN, valor: { hash } }] }) },
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ nombre: "Gi", plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/fin_operaciones"), respond: (u) => { leidas.push(u); return { status: 200, body: [OP] }; } },
    { match: (u) => u.includes("/rest/v1/fin_cheques"), respond: () => ({ status: 200, body: [CHEQUE] }) },
    { match: (u) => u.includes("/rest/v1/fin_cuentas"), respond: () => ({ status: 200, body: CUENTAS }) },
    { match: (u) => u.includes("/rest/v1/proveedores"), respond: () => ({ status: 200, body: [{ id: 3, nombre: "EGGER" }] }) },
    { match: (u) => u.includes("/rest/v1/proyectos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/fin_tipos_operacion"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/empleados"), respond: () => ({ status: 200, body: [{ id: EMP, nombre: "Tadeo" }] }) },
  ]);
  const get = (k) => api.GET(new Request("http://localhost/api/finanzas/libro", { headers: { Authorization: `Bearer ${k}` } }));
  assert.equal((await get("cualquiera")).status, 401);
  assert.equal((await get(generarClave(E).clave)).status, 401, "otra clave de la misma empresa no sirve");
  const res = await get(clave);
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.deepEqual([d.operaciones[0].valores.referencia, d.cheques[0].valores.referencia], ["GY-F-5", "GY-C-50"]);
  assert.match(leidas[0], /anulada_at=is\.null&origen=not\.in\.\(saldo_inicial,libro\)/);
  assert.equal(d.cambios_cuentas, undefined, "un plan sin las cuentas repetidas de la propuesta no recibe cambios");

  const tok = async (rol) => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
  const post = async (rol) => api.POST(new Request("http://localhost/api/finanzas/libro", { method: "POST", headers: { Authorization: `Bearer ${await tok(rol)}` }, body: "{}" }));
  assert.equal((await post("administrativo")).status, 403);
  const ok = await post("gerencial");
  assert.equal(ok.status, 200);
  assert.match((await ok.json()).script, /function instalarLibroGypi\(\)/);
});

test("/api/finanzas/libro — el script cuenta cómo salió y el Dueño confirma qué copias borrar", async () => {
  const { clave, hash } = generarClave(E);
  let valor = { hash };
  const parches = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    {
      match: (u) => u.includes(`/rest/v1/config_sistema`),
      respond: (u, o) => {
        if (o?.method === "PATCH") { valor = JSON.parse(o.body).valor; parches.push(valor); return { status: 200, body: [] }; }
        return { status: 200, body: [{ clave: CLAVE_LIBRO_FIN, valor }] };
      },
    },
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ nombre: "Gi", plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
  ]);
  const rep = { fila: 8132, copias: 26, firma: "2026-11-12 | Tadeo | RESCATE", fecha: "12/11/2026", descripcion: "Vencimiento Plazo Fijo", total: "$1.798.837,65" };
  const estado = (k, cuerpo) => api.POST(new Request("http://localhost/api/finanzas/libro", { method: "POST", headers: { Authorization: `Bearer ${k}`, "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) }));
  assert.equal((await estado(generarClave(E).clave, { accion: "estado" })).status, 401, "otra clave no sirve");
  const r = await estado(clave, { accion: "estado", errores: ["T-OPERACIONES: Exception: Los datos que ingresaste en la celda D8281 infringen las reglas"], avisos: [], repetidos: [rep, { fila: 1, copias: 1, firma: "x" }], borrados: [] });
  assert.equal(r.status, 200);
  assert.equal(valor.hash, hash, "la clave sigue");
  assert.equal(valor.estado.repetidos.length, 1, "el renglón de títulos no cuenta");
  assert.match(valor.estado.errores[0], /D8281/);

  const tok = (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol: "gerencial" })).token;
  const pedir = (repetidos) => api.POST(new Request("http://localhost/api/finanzas/libro", { method: "POST", headers: { Authorization: `Bearer ${tok}` }, body: JSON.stringify({ accion: "borrar_repetidos", repetidos }) }));
  assert.equal((await pedir([{ fila: 5, firma: "inventado" }])).status, 400, "solo lo que mostró el script");
  const ok = await pedir([{ fila: 8132, firma: rep.firma }]);
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).copias, 26);
  assert.deepEqual(valor.borrar, [{ fila: 8132, copias: 26, firma: rep.firma }]);

  // El script los borró: deja de estar pedido
  await estado(clave, { accion: "estado", errores: [], avisos: [], repetidos: [], borrados: [rep] });
  assert.deepEqual(valor.borrar, []);
  assert.equal(valor.estado.borrados.length, 1);
});

// ─── 19/11: el libro como copia completa de Gypi ───

test("copia completa — también va lo del libro; el cliente de la lista y el tipo de cambio", () => {
  const ops = [OP, { ...OP, id: 7, origen: "saldo_inicial" }, { ...OP, id: 8, origen: "libro" }];
  assert.deepEqual(datosParaLibro({ operaciones: ops }).operaciones.map((o) => o.id), [5], "sin copia completa, como antes");
  const d = datosParaLibro({ operaciones: ops, espejoCompleto: "2026-11-19T12:00:00Z" });
  assert.deepEqual(d.operaciones.map((o) => o.id), [5, 7, 8]);
  assert.deepEqual(d.espejo_completo, { version: "2026-11-19T12:00:00Z" });
  const cobro = filaOperacion({ ...OP, proveedor_id: null, cliente_id: 4, entidad: "felipe", moneda: "USD", tipo_cambio: 1450 }, { clientes: new Map([[4, "Felipe Omar Guzmán"]]) });
  assert.equal(cobro.valores.entidad, "Felipe Omar Guzmán", "el cliente elegido, no el nombre escrito");
  assert.equal(cobro.valores.tc, 1450);
  assert.equal(filaOperacion({ ...OP, proveedor_id: null, entidad: "Juan" }).valores.entidad, "Juan");
});

test("copia completa — se pide con el script andando, el histórico pasado y sin renglones a mano pendientes", () => {
  assert.match(requisitosEspejo({ cfg: null, hayHistorico: true }).motivo, /conectá el libro/);
  assert.match(requisitosEspejo({ cfg: { hash: "h" }, hayHistorico: true }).motivo, /todavía no corrió/);
  assert.match(requisitosEspejo({ cfg: { hash: "h", ultima_lectura: "x" }, hayHistorico: false }).motivo, /Histórico del libro/);
  assert.match(requisitosEspejo({ cfg: { hash: "h", ultima_lectura: "x", manuales: { total: 3 } }, hayHistorico: true }).motivo, /3 renglones cargados a mano/);
  assert.deepEqual(requisitosEspejo({ cfg: { hash: "h", ultima_lectura: "x", manuales: { total: 0 } }, hayHistorico: true }), { ok: true });
});

function correrScriptConProps(hojas, respuesta, props) {
  const pedidos = [];
  const libro = {
    getSheetByName: (n) => hojas[n] || null,
    getSpreadsheetTimeZone: () => "America/Argentina/Buenos_Aires",
  };
  const globales = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => libro,
      flush: () => {},
      CopyPasteType: { PASTE_FORMAT: "PASTE_FORMAT", PASTE_DATA_VALIDATION: "PASTE_DATA_VALIDATION", PASTE_FORMULA: "PASTE_FORMULA" },
      DataValidationCriteria: { VALUE_IN_LIST: "VALUE_IN_LIST", VALUE_IN_RANGE: "VALUE_IN_RANGE" },
      ProtectionType: { SHEET: "SHEET", RANGE: "RANGE" },
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    UrlFetchApp: { fetch: (url, o) => { pedidos.push({ url, o }); return { getResponseCode: () => 200, getContentText: () => JSON.stringify(respuesta) }; } },
    ScriptApp: {},
    PropertiesService: { getDocumentProperties: () => ({ getProperty: (k) => props.get(k) ?? null, setProperty: (k, v) => props.set(k, v) }) },
    Utilities: { formatDate: () => "20261119_0900" },
  };
  // La copia de respaldo: una hoja más con los mismos datos
  for (const h of Object.values(hojas)) {
    h.copyTo = () => {
      const bk = new Hoja("copia", h.v.map((f) => [...f]));
      bk.setName = (n) => { bk.nombre = n; hojas[n] = bk; return bk; };
      bk.getDataRange = () => ({ copyTo: () => {} });
      return bk;
    };
  }
  const codigo = scriptLibro({ url: "https://gypi.test/api/finanzas/libro", clave: "gyp_clave" });
  new Function(...Object.keys(globales), `${codigo}\nreturn pasarLibroGypi;`)(...Object.values(globales))();
  return pedidos;
}

test("script — copia completa: respaldo, todo lo de Gypi en orden de fecha con las fórmulas, una sola vez", () => {
  const { ops, cheques } = libroDePrueba();
  const hojas = { "T-OPERACIONES": ops, "R-CHEQUES": cheques };
  const props = new Map();
  const operaciones = [
    { ...OP, id: 5, fecha: "2026-11-09" },
    { ...OP, id: 8, fecha: "2025-09-02", origen: "libro", tipo: "COMPRA MP", updated_at: "v8" },
    { ...OP, id: 9, fecha: "2026-01-15", origen: "saldo_inicial", moneda: "USD", tipo_cambio: 1200, updated_at: "v9" },
  ];
  const respuesta = datosParaLibro({ operaciones, cuentas: CUENTAS, espejoCompleto: "2026-11-19T12:00:00Z" });
  const est = estadoEnviado(correrScriptConProps(hojas, respuesta, props));
  assert.deepEqual(est.errores, []);
  assert.ok(hojas["T-OPERACIONES_bk_espejo_20261119_0900"], "quedó la copia de respaldo");
  assert.equal(hojas["T-OPERACIONES_bk_espejo_20261119_0900"].v[1][18], "HORAS", "con lo de antes");
  const datos = ops.v.slice(1).filter((f) => f[18] !== "");
  assert.deepEqual(datos.map((f) => f[18]), ["GY-F-8", "GY-F-9", "GY-F-5"], "solo lo de Gypi, por fecha (el manual HORAS ya está en Gypi como GY-F-8)");
  assert.deepEqual(datos.map((f) => f[0]), [1, 2, 3], "numeración desde 1");
  assert.ok(datos.every((_, i) => ops.f[i + 1][11]), "cada renglón tiene la fórmula del Total del libro");
  assert.equal(ops.v[0][TITULOS_OPS.length], "tipo_cambio", "se agregó la columna del tipo de cambio");
  assert.equal(props.get("gypi_espejo_version"), "2026-11-19T12:00:00Z");
  assert.match(est.avisos.join(" "), /copia completa de Gypi \(3 renglones\)/);

  // Las vueltas siguientes no lo vuelven a reescribir
  const foto = JSON.stringify(ops.v);
  correrScriptConProps(hojas, respuesta, props);
  assert.equal(JSON.stringify(ops.v), foto);
});

test("/api/finanzas/libro — pasar a copia completa: el Dueño, con los requisitos; la clave nueva lo conserva", async () => {
  const { hash } = generarClave(E);
  let valor = { hash, ultima_lectura: "2026-11-19T10:00:00Z", manuales: { total: 2 } };
  let delLibro = [{ fecha: "2025-09-01" }];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    {
      match: (u) => u.includes("/rest/v1/config_sistema"),
      respond: (u, o) => {
        if (o?.method === "PATCH") { valor = JSON.parse(o.body).valor; return { status: 200, body: [] }; }
        return { status: 200, body: [{ clave: CLAVE_LIBRO_FIN, valor }] };
      },
    },
    { match: (u) => u.includes("/rest/v1/fin_operaciones"), respond: (u) => ({ status: 200, body: u.includes("origen=eq.libro") ? delLibro : [] }) },
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ nombre: "Gi", plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
  ]);
  const tok = async (rol) => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
  const post = async (rol, cuerpo) => api.POST(new Request("http://localhost/api/finanzas/libro", { method: "POST", headers: { Authorization: `Bearer ${await tok(rol)}` }, body: JSON.stringify(cuerpo) }));
  assert.equal((await post("administrativo", { accion: "espejo_completo" })).status, 403);
  let res = await post("gerencial", { accion: "espejo_completo" });
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /2 renglones cargados a mano/);
  valor = { ...valor, manuales: { total: 0 } };
  delLibro = [];
  res = await post("gerencial", { accion: "espejo_completo" });
  assert.equal(res.status, 409, "sin histórico pasado no");
  delLibro = [{ fecha: "2025-09-01" }];
  res = await post("gerencial", { accion: "espejo_completo" });
  assert.equal(res.status, 200);
  assert.ok(valor.espejo_completo_at);
  const at = valor.espejo_completo_at;
  res = await post("gerencial", {});
  assert.equal(res.status, 200);
  assert.equal(valor.espejo_completo_at, at, "con una clave nueva sigue siendo copia completa");
});

test("/api/finanzas/historico — con el libro como copia completa ya no se vuelve a pasar", async () => {
  const hist = await import("../app/api/finanzas/historico/route.js");
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: () => ({ status: 200, body: [{ valor: { hash: "h", espejo_completo_at: "2026-11-19T12:00:00Z" } }] }) },
    { match: (u) => u.includes("/rest/v1/fin_operaciones"), respond: (u, o) => { if (o?.method && o.method !== "GET") escrito.push(u); return { status: 200, body: [] }; } },
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ nombre: "Gi", plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
  ]);
  const tok = (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol: "gerencial" })).token;
  for (const cuerpo of [{ accion: "cargar", operaciones: [{}] }, { accion: "anular", ids: [3] }]) {
    const res = await hist.POST(new Request("http://localhost/api/finanzas/historico", { method: "POST", headers: { Authorization: `Bearer ${tok}` }, body: JSON.stringify(cuerpo) }));
    assert.equal(res.status, 409, cuerpo.accion);
    assert.match((await res.json()).error, /copia completa de Gypi/);
  }
  assert.equal(escrito.length, 0);
});

// ─── Respaldo semanal en Drive (14/11) ───

test("script — el respaldo semanal guarda el zip en Drive, deja los últimos 8 y avisa a Gypi", () => {
  const pedidos = [];
  const archivos = Array.from({ length: 9 }, (_, i) => ({ fecha: new Date(2026, 9, i + 1), tirado: false }));
  let creados = 0;
  const carpeta = {
    createFile: (b) => { creados++; archivos.push({ fecha: new Date(2026, 10, 15), tirado: false, nombre: b.nombre }); },
    getFiles: () => { let i = 0; const l = archivos.map((a) => ({ getDateCreated: () => a.fecha, setTrashed: (x) => { a.tirado = x; } })); return { hasNext: () => i < l.length, next: () => l[i++] }; },
  };
  const blob = { nombre: "", setName(n) { this.nombre = n; return this; }, setContentType() { return this; }, getBytes: () => new Uint8Array(1234) };
  const globales = {
    UrlFetchApp: { fetch: (url, o) => { pedidos.push({ url, o }); return { getResponseCode: () => 200, getContentText: () => "", getBlob: () => blob }; } },
    DriveApp: { getFoldersByName: () => ({ hasNext: () => false }), createFolder: () => carpeta },
    Utilities: { formatDate: () => "2026-11-15" },
    SpreadsheetApp: {}, LockService: {}, ScriptApp: {},
  };
  const codigo = scriptLibro({ url: "https://gypi.test/api/finanzas/libro", clave: "gyp_clave" });
  new Function(...Object.keys(globales), `${codigo}\nreturn respaldarGypi;`)(...Object.values(globales))();
  assert.equal(pedidos[0].url, "https://gypi.test/api/finanzas/libro?respaldo=1");
  assert.equal(creados, 1);
  assert.equal(blob.nombre, "gypi-respaldo-2026-11-15.zip");
  assert.equal(archivos.filter((a) => a.tirado).length, 2, "de 10 quedan los últimos 8");
  assert.ok(!archivos.at(-1).tirado, "el nuevo queda");
  assert.deepEqual(JSON.parse(pedidos[1].o.payload), { accion: "respaldo", carpeta: "Gypi - respaldos", nombre: "gypi-respaldo-2026-11-15.zip", bytes: 1234 });
  assert.match(codigo, /onWeekDay\(ScriptApp\.WeekDay\.SUNDAY\)/);
});

test("/api/finanzas/libro — ?respaldo=1 da el zip con la clave; el script cuenta cómo salió", async () => {
  const { clave, hash } = generarClave(E);
  let valor = { hash };
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    {
      match: (u) => u.includes("/rest/v1/config_sistema"),
      respond: (u, o) => { if (o?.method === "PATCH") { valor = JSON.parse(o.body).valor; return { status: 200, body: [] }; } return { status: 200, body: [{ clave: CLAVE_LIBRO_FIN, valor }] }; },
    },
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ id: E, nombre: "Gi", slug: "gi", plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/fin_operaciones"), respond: () => ({ status: 200, body: [OP] }) },
    { match: (u) => u.includes("/rest/v1/"), respond: () => ({ status: 200, body: [] }) },
  ]);
  const pedir = (k) => api.GET(new Request("http://localhost/api/finanzas/libro?respaldo=1", { headers: { Authorization: `Bearer ${k}` } }));
  assert.equal((await pedir("gyp_otra")).status, 401);
  const r = await pedir(clave);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("Content-Type"), "application/zip");
  assert.match(r.headers.get("Content-Disposition"), /gypi-gi-\d{4}-\d{2}-\d{2}\.zip/);
  const bytes = new Uint8Array(await r.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 2)], [0x50, 0x4b], "es un zip");
  const post = await api.POST(new Request("http://localhost/api/finanzas/libro", { method: "POST", headers: { Authorization: `Bearer ${clave}` }, body: JSON.stringify({ accion: "respaldo", nombre: "gypi-respaldo-2026-11-15.zip", bytes: 2048, carpeta: "Gypi - respaldos" }) }));
  assert.equal(post.status, 200);
  assert.deepEqual([valor.respaldo.nombre, valor.respaldo.bytes, valor.hash], ["gypi-respaldo-2026-11-15.zip", 2048, hash]);
});

test("script — E2: como copia de Gypi, T-OPERACIONES y R-CHEQUES avisan al escribir a mano (una sola vez); si no, nada", () => {
  const protecciones = [];
  const conProteccion = (h) => {
    h.protecciones = [];
    h.protect = () => {
      const p = { desc: "", aviso: false, setDescription(d) { this.desc = d; return this; }, setWarningOnly(v) { this.aviso = v; return this; }, getDescription() { return this.desc; }, remove() { h.protecciones = h.protecciones.filter((x) => x !== p); } };
      h.protecciones.push(p);
      protecciones.push(p);
      return p;
    };
    h.getProtections = () => h.protecciones;
    return h;
  };
  const correr = correrScriptConProps;
  const { ops, cheques } = libroDePrueba();
  const hojas = { "T-OPERACIONES": conProteccion(ops), "R-CHEQUES": conProteccion(cheques) };
  // Sin copia completa: no protege
  correr(hojas, datosParaLibro({ operaciones: [], cuentas: CUENTAS }), new Map());
  assert.equal(protecciones.length, 0);
  const props = new Map();
  const respuesta = datosParaLibro({ operaciones: [{ ...OP, id: 5, fecha: "2026-11-09" }], cuentas: CUENTAS, espejoCompleto: "2026-11-19T12:00:00Z" });
  const est = estadoEnviado(correr(hojas, respuesta, props));
  assert.deepEqual(est.errores, []);
  assert.equal(ops.protecciones.length, 1);
  assert.equal(cheques.protecciones.length, 1);
  assert.equal(ops.protecciones[0].aviso, true, "solo advertencia: no bloquea a nadie");
  assert.match(ops.protecciones[0].desc, /Copia de Gypi/);
  assert.match(est.avisos.join(" "), /R-CHEQUES quedó con aviso/);
  correr(hojas, respuesta, props);
  assert.equal(protecciones.length, 2, "no la vuelve a poner");
});
