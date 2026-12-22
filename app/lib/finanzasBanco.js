// app/lib/finanzasBanco.js — Finanzas, parte F5a: el extracto del banco
// contra lo que tiene Gypi (sin migración; los movimientos nuevos van a
// fin_operaciones con origen "banco").
//
//   1. Emparejar: cada renglón del extracto busca en Gypi una operación de esa
//      cuenta con el mismo importe (entrada o salida) y fecha cercana (hasta 7
//      días): el pago a un proveedor, el e-cheq debitado, el cobro por
//      transferencia. Lo que ya se cargó desde un extracto anterior se
//      reconoce por su marca (origen_id) y no se repite. Desde el 13/11 lo de
//      otro extracto también se empareja por importe y fecha (hasta 3 días), y
//      lo que queda sin pareja pero se parece a algo ya cargado sale como
//      sospechoso (🔴 mismo día, 🟡 hasta 3 días).
//   2. Sugerir: lo que falta sale con el tipo y la cuenta de enfrente que se
//      usaron antes para ese texto del banco. Se aprende del libro
//      (T-OPERACIONES, la descripción es el texto del extracto) y de lo que se
//      confirma acá. Si la transferencia trae CUIT, se sugiere lo que se usó
//      para ese CUIT (el proveedor, la caja de la persona, el sueldo…).
//   3. Confirmar: cada renglón elegido es una operación; el banco va al debe si
//      entra plata y al haber si sale.
import { claveNombre } from "./finanzasProveedores";
import { esParte, marcaBase } from "./finanzasReparto";

export const ORIGEN_BANCO = "banco";
/** 30/11: el pase entre cajas de una planilla (finanzasTesoreria.js TIPO_TRANSFERENCIA). */
export const TIPO_PASE = "TRANSFERENCIA ENTRE CAJAS";
export const CLAVE_REGLAS_BANCO = "finanzas_reglas_banco";
export const DIAS_EMPAREJAR = 7;
/** Mismo importe hasta estos días = posible repetido (13/11; finanzasRepetidos.js). */
export const DIAS_SOSPECHA = 3;
export const MAX_REGLAS = 600;
export const MAX_MOVIMIENTOS = 2000;
/**
 * 30/11: el débito de un cheque que Gypi ya marcó (origen "cheque") puede
 * llegar al banco bastante después de la fecha de pago: se busca desde 4 días
 * antes hasta 35 días después (como el listado de e-cheq). Antes, con más de
 * 7 días, el extracto lo cargaba otra vez.
 */
export const CHEQUE_ANTES = 4;
export const CHEQUE_DESPUES = 35;
/** 30/11: la devolución de un plazo fijo, hasta 10 días después del vencimiento (fines de semana y feriados). */
export const DIAS_PLAZO_BANCO = 10;

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
const txt = (v, max = 300) => String(v ?? "").replace(/[−–]/g, "-").replace(/\s+/g, " ").trim().slice(0, max);
const sinAcentos = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "");
const dias = (a, b) => Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86400000;
/** Días de b a a, con signo (a después de b = positivo). */
const diasDesde = (a, b) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86400000);

/** ¿Este renglón del banco puede ser esa operación de Gypi, por la fecha? */
function fechaQueSirve(o, f) {
  if (o.origen === "cheque") {
    const d = diasDesde(f.fecha, o.fecha);
    return d >= -CHEQUE_ANTES && d <= CHEQUE_DESPUES;
  }
  return dias(o.fecha, f.fecha) <= (o.origen === ORIGEN_BANCO ? DIAS_SOSPECHA : DIAS_EMPAREJAR);
}

/**
 * 30/11 (Tadeo: el interés del plazo fijo quedaba dos veces): el banco
 * devuelve el capital y el interés en un solo renglón, y Gypi los tiene en
 * dos (vencimiento pf<cert>:r e interés pf<cert>:i). El renglón es de ese
 * plazo si entra de 1 día antes a 10 después del vencimiento y trae más que
 * el capital, hasta el doble del interés. Manda el banco: si el interés que
 * pagó no es igual al de Gypi, se avisa para dejarlo como dice el banco.
 * @returns {Map<number, { r: object, i: object, ajuste: { id: number, de: number, a: number } | null }>} índice del renglón → el plazo
 */
export function plazosEnUnRenglon(filas = [], deCuenta = [], cuenta, usadas = new Set(), usd = false) {
  const porCert = new Map();
  for (const o of deCuenta) {
    if (usadas.has(o.id) || o.origen !== "plazo_fijo") continue;
    const m = String(o.origen_id || "").match(/^pf(.+):([ri])$/);
    if (m) porCert.set(m[1], { ...(porCert.get(m[1]) || {}), [m[2]]: o });
  }
  const parejas = [];
  for (const [fi, f] of filas.entries()) {
    if (f.op || !(f.importe > 0)) continue;
    for (const [cert, g] of porCert) {
      if (!g.r || !g.i) continue;
      const capital = movimientoEnCuenta(g.r, cuenta, usd);
      const interes = movimientoEnCuenta(g.i, cuenta, usd);
      if (!(capital > 0) || !(interes > 0)) continue;
      const d = diasDesde(f.fecha, g.r.fecha);
      if (d < -1 || d > DIAS_PLAZO_BANCO) continue;
      const ganado = centavos(f.importe - capital);
      if (!(ganado > 0) || ganado > interes * 2 + 1) continue;
      parejas.push({ fi, cert, g, ganado, interes, puntos: Math.abs(ganado - interes) / interes + Math.abs(d) / 100 });
    }
  }
  parejas.sort((a, b) => a.puntos - b.puntos || a.fi - b.fi);
  const out = new Map();
  const certs = new Set();
  for (const p of parejas) {
    if (out.has(p.fi) || certs.has(p.cert)) continue;
    certs.add(p.cert);
    out.set(p.fi, { r: p.g.r, i: p.g.i, ajuste: Math.abs(p.ganado - p.interes) >= 0.01 ? { id: p.g.i.id, de: p.interes, a: p.ganado } : null });
  }
  return out;
}

/**
 * 22/12 (T1, auditoría: un plazo fijo entraba por el libro, el extracto, la
 * planilla y la orden de pago, y Gypi los unía solo por importe y fecha): cada
 * paso de un plazo fijo tiene una marca única, "pf<certificado>:<paso>"
 * (c = constitución, r = vencimiento, i = interés, ij = interés que vino con el
 * capital). Es la misma que ya usaba el registro de plazos fijos en origen_id;
 * desde la migración 254 va también en la columna hecho, y la base no deja
 * guardar dos veces la misma marca viva.
 */
export const claveHecho = (certificado, paso) => `pf${certificado}:${paso}`;

/**
 * El plazo fijo que nombra un renglón del banco ("Constitucion de Plazo Fijo
 * (Exento) Operacion: 17633910 - Circular: 037"), o null. El paso sale del
 * texto (constitución, vencimiento, interés) y, si no lo dice, del sentido:
 * sale plata = constitución, entra = vencimiento.
 * @returns {{ certificado: string, paso: "c"|"r"|"i" } | null}
 */
export function plazoDelBanco(descripcion, importe = 0) {
  const s = sinAcentos(txt(descripcion)).toLowerCase();
  if (!/plazo\s*fijo|\bp\.?\s?f\.?\s/.test(s)) return null;
  const m = s.match(/operacion\s*(?:n[°º.]?\s*)?:?\s*(\d{6,})/) || s.match(/certificado\s*(?:n[°º.]?\s*)?:?\s*(\d{6,})/);
  if (!m) return null;
  const n = Number(importe) || 0;
  let paso = null;
  if (/constituc|\balta\b/.test(s)) paso = "c";
  else if (/vencim|rescat|cancelac|acreditac|devoluc/.test(s)) paso = "r";
  else if (/interes|rendim/.test(s)) paso = "i";
  else if (n < 0) paso = "c";
  else if (n > 0) paso = "r";
  if (!paso) return null;
  // Una constitución saca plata del banco y un vencimiento o un interés la trae
  if ((paso === "c" && n > 0) || (paso !== "c" && n < 0)) return null;
  return { certificado: m[1], paso };
}

/** ¿El texto nombra ese número (sin ser parte de otro número)? */
function nombraNumero(descripcion, numero) {
  const d = String(descripcion || "");
  for (let i = d.indexOf(numero); i >= 0; i = d.indexOf(numero, i + 1)) {
    if (!/\d/.test(d.charAt(i - 1)) && !/\d/.test(d.charAt(i + numero.length))) return true;
  }
  return false;
}

/**
 * ¿Esta operación de Gypi es ese paso de ese plazo fijo? Por la marca (hecho u
 * origen_id del registro de plazos fijos) o, si vino del libro, de una carga a
 * mano o de otro extracto, porque su texto nombra el certificado y mueve la
 * cuenta del banco en el mismo sentido que el renglón.
 */
function esPasoDelPlazo(o, pf, cuenta, signo, usd) {
  const clave = claveHecho(pf.certificado, pf.paso);
  if (o.hecho) return o.hecho === clave;
  if (o.origen === "plazo_fijo" && /^pf.+:[a-z]+$/.test(String(o.origen_id || ""))) return o.origen_id === clave;
  if (Math.sign(movimientoEnCuenta(o, cuenta, usd)) !== signo || !nombraNumero(o.descripcion, pf.certificado)) return false;
  // El interés solo, si el texto lo dice; constitución y vencimiento, si no es un interés
  const esInteres = /RENDIMIENTOS FINANCIEROS/i.test(String(o.tipo || "")) || /inter[eé]s/i.test(String(o.descripcion || ""));
  return pf.paso === "i" ? esInteres : !esInteres;
}

/** El CUIT que trae el texto del banco ("30717953866-FAC-…"), o null. */
export function cuitDe(descripcion) {
  const m = txt(descripcion).match(/(?:^|\D)((?:20|23|24|27|30|33|34)\d{9})(?:\D|$)/);
  return m ? m[1] : null;
}

/** El nombre que sigue al CUIT ("…-FAC-VINY INDUSTRIES S.A. CBU Destino…" → "VINY INDUSTRIES S.A."), o "". */
export function nombreDe(descripcion) {
  const m = txt(descripcion).match(/(?:20|23|24|27|30|33|34)\d{9}\s*-\s*[A-Z]{2,4}\s*-\s*(.+?)(?:\s+CBU\b.*)?$/i);
  return m ? txt(m[1], 120) : "";
}

/**
 * El texto del banco sin números ni datos de la persona, con las palabras
 * cortadas a 3 letras, para reconocer el mismo concepto aunque el resumen en
 * PDF y la descarga de Internet lo escriban un poco distinto:
 * "Impuesto Ley 25.413 Alic Gral s/Debitos" y "… Ali Gral …" → "IMP LEY ALI GRA DEB".
 */
export function claveTexto(descripcion) {
  let s = sinAcentos(txt(descripcion)).toUpperCase().replace(/\bI\.\s?V\.\s?A\.?/g, "IVA");
  // Lo que viene después del CUIT es de cada persona; CBU, operación y cuenta, también
  s = s.replace(/(?:20|23|24|27|30|33|34)\d{9}.*$/, "").replace(/\b(CBU|OPERACION|CUENTA|ENTE|TIPO DE PAGO)\b.*$/, (m, k) => (k === "ENTE" || k === "TIPO DE PAGO" ? m : ""));
  s = s.replace(/[^A-Z ]+/g, " ").replace(/\s+/g, " ").trim();
  return s.split(" ").filter((w) => w.length > 1).slice(0, 8).map((w) => w.slice(0, 3)).join(" ");
}

/** Clave de la regla: el sentido (entra / sale) y el texto o el CUIT. */
const claveRegla = (signo, k) => `${signo > 0 ? "+" : "-"}${k}`;

/**
 * 30/11: la planilla de una caja trae la categoría ("COMIDA", "Desarrollista
 * 31-6 CCh") y los pases dicen la otra caja ("CAJA Gi"). Cada una es una regla
 * propia: "@COMIDA" y ">CAJA GI".
 */
const claveNombreRegla = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim().slice(0, 80);
const claveCategoria = (c) => (claveNombreRegla(c) ? `@${claveNombreRegla(c)}` : "");
const claveOtraCaja = (c) => (claveNombreRegla(c) ? `>${claveNombreRegla(c)}` : "");

/** Suma un caso a las reglas: { clave: { tipo, contra, entidad, n } } guardando el más usado. */
function sumar(cuentaReglas, clave, caso, peso = 1) {
  const r = cuentaReglas[clave] || { casos: {} };
  const k = `${caso.tipo}|${caso.contra}|${caso.entidad || ""}`;
  r.casos[k] = (r.casos[k] || 0) + peso;
  cuentaReglas[clave] = r;
}

function resumir(cuentaReglas) {
  const out = {};
  for (const [clave, { casos }] of Object.entries(cuentaReglas)) {
    const [k, n] = Object.entries(casos).sort((a, b) => b[1] - a[1])[0];
    const [tipo, contra, entidad] = k.split("|");
    out[clave] = { tipo, contra, ...(entidad ? { entidad } : {}), n: Math.round(n * 10) / 10 };
  }
  return out;
}

/**
 * Las reglas de una cuenta de banco aprendidas del libro (hoja T-OPERACIONES,
 * con títulos en la primera fila).
 * @returns {{ reglas: object, usadas: number, error?: string }}
 */
export function reglasDelLibro(grilla, cuenta) {
  const titulos = (grilla?.[0] || []).map((t) => String(t || "").trim().toLowerCase());
  const col = (n) => titulos.indexOf(n);
  const c = { tipo: col("cod_tipo_op"), entidad: col("id_entidad"), desc: col("descripcion"), debe: col("cuenta_debe_final"), haber: col("cuenta_haber_final") };
  if ([c.tipo, c.desc, c.debe, c.haber].some((i) => i < 0)) {
    return { reglas: {}, usadas: 0, error: "La hoja T-OPERACIONES no tiene las columnas cod_tipo_op, descripcion, cuenta_debe_final y cuenta_haber_final." };
  }
  const acum = {};
  let usadas = 0;
  for (const f of grilla.slice(1)) {
    const debe = String(f?.[c.debe] || "").trim();
    const haber = String(f?.[c.haber] || "").trim();
    if (debe !== cuenta && haber !== cuenta) continue;
    const tipo = txt(f[c.tipo], 80);
    const desc = txt(f[c.desc]);
    if (!tipo || !desc) continue;
    const signo = debe === cuenta ? 1 : -1;
    const contra = signo > 0 ? haber : debe;
    if (!contra || contra === cuenta) continue;
    const entidad = c.entidad >= 0 ? txt(f[c.entidad], 120) : "";
    const k = claveTexto(desc);
    if (k) sumar(acum, claveRegla(signo, k), { tipo, contra });
    const cuit = cuitDe(desc);
    if (cuit) sumar(acum, claveRegla(signo, `#${cuit}`), { tipo, contra, entidad: entidad || nombreDe(desc) });
    usadas++;
  }
  return { reglas: recortar(resumir(acum)), usadas };
}

/** Deja las reglas más usadas, hasta MAX_REGLAS. */
function recortar(reglas) {
  const lista = Object.entries(reglas).sort((a, b) => b[1].n - a[1].n).slice(0, MAX_REGLAS);
  return Object.fromEntries(lista);
}

/** Junta dos juegos de reglas: lo nuevo pisa a lo viejo para la misma clave. */
export function juntarReglas(viejas = {}, nuevas = {}) {
  return recortar({ ...viejas, ...nuevas });
}

/** Las reglas que deja lo confirmado (cada renglón cuenta como un caso). */
export function reglasDeConfirmados(filas = []) {
  const acum = {};
  for (const f of filas) {
    if (!f?.tipo || !f?.contra) continue;
    const signo = f.importe > 0 ? 1 : -1;
    const k = claveTexto(f.descripcion);
    if (k) sumar(acum, claveRegla(signo, k), { tipo: f.tipo, contra: f.contra });
    const cuit = cuitDe(f.descripcion);
    if (cuit) sumar(acum, claveRegla(signo, `#${cuit}`), { tipo: f.tipo, contra: f.contra, entidad: f.entidad || nombreDe(f.descripcion) });
    // 30/11: la planilla de una caja: la otra caja del pase o, si no, la categoría
    const otra = claveOtraCaja(f.otra);
    const cat = claveCategoria(f.categoria);
    if (otra) sumar(acum, claveRegla(signo, otra), { tipo: f.tipo, contra: f.contra });
    else if (cat) sumar(acum, claveRegla(signo, cat), { tipo: f.tipo, contra: f.contra, entidad: f.entidad || "" });
  }
  return resumir(acum);
}

/**
 * La sugerencia para un renglón del extracto: primero por CUIT, después por
 * texto. null si no hay nada parecido.
 * @returns {{ tipo: string, contra: string, entidad: string, por: "cuit"|"texto" } | null}
 */
export function sugerir(mov, reglas = {}) {
  const signo = mov.importe > 0 ? 1 : -1;
  // 30/11: el pase entre cajas de una planilla va a la otra caja (la que se eligió la vez anterior)
  if (mov.otra) {
    const r = reglas[claveRegla(signo, claveOtraCaja(mov.otra))];
    return r ? { tipo: r.tipo, contra: r.contra, entidad: "", por: "pase" } : { tipo: TIPO_PASE, contra: null, entidad: "", por: "pase" };
  }
  const cuit = cuitDe(mov.descripcion);
  const nombre = nombreDe(mov.descripcion);
  const porCuit = cuit ? reglas[claveRegla(signo, `#${cuit}`)] : null;
  if (porCuit) return { tipo: porCuit.tipo, contra: porCuit.contra, entidad: porCuit.entidad || nombre, por: "cuit" };
  const porCategoria = mov.categoria ? reglas[claveRegla(signo, claveCategoria(mov.categoria))] : null;
  if (porCategoria) return { tipo: porCategoria.tipo, contra: porCategoria.contra, entidad: porCategoria.entidad || "", por: "categoria" };
  const k = claveTexto(mov.descripcion);
  const porTexto = k ? reglas[claveRegla(signo, k)] || parecida(reglas, signo, k) : null;
  if (porTexto) return { tipo: porTexto.tipo, contra: porTexto.contra, entidad: nombre, por: "texto" };
  return null;
}

/**
 * La regla de texto que empieza con más palabras iguales (al menos 1; con 1
 * sola palabra solo si todas las que empiezan así dicen lo mismo). Ej.:
 * "IVA DEB FIS" encuentra "IVA ALI INS".
 */
function parecida(reglas, signo, k) {
  const palabras = k.split(" ");
  const pref = signo > 0 ? "+" : "-";
  let mejor = { largo: 0, reglas: [] };
  for (const [clave, r] of Object.entries(reglas)) {
    if (clave[0] !== pref || clave[1] === "#" || clave[1] === "@" || clave[1] === ">") continue;
    const otras = clave.slice(1).split(" ");
    let n = 0;
    while (n < palabras.length && n < otras.length && palabras[n] === otras[n]) n++;
    if (n > mejor.largo) mejor = { largo: n, reglas: [r] };
    else if (n === mejor.largo && n > 0) mejor.reglas.push(r);
  }
  if (!mejor.largo) return null;
  const top = mejor.reglas.sort((a, b) => b.n - a.n)[0];
  if (mejor.largo === 1 && mejor.reglas.some((r) => r.tipo !== top.tipo || r.contra !== top.contra)) return null;
  return top;
}

/** Hash corto y estable (para que la marca entre en 60 letras). */
function hashCorto(s) {
  let h = 2166136261;
  for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(36);
}

/**
 * La marca de cada renglón (origen_id): cuenta, fecha, importe, comprobante y
 * el número de vez si se repite igual ese día. Subir el mismo extracto dos
 * veces da las mismas marcas.
 */
export function marcasExtracto(movimientos = [], cuenta) {
  const vistas = new Map();
  const c = hashCorto(cuenta);
  return movimientos.map((m) => {
    const base = `${c}:${m.fecha.replace(/-/g, "")}:${m.importe < 0 ? "s" : "e"}${Math.abs(Math.round(m.importe * 100))}:${hashCorto(`${m.comprobante || ""}|${claveTexto(m.descripcion)}`)}`;
    const n = (vistas.get(base) || 0) + 1;
    vistas.set(base, n);
    return `${base}:${n}`.slice(0, 60);
  });
}

/**
 * Cuánto movió una operación la cuenta: + si la cuenta está al debe, - al
 * haber. En pesos; 20/11: en dólares si la cuenta es en dólares (usd), porque
 * el extracto de esa cuenta viene en dólares.
 */
export function movimientoEnCuenta(op, cuenta, usd = false) {
  const t = Number(usd ? op.total : op.total_ars ?? op.total) || 0;
  if (op.cuenta_debe === cuenta) return centavos(t);
  if (op.cuenta_haber === cuenta) return centavos(-t);
  return 0;
}

/**
 * Un renglón del extracto que no encontró pareja y se parece a una operación
 * de la cuenta: mismo importe el mismo día (rojo) o hasta 3 días (amarillo).
 * @returns {{ nivel: "rojo"|"amarillo", motivo: "gypi", parecida: object } | null}
 */
export function sospechaDeRenglon(f, operaciones = [], cuenta, usd = false) {
  let mejor = null;
  for (const o of operaciones) {
    if (o.anulada_at || Math.abs(movimientoEnCuenta(o, cuenta, usd) - f.importe) >= 0.01) continue;
    const d = dias(o.fecha, f.fecha);
    if (d > DIAS_SOSPECHA) continue;
    if (!mejor || d < mejor.d) mejor = { o, d };
  }
  return mejor ? { nivel: mejor.d === 0 ? "rojo" : "amarillo", motivo: "gypi", parecida: mejor.o } : null;
}

/**
 * Empareja el extracto con las operaciones de Gypi de esa cuenta.
 * @param {object[]} movimientos del extracto
 * @param {object[]} operaciones de Gypi (vivas)
 * @param {string} cuenta código de la cuenta del banco
 * @returns {{ filas: object[], sin_banco: object[] }} cada fila = movimiento + { marca, op?: operación de Gypi, junto?: [la otra operación de Gypi que suma con op: el interés del plazo fijo], repartida?: [las partes 2, 3… de un ingreso repartido entre clientes (07/12)], ajuste_interes?: { id, de, a } si el banco pagó otro interés, ya: true si vino de un extracto anterior, reemplaza?: la de un extracto anterior que este renglón corrige, sospecha?: sospechaDeRenglon }. En sin_banco, del_banco: true si vino de un extracto anterior y el banco ya no la muestra (sobra).
 */
export function emparejarExtracto(movimientos = [], operaciones = [], cuenta, { usd = false, todas = null } = {}) {
  const marcas = marcasExtracto(movimientos, cuenta);
  const deCuenta = operaciones.filter((o) => !o.anulada_at && (o.cuenta_debe === cuenta || o.cuenta_haber === cuenta));
  const usadas = new Set();
  const porMarca = new Map(deCuenta.filter((o) => o.origen === ORIGEN_BANCO && o.origen_id && !esParte(o.origen_id)).map((o) => [o.origen_id, o]));
  // 07/12: un ingreso repartido entre varios clientes son varias operaciones
  // (finanzasReparto.js): las partes 2, 3… van con la primera, que lleva la
  // marca del renglón, y juntas valen lo que dice el banco
  const partes = new Map();
  for (const o of deCuenta) {
    if (o.origen !== ORIGEN_BANCO || !esParte(o.origen_id) || !porMarca.has(marcaBase(o.origen_id))) continue;
    const k = marcaBase(o.origen_id);
    partes.set(k, [...(partes.get(k) || []), o]);
  }
  const partesDe = (o) => (o.origen === ORIGEN_BANCO && o.origen_id ? partes.get(o.origen_id) || [] : []);
  const esParteDeOtra = (o) => o.origen === ORIGEN_BANCO && esParte(o.origen_id) && porMarca.has(marcaBase(o.origen_id));
  const enGrupo = (o) => centavos(partesDe(o).reduce((t, p) => t + movimientoEnCuenta(p, cuenta, usd), movimientoEnCuenta(o, cuenta, usd)));
  const candidatas = deCuenta.filter((o) => !esParteDeOtra(o));
  const usar = (f, o) => {
    f.op = o;
    usadas.add(o.id);
    const ps = partesDe(o);
    if (ps.length) { f.repartida = ps; ps.forEach((p) => usadas.add(p.id)); }
  };
  const filas = movimientos.map((m, i) => ({ ...m, marca: marcas[i], op: null, junto: null, repartida: null, ajuste_interes: null, ya: false, reemplaza: null, sospecha: null, plazo_ya: null }));
  // Primero lo que ya se cargó desde un extracto
  for (const f of filas) {
    const o = porMarca.get(f.marca);
    if (o) { usar(f, o); f.ya = true; }
  }
  // 22/12 (T1): el renglón que nombra un plazo fijo ("Operacion: 17633910")
  // va con ese paso de ese plazo, venga de donde venga (libro, planilla,
  // orden de pago, otro extracto) y aunque la fecha no sea la misma. Si el
  // importe no da, no se carga: queda marcado para revisar (motivo "plazo").
  const deCuentaTodas = todas
    ? todas.filter((o) => !o.anulada_at && (o.cuenta_debe === cuenta || o.cuenta_haber === cuenta) && !esParteDeOtra(o))
    : candidatas;
  for (const f of filas) {
    if (f.op) continue;
    const pf = plazoDelBanco(f.descripcion, f.importe);
    if (!pf) continue;
    const signo = Math.sign(f.importe);
    const o = deCuentaTodas.find((x) => !usadas.has(x.id) && esPasoDelPlazo(x, pf, cuenta, signo, usd));
    if (!o) continue;
    const dif = centavos(f.importe - enGrupo(o));
    if (Math.abs(dif) < 0.01) { usar(f, o); continue; }
    // El banco devolvió capital e interés juntos y Gypi los tiene por separado
    if (pf.paso === "r" && dif > 0) {
      const i = deCuentaTodas.find((x) => !usadas.has(x.id) && x.id !== o.id && esPasoDelPlazo(x, { ...pf, paso: "i" }, cuenta, 1, usd));
      const interes = i ? movimientoEnCuenta(i, cuenta, usd) : 0;
      if (i && interes > 0 && dif <= interes * 2 + 1) {
        usar(f, o);
        f.junto = [i];
        usadas.add(i.id);
        f.ajuste_interes = Math.abs(dif - interes) >= 0.01 ? { id: i.id, de: interes, a: dif } : null;
        continue;
      }
    }
    // El mismo renglón de un extracto anterior que el banco corrigió: lo reemplaza
    if (o.origen === ORIGEN_BANCO && o.fecha === f.fecha && !partesDe(o).length) { f.reemplaza = o; usadas.add(o.id); continue; }
    f.plazo_ya = o;
  }
  // Después por importe y fecha, las parejas más cercanas primero, sin repetir
  // operación. 13/11: también contra lo cargado de otro extracto (el mismo mes
  // en PDF y en CSV, o el banco cambió el texto, da otra marca), pero esas
  // solo hasta 3 días: son del banco y deberían tener la misma fecha
  const parejas = [];
  for (const [fi, f] of filas.entries()) {
    if (f.op || f.reemplaza || f.plazo_ya) continue;
    for (const o of candidatas) {
      if (usadas.has(o.id)) continue;
      if (Math.abs(enGrupo(o) - f.importe) >= 0.01) continue;
      if (!fechaQueSirve(o, f)) continue;
      parejas.push({ fi, o, d: dias(o.fecha, f.fecha) });
    }
  }
  parejas.sort((a, b) => a.d - b.d || a.fi - b.fi || a.o.id - b.o.id);
  for (const { fi, o } of parejas) {
    const f = filas[fi];
    if (f.op || usadas.has(o.id)) continue;
    usar(f, o);
  }
  // 30/11: el plazo fijo que el banco devolvió en un renglón (capital e interés)
  for (const [fi, p] of plazosEnUnRenglon(filas.map((f) => (f.reemplaza || f.plazo_ya ? { ...f, op: f.reemplaza || f.plazo_ya } : f)), candidatas, cuenta, usadas, usd)) {
    filas[fi].op = p.r;
    filas[fi].junto = [p.i];
    filas[fi].ajuste_interes = p.ajuste;
    usadas.add(p.r.id);
    usadas.add(p.i.id);
  }
  // 20/11: manda el banco. Lo cargado de un extracto anterior el mismo día y
  // con el mismo texto pero otro importe es el mismo renglón que el banco fue
  // cambiando (el impuesto a los débitos y créditos y el IVA se van sumando
  // en el día): el renglón nuevo lo reemplaza, uno por uno y en orden (si el
  // banco muestra dos, quedan dos).
  for (const f of filas) {
    if (f.op || f.reemplaza || f.plazo_ya) continue;
    const clave = claveTexto(f.descripcion);
    const viejo = candidatas.find((o) => !usadas.has(o.id) && o.origen === ORIGEN_BANCO && !partesDe(o).length && o.fecha === f.fecha
      && Math.sign(movimientoEnCuenta(o, cuenta, usd)) === Math.sign(f.importe) && claveTexto(o.descripcion) === clave);
    if (viejo) { f.reemplaza = viejo; usadas.add(viejo.id); }
  }
  // Lo que queda sin pareja y se parece a algo de Gypi que no tiene su renglón
  // (mismo importe, hasta 3 días) es sospechoso: no se tilda solo y se carga
  // solo con "es otro distinto". 20/11: renglones iguales del mismo extracto
  // (comisiones de $600 el mismo día) no: el banco los cobró todos.
  const fechasExt = movimientos.map((m) => m.fecha).sort();
  const sobraDelBanco = (o) => o.origen === ORIGEN_BANCO && o.fecha >= fechasExt[0] && o.fecha <= fechasExt[fechasExt.length - 1];
  const libres = deCuenta.filter((o) => !usadas.has(o.id) && !sobraDelBanco(o));
  for (const f of filas) {
    if (f.op || f.reemplaza) continue;
    // 22/12 (T1): ese paso de ese plazo fijo ya está en Gypi con otro importe
    f.sospecha = f.plazo_ya ? { nivel: "rojo", motivo: "plazo", parecida: f.plazo_ya } : sospechaDeRenglon(f, libres, cuenta, usd);
  }
  // Lo de Gypi del mismo período que no apareció en el banco
  const fechas = movimientos.map((m) => m.fecha).sort();
  const desde = fechas[0];
  const hasta = fechas[fechas.length - 1];
  const sinBanco = desde
    ? deCuenta.filter((o) => !usadas.has(o.id) && o.fecha >= desde && o.fecha <= hasta && o.origen !== "saldo_inicial")
      .map((o) => (o.origen === ORIGEN_BANCO ? { ...o, del_banco: true } : o))
    : [];
  return { filas, sin_banco: sinBanco };
}

/**
 * La operación de un renglón confirmado.
 * @param {{ fecha, descripcion, comprobante, importe, marca, tipo, contra, entidad?, proveedor_id?, cliente_id? }} f
 * @param {{ tipo_cambio?: number }} [dolares] 20/11: en una cuenta en dólares, el importe es en dólares y total_ars sale del tipo de cambio
 */
export function operacionDeMovimiento(f, cuenta, dolares = null) {
  const total = centavos(Math.abs(f.importe));
  const entra = f.importe > 0;
  const tc = dolares && Number(dolares.tipo_cambio) > 0 ? Number(dolares.tipo_cambio) : null;
  const pf = plazoDelBanco(f.descripcion, f.importe);
  return {
    fecha: f.fecha, tipo: txt(f.tipo, 80),
    proveedor_id: f.proveedor_id ? Number(f.proveedor_id) : null,
    cliente_id: f.cliente_id ? Number(f.cliente_id) : null,
    entidad: txt(f.entidad, 120) || null,
    neto: total, iva: 0, otros_impuestos: 0, total, moneda: tc ? "USD" : "ARS", tipo_cambio: tc, total_ars: tc ? centavos(total * tc) : total,
    cuenta_debe: entra ? cuenta : f.contra,
    cuenta_haber: entra ? f.contra : cuenta,
    descripcion: txt(f.descripcion, 500) || null,
    referencia: f.comprobante ? txt(f.comprobante, 120) : null,
    origen: ORIGEN_BANCO, origen_id: f.marca, estado: "confirmada",
    // 22/12 (T1): el paso del plazo fijo que nombra el renglón (migración 254)
    ...(pf ? { hecho: claveHecho(pf.certificado, pf.paso) } : {}),
  };
}

/** Saldo del extracto: el anterior más los movimientos, contra el final que dice el banco. */
export function controlSaldo({ movimientos = [], saldo_anterior = null, saldo_final = null }) {
  if (saldo_anterior == null || saldo_final == null) return null;
  const calculado = centavos(saldo_anterior + movimientos.reduce((s, m) => s + m.importe, 0));
  return { calculado, final: centavos(saldo_final), ok: Math.abs(calculado - saldo_final) < 0.01 };
}

/** Busca un proveedor o un cliente por el nombre de la regla o del texto del banco. */
export function entidadDe(nombre, { proveedores = [], clientes = [] } = {}) {
  const k = claveNombre(nombre);
  if (!k) return {};
  const p = proveedores.find((x) => claveNombre(x.nombre) === k);
  if (p) return { proveedor_id: Number(p.id), entidad: p.nombre };
  const c = clientes.find((x) => x.activo !== false && [x.nombre, ...(x.alias || [])].some((n) => claveNombre(n) === k));
  if (c) return { cliente_id: Number(c.id), entidad: c.nombre };
  return { entidad: txt(nombre, 120) };
}

/* ─── Cotejar el saldo y encontrar repetidos (12/11) ─────────────────── */

/** Cómo se llama cada origen en pantalla. */
export const NOMBRE_ORIGEN = {
  saldo_inicial: "Saldo inicial (apertura)", libro: "Copiadas del libro (histórico)", banco: "Cargadas del extracto",
  manual: "Cargadas a mano en Gypi", plazo_fijo: "Plazos fijos", fci: "FCI", titulos: "Títulos", mi_caja: "Mi caja",
  cheque: "Cheques", pago: "Pagos", orden_pago: "Órdenes de pago", cobro: "Cobros", pago_sueldo: "Sueldos", gasto: "Gastos",
};

/**
 * El saldo de la cuenta en Gypi hasta una fecha, y de dónde sale: cuánto
 * suma cada origen (apertura, histórico del libro, extracto, a mano…).
 * @returns {{ saldo: number, origenes: { origen: string, nombre: string, n: number, saldo: number }[] }}
 */
export function saldoPorOrigen(ops = [], cuenta, hasta, usd = false) {
  const por = new Map();
  let saldo = 0;
  for (const o of ops) {
    if (o.anulada_at || (hasta && o.fecha > hasta)) continue;
    const m = movimientoEnCuenta(o, cuenta, usd);
    if (!m) continue;
    saldo += m;
    const k = o.origen || "manual";
    const x = por.get(k) || { origen: k, nombre: NOMBRE_ORIGEN[k] || k, n: 0, saldo: 0 };
    x.n++;
    x.saldo += m;
    por.set(k, x);
  }
  return {
    saldo: centavos(saldo),
    origenes: [...por.values()].map((x) => ({ ...x, saldo: centavos(x.saldo) })).sort((a, b) => Math.abs(b.saldo) - Math.abs(a.saldo)),
  };
}

/**
 * De qué origen conviene quedarse cuando hay dos iguales: la copiada del
 * libro (si se anula la de Gypi, el libro borra su renglón GY-F y quedan bien
 * los dos lados), después la del extracto, después la más vieja.
 */
const PREFERIDO = { libro: 0, banco: 1, saldo_inicial: 9 };

/** Las partes de un ingreso repartido comparten la marca del renglón del banco. */
const claveReparto = (o) => (o.origen === ORIGEN_BANCO && o.origen_id ? `m${marcaBase(o.origen_id)}` : `#${o.id}`);

/**
 * Operaciones de la cuenta que parecen la misma cargada dos veces: el mismo
 * importe (al centavo, mismo sentido) y hasta `diasMax` días entre una y la
 * siguiente. En cada grupo se propone con cuál quedarse (PREFERIDO) y anular
 * las otras; el Dueño elige.
 * @returns {{ importe: number, ops: object[], queda: number }[]}
 */
export function repetidosEnCuenta(ops = [], cuenta, { diasMax = 3, max = 150, usd = false } = {}) {
  const porImporte = new Map();
  for (const o of ops) {
    if (o.anulada_at || o.origen === "saldo_inicial") continue;
    const m = movimientoEnCuenta(o, cuenta, usd);
    if (!m) continue;
    const k = Math.round(m * 100);
    if (!porImporte.has(k)) porImporte.set(k, []);
    porImporte.get(k).push(o);
  }
  const grupos = [];
  for (const [k, lista] of porImporte) {
    if (lista.length < 2) continue;
    lista.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id);
    let actual = [lista[0]];
    const cerrar = () => {
      if (actual.length < 2) return;
      // 07/12: las partes de un mismo ingreso repartido (50% y 50%) no son repetidos
      if (new Set(actual.map(claveReparto)).size < 2) return;
      const queda = [...actual].sort((a, b) => (PREFERIDO[a.origen] ?? 5) - (PREFERIDO[b.origen] ?? 5) || a.id - b.id)[0];
      grupos.push({ importe: k / 100, ops: actual, queda: queda.id });
    };
    for (const o of lista.slice(1)) {
      if (dias(actual[actual.length - 1].fecha, o.fecha) <= diasMax) actual.push(o);
      else { cerrar(); actual = [o]; }
    }
    cerrar();
  }
  // Los más grandes primero: son los que más desarman el saldo
  return grupos.sort((a, b) => Math.abs(b.importe) * (b.ops.length - 1) - Math.abs(a.importe) * (a.ops.length - 1)).slice(0, max);
}

/**
 * Para cada renglón del banco que no está en Gypi, la operación de Gypi sin
 * pareja que más se le parece: mismo sentido, hasta 7 días y hasta un 20% de
 * diferencia en el importe. Suele ser la misma cargada con otra fecha o mal
 * el importe: "Dejar como dice el banco" la corrige. Cada una se usa una vez.
 */
export function parecidosEnGypi(filas = [], sinBanco = [], cuenta, usd = false) {
  const usadas = new Set();
  const salida = new Map();
  for (const [i, f] of filas.entries()) {
    if (f.op || f.reemplaza) continue;
    let mejor = null;
    for (const o of sinBanco) {
      if (usadas.has(o.id) || o.del_banco) continue;
      const m = movimientoEnCuenta(o, cuenta, usd);
      if (!m || Math.sign(m) !== Math.sign(f.importe)) continue;
      const dif = Math.abs(Math.abs(m) - Math.abs(f.importe));
      if (dif > Math.abs(f.importe) * 0.2) continue;
      const d = dias(o.fecha, f.fecha);
      if (d > DIAS_EMPAREJAR) continue;
      const puntos = dif / Math.abs(f.importe) + d / 100;
      if (!mejor || puntos < mejor.puntos) mejor = { o, puntos };
    }
    if (mejor) { usadas.add(mejor.o.id); salida.set(i, mejor.o); }
  }
  return salida;
}
