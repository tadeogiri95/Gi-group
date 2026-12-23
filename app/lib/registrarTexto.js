// app/lib/registrarTexto.js — A4 de la auditoría del 17/12: ➕ Registrar.
// Un solo botón para todo lo que se carga en Finanzas, con seis preguntas
// grandes (las de PREGUNTAS) y un buscador que entiende frases como
// "pagué la luz de EDENOR 85.000". Sin migración.
//
// entenderTexto() no graba nada: propone qué formulario abrir y con qué
// datos puestos (proveedor, cuenta del gasto, importe, caja). El usuario
// revisa y guarda en el formulario de siempre.
//
// Lo que entiende (sin tildes ni mayúsculas):
//   - Dólares: "compré/vendí dólares" → 💱
//   - Cheque: "cheque", "echeq" → 🏦 recibido si dice cobré/recibí/me dieron;
//     si no, propio.
//   - Tarjeta: "tarjeta", "visa", "master" → 💳 consumos.
//   - Entre cajas: "pasé", "transferí entre", "deposité", "extraje" → ⇄.
//   - Cobro: "cobré", "me pagó", "recibí" → 💵 (el cliente, si se nombra);
//     "seña", "cuota" → 🏠 Desarrollismo.
//   - Asiento: "asiento", "ajuste", "amortización", "provisión" → 📒.
//   - Factura: "factura", "llegó" (sin "pagué") → 🧾 sin pagar.
//   - Pago: "pagué", "pago", "aboné" → con un concepto (luz, honorarios…)
//     es 🧾 un gasto ya pagado (queda devengado contra el proveedor y pagado);
//     solo con el proveedor es 💸 Pagos; sueldos o impuestos sin proveedor es
//     "otra operación".
// El importe: "85.000", "85000,50", "85 mil", "2,5 millones", "$ 1.200".

/** Las seis preguntas y lo que abre cada respuesta (doc = el formulario de FinanzasCargar). */
export const PREGUNTAS = [
  {
    id: "pague", icono: "💸", nombre: "Pagué algo",
    opciones: [
      { clave: "pago", doc: "pago", icono: "💸", nombre: "Pagos", detalle: "A uno o varios proveedores, con su comprobante. Se pagan ya o van en una orden de pago para que el CFO firme." },
      { clave: "gasto_pagado", doc: "gasto", icono: "🧾", nombre: "Un gasto que ya pagué", detalle: "Luz, honorarios, un servicio… Queda la factura contra el proveedor y el pago, en un solo paso.", inicial: { pagado: true, con_factura: false } },
      { clave: "sueldos_pago", doc: "sueldos_pago", icono: "👷", nombre: "Sueldos de una liquidación", detalle: "Lo que falta pagar de una liquidación confirmada, empleado por empleado." },
      { clave: "otra_pago", doc: "otra", icono: "🧾", nombre: "Impuestos, cargas sociales u otro pago", detalle: "F.931, sindicato, AFIP, Ingresos Brutos y lo que no es de un proveedor." },
    ],
  },
  {
    id: "cobre", icono: "💵", nombre: "Cobré algo",
    opciones: [
      { clave: "cobro", doc: "cobro", icono: "💵", nombre: "Cobro de un cliente", detalle: "Efectivo, transferencia, dólares o cheque. Suma en su cuenta corriente." },
      { clave: "desarrollismo", doc: "desarrollismo", icono: "🏠", nombre: "Cobro del Desarrollismo", detalle: "Seña o cuota por la venta de una unidad. Va a Anticipo de Clientes, imputada a su obra." },
    ],
  },
  {
    id: "factura", icono: "🧾", nombre: "Llegó una factura",
    opciones: [
      { clave: "gasto", doc: "gasto", icono: "🧾", nombre: "Factura o gasto", detalle: "Una compra o un gasto, con factura o sin factura. Si ya se pagó, también el pago." },
      { clave: "tarjeta", doc: "tarjeta", icono: "💳", nombre: "Consumos de tarjeta", detalle: "Subí la planilla de consumos de una tarjeta de crédito. Cada consumo va a su cuenta contra «Tarjeta … a pagar»." },
    ],
  },
  {
    id: "movi", icono: "⇄", nombre: "Moví plata",
    opciones: [
      { clave: "cajas", doc: "cajas", icono: "⇄", nombre: "Entre cajas y bancos", detalle: "Pasar plata de una caja o banco a otro." },
      { clave: "dolares", doc: "dolares", icono: "💱", nombre: "Comprar o vender dólares", detalle: "Pesos por dólares o al revés. En una venta, Gypi calcula la ganancia o la pérdida por diferencia de cotización." },
      { clave: "plazo_fijo", doc: "plazo_fijo", icono: "🏦", nombre: "Plazos fijos del banco", detalle: "Importá la planilla del banco: se cargan los nuevos sin repetir y el interés va aparte." },
      { clave: "titulo", doc: "titulo", icono: "📈", nombre: "Títulos o bonos", detalle: "Un título público o privado nuevo, comprado o que ya teníamos, con sus láminas." },
      { clave: "fci", doc: "fci", icono: "📊", nombre: "Rendimiento de un FCI", detalle: "Actualizá el fondo con su saldo real: la diferencia es la ganancia o la pérdida." },
    ],
  },
  {
    id: "cheque", icono: "🏦", nombre: "Cheque",
    opciones: [
      { clave: "cheque_propio", doc: "cheque_propio", icono: "🏦", nombre: "Cheque propio a un proveedor", detalle: "Un cheque o e-cheq que firmamos. Baja la deuda con el proveedor y queda para debitar del banco." },
      { clave: "cheque_tercero", doc: "cheque_tercero", icono: "🏦", nombre: "Cheque recibido", detalle: "Un cheque que nos dieron. Queda en cartera para depositar o entregar." },
    ],
  },
  {
    id: "ajuste", icono: "📒", nombre: "Ajuste contable",
    opciones: [
      { clave: "asiento", doc: "asiento", icono: "📒", nombre: "Asiento de registro o de ajuste", detalle: "Amortizaciones, provisiones, reclasificaciones: elegís las cuentas del debe y del haber." },
      { clave: "sueldos", doc: "sueldos", icono: "👷", nombre: "Liquidación de sueldos", detalle: "La liquidación del período: va al libro como sueldos y después se marca lo pagado." },
      { clave: "otra", doc: "otra", icono: "✏️", nombre: "Otra operación", detalle: "El formulario general, con el tipo de operación y sus cuentas." },
    ],
  },
];

/** Todas las respuestas, por clave. */
export const OPCIONES = Object.fromEntries(PREGUNTAS.flatMap((p) => p.opciones.map((o) => [o.clave, { ...o, pregunta: p.id }])));

/* ─── Lo que más se carga (en este celular o esta PC) ───────────────── */

export const CLAVE_USO = "gypi_registrar_uso";
/** Suma una vez la respuesta elegida. */
export function sumarUso(uso, clave) {
  const u = uso && typeof uso === "object" && !Array.isArray(uso) ? uso : {};
  if (!OPCIONES[clave]) return u;
  return { ...u, [clave]: (Number(u[clave]) || 0) + 1 };
}
/** Las tres más usadas (al menos dos veces cada una). */
export function masUsadas(uso, max = 3) {
  const u = uso && typeof uso === "object" ? uso : {};
  return Object.entries(u)
    .filter(([c, n]) => OPCIONES[c] && Number(n) >= 2)
    .sort((a, b) => Number(b[1]) - Number(a[1]) || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([c]) => OPCIONES[c]);
}

/* ─── El buscador ───────────────────────────────────────────────────── */

export const normal = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const tiene = (t, re) => re.test(t);
const VACIAS = new Set(["sa", "s.a", "s.a.", "srl", "s.r.l", "sas", "de", "del", "la", "el", "los", "las", "y", "e", "cia", "hnos", "sociedad", "anonima", "coop", "cooperativa", "ltda"]);

/** El importe escrito ("85.000", "85 mil", "2,5 millones"), o null. */
export function importeDe(texto) {
  const t = normal(texto).replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, " "); // sin fechas
  const re = /\$?\s*(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?|\d+\.\d{1,2})(?:\s*(mil|k|millones|millon|palos?|m)\b)?/g;
  let mejor = null;
  for (const m of t.matchAll(re)) {
    let s = m[1];
    if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
    let n = Number(s);
    if (!Number.isFinite(n)) continue;
    const x = m[2];
    if (x === "mil" || x === "k") n *= 1000;
    else if (x) n *= 1000000;
    n = Math.round(n * 100) / 100;
    if (n > 0 && (mejor === null || n > mejor)) mejor = n;
  }
  return mejor;
}

/** Las palabras que identifican un nombre ("EDENOR S.A." → ["edenor"]). */
const palabrasDe = (nombre) => normal(nombre).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !VACIAS.has(w));
const estaPalabra = (t, w) => t.split(/[^a-z0-9]+/).includes(w);

/** El de la lista que más se nombra en el texto (todas sus palabras, o la primera si es larga). */
export function nombrado(t, lista, nombreDe = (x) => x.nombre) {
  let mejor = null;
  let puntos = 0;
  for (const x of lista) {
    const ws = palabrasDe(nombreDe(x));
    if (!ws.length) continue;
    const hay = ws.filter((w) => estaPalabra(t, w));
    const p = hay.length === ws.length ? 100 + hay.join("").length : hay.length && hay[0] === ws[0] && ws[0].length >= 5 ? hay.join("").length : 0;
    if (p > puntos) { puntos = p; mejor = x; }
  }
  return mejor;
}

/** Palabras de todos los días → palabras del nombre de la cuenta de gasto. */
const SINONIMOS = [
  [/\b(luz|electricidad|energia|edenor|edesur|epec)\b/, /electric|energia/],
  [/\bgas\b/, /^gas$|\bgas\b/],
  [/\bagua\b/, /agua/],
  [/\binternet|wifi\b/, /internet/],
  [/\b(telefono|celular|telefonia)\b/, /telefon/],
  [/\b(alquiler|alquileres)\b/, /alquiler/],
  [/\b(honorarios?|contador|contadora|abogad[oa]|escribano)\b/, /honorario/],
  [/\bseguros?\b/, /seguro/],
  [/\b(flete|fletes|acarreo)\b/, /flete/],
  [/\b(nafta|gasoil|combustible)\b/, /combustible/],
];

/** La cuenta de gasto que se nombra ("la luz" → Electricidad), o null. */
function cuentaNombrada(t, cuentas) {
  const deGasto = cuentas.filter((c) => c.activa !== false && /^0[4-9]/.test(String(c.codigo)) && String(c.naturaleza || "").toUpperCase() !== "H"
    && !/^(venta|ingreso|intereses ganados|resultado)/.test(normal(c.nombre)));
  for (const [dice, nombre] of SINONIMOS) {
    if (!dice.test(t)) continue;
    const c = deGasto.find((x) => nombre.test(normal(x.nombre)));
    if (c) return c;
  }
  // Si no, una cuenta de gasto cuyo nombre entero está en el texto ("mantenimiento edilicio")
  return nombrado(t, deGasto.filter((c) => palabrasDe(c.nombre).every((w) => w.length >= 4)));
}

const fmt = (n) => `$ ${Number(n).toLocaleString("es-AR", { maximumFractionDigits: 2 })}`;

/**
 * Lo que se entiende de la frase.
 * @param {string} texto
 * @param {{ proveedores?: object[], clientes?: object[], cuentas?: object[], tipos?: object[], tesoreria?: object[] }} listas
 * @returns {null | { clave: string, doc: string, opcion: object, inicial: object, contexto: object, cliente: object|null, resumen: string[] }}
 */
export function entenderTexto(texto, listas = {}) {
  const t = normal(texto);
  if (t.length < 3) return null;
  const { proveedores = [], clientes = [], cuentas = [], tipos = [], tesoreria = [] } = listas;
  const importe = importeDe(texto);
  const activos = (xs) => xs.filter((x) => x.activo !== false && !x.unido_a);
  const cajas = tesoreria.filter((c) => c.activa !== false);
  const cajasNombradas = cajas.filter((c) => palabrasDe(c.nombre).some((w) => w.length >= 4 && estaPalabra(t, w)))
    .sort((a, b) => t.indexOf(palabrasDe(a.nombre).find((w) => estaPalabra(t, w))) - t.indexOf(palabrasDe(b.nombre).find((w) => estaPalabra(t, w))));
  const efectivo = /\b(efectivo|caja chica)\b/.test(t) ? cajas.find((c) => c.tipo === "caja") : null;
  const caja = cajasNombradas[0] || efectivo || null;

  const pago = /\b(pague|pagamos|pago|pagar|abone|aboname|abonamos|transferi a)\b/.test(t);
  const cobro = /\b(cobre|cobramos|cobro|me pago|nos pago|me pagaron|nos pagaron|recibi|recibimos|me dieron|nos dieron|me dio|nos dio)\b/.test(t);
  let clave;
  if (/\b(dolar|dolares|usd|u\$s|verdes)\b/.test(t) && /\b(compre|vendi|compramos|vendimos|comprar|vender)\b/.test(t)) clave = "dolares";
  else if (/\bliquid(e|ar|acion)\b/.test(t) && /\bsueldos?\b/.test(t)) clave = "sueldos";
  else if (/\bplazos? fijos?\b/.test(t)) clave = "plazo_fijo";
  else if (/\b(fci|fondo comun|fondos comunes)\b/.test(t)) clave = "fci";
  else if (/\b(bono|bonos|titulo|titulos|cedear|cedears|acciones|obligaciones negociables)\b/.test(t) && /\b(compre|compramos|tengo|tenemos|agregar|alta)\b/.test(t)) clave = "titulo";
  else if (/\b(cheque|cheques|echeq|e-cheq)\b/.test(t)) clave = cobro ? "cheque_tercero" : "cheque_propio";
  else if (/\b(tarjeta|visa|master|mastercard|amex)\b/.test(t) && !pago) clave = "tarjeta";
  else if (/\b(pase|pasamos|deposite|depositamos|extraje|extrajimos|retire del banco)\b/.test(t) || (/\b(transferi|movi)\b/.test(t) && cajasNombradas.length >= 2)) clave = "cajas";
  else if (cobro && /\b(sena|cuota|desarrollismo|unidad|departamento|lote)\b/.test(t)) clave = "desarrollismo";
  else if (cobro) clave = "cobro";
  else if (/\b(asiento|ajuste|amortizacion|amortizaciones|provision|prevision|reclasific\w*)\b/.test(t)) clave = "asiento";
  else if (/\b(factura|facturas|llego|llegaron|me facturo|nos facturo)\b/.test(t) && !pago) clave = "gasto";
  else if (pago) clave = "pago";
  else return null;

  const prov = ["pago", "gasto", "cheque_propio"].includes(clave) ? nombrado(t, activos(proveedores)) : null;
  const cli = ["cobro", "cheque_tercero", "desarrollismo"].includes(clave) ? nombrado(t, activos(clientes)) : null;
  const cuenta = ["pago", "gasto"].includes(clave) ? cuentaNombrada(t, cuentas) : null;
  // Pagué + un concepto → un gasto ya pagado; sueldos o impuestos sin proveedor → otra operación
  if (clave === "pago" && cuenta) clave = "gasto_pagado";
  else if (clave === "pago" && !prov && /\b(sueldo|sueldos|aguinaldo|haberes)\b/.test(t) && !/\bcargas sociales\b/.test(t)) clave = "sueldos_pago";
  else if (clave === "pago" && !prov && /\b(cargas sociales|f ?931|sindicato|afip|iibb|ingresos brutos|impuesto|impuestos|monotributo|ganancias)\b/.test(t)) clave = "otra_pago";

  const opcion = OPCIONES[clave];
  const inicial = { ...(opcion.inicial || {}) };
  const contexto = {};
  const resumen = [`${opcion.icono} ${opcion.nombre}`];
  if (prov) { inicial.proveedor_id = String(prov.id); contexto.proveedorId = prov.id; resumen.push(prov.nombre); }
  if (cli) { contexto.cliente = { id: cli.id, nombre: cli.nombre }; resumen.push(cli.nombre); }
  if (cuenta && (clave === "gasto" || clave === "gasto_pagado")) {
    inicial.cuenta_gasto = cuenta.codigo;
    const deGasto = tipos.filter((x) => x.activo !== false && x.cuenta_debe === cuenta.codigo);
    const tipo = deGasto.find((x) => x.codigo === prov?.fin_tipo) || deGasto[0];
    if (tipo) inicial.tipo = tipo.codigo;
    resumen.push(cuenta.nombre);
  }
  if (importe && (clave === "gasto" || clave === "gasto_pagado")) { inicial.neto = String(importe); resumen.push(fmt(importe)); }
  else if (importe) resumen.push(fmt(importe));
  if (clave === "gasto") inicial.con_factura = true;
  if (clave === "cajas") {
    if (cajasNombradas[0]) { contexto.caja = cajasNombradas[0].cuenta; resumen.push(`de ${cajasNombradas[0].nombre}`); }
    if (cajasNombradas[1]) { contexto.hacia = cajasNombradas[1].cuenta; resumen.push(`a ${cajasNombradas[1].nombre}`); }
  } else if (caja && (clave === "gasto_pagado" || clave === "pago" || clave === "cobro" || clave === "otra_pago")) {
    contexto.caja = caja.cuenta;
    if (clave === "gasto_pagado") inicial.cuenta_caja = caja.cuenta;
    resumen.push(clave === "cobro" ? `entró en ${caja.nombre}` : `desde ${caja.nombre}`);
  }
  return { clave, doc: opcion.doc, opcion, inicial, contexto, cliente: cli ? { id: cli.id, nombre: cli.nombre } : null, importe, resumen };
}
