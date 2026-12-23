// app/lib/miCajaTexto.js — "¿Qué pasó?" en 📱 Mi caja (auditoría 22/12, U4):
// las mismas frases que entiende ➕ Registrar (registrarTexto.js), con lo que
// se puede cargar desde una caja chica. Sin migración.
//
// entenderMiCaja() no graba nada: propone qué formulario abrir y con qué
// datos puestos. La persona revisa y guarda en el formulario de siempre.
//   "gasté 5.000 en nafta"            → Gasté · Combustible · $ 5.000
//   "cobré 80 mil de Bosques"         → Recibí plata · Cobro a un cliente · Bosques SA
//   "le pasé 20.000 a Mayco"          → Le pasé plata a… · Caja Mayco
//   "recibí 100.000 de la caja fuerte" → Recibí de otra caja · Caja Fuerte
import { importeDe, nombrado, normal } from "./registrarTexto";
import { ayerDe } from "./finanzasMiCaja";

/** Lo que se dice → el nombre del concepto. Gana el primero que la empresa tenga. */
const GASTOS = [
  [/\b(anticipo|adelanto)\b.*\b(nafta|gasoil|combustible)\b/, /^anticipo.*combustible/],
  [/\b(adelanto|adelante|anticipo)\b/, /^adelanto/],
  [/\b(sueldo|sueldos|quincena|jornal|jornales|aguinaldo)\b/, /sueldos$/],
  [/\b(nafta|gasoil|gnc|combustible|aceite|ypf|shell|axion)\b/, /^combustible/],
  [/\b(peaje|peajes|estacionamiento|cochera|taxi|uber|remis|colectivo)\b/, /peaje|movilidad/],
  [/\b(flete|fletes|acarreo|envio|envios|comisionista|encomienda)\b/, /flete/],
  [/\b(goma|gomas|gomeria|cubierta|cubiertas|lavadero|mecanico|service)\b/, /arreglo de vehiculos/],
  [/\bpatente\b/, /patente/],
  [/\b(film|carton|embalaje|esquineros)\b/, /embalaje/],
  [/\b(comida|almuerzo|cena|desayuno|sandwich|sandwiches|viandas?|viaticos?|asado|pizzas?)\b/, /viatico/],
  [/\b(pasaje|pasajes|hotel|alojamiento)\b/, /pasaje/],
  [/\b(lijas?|cola|tornillos?|mechas?|discos?|ferreteria|insumos?)\b/, /insumos/],
  [/\b(placas?|melamina|mdf|herrajes?|bisagras?|cantos?|correderas?|materiales?)\b/, /materiales/],
  [/\b(librer[ia]+|resmas?|hojas|fotocopias?|impresion(es)?|tinta|toner|planos)\b/, /libreria/],
  [/\b(limpieza|lavandina|cafe|yerba|papel higienico|detergente)\b/, /limpieza/],
  [/\b(luz|electricidad|epec|edenor|edesur)\b/, /^luz|electricidad/],
  [/\b(gas|garrafas?)\b/, /^gas$/],
  [/\b(agua|bidon|bidones)\b/, /^agua/],
  [/\b(celular|celulares|telefono)\b/, /celular|telefon/],
  [/\b(internet|wifi)\b/, /internet/],
  [/\balquiler(es)?\b/, /alquiler/],
  [/\b(volquetes?|residuos|basura)\b/, /residuos/],
  [/\b(publicidad|folletos?|instagram|cartel)\b/, /publicidad/],
  [/\b(honorarios?|contador|contadora|abogad[oa]|escriban[oa])\b/, /honorarios/],
  [/\b(sellados?|tasas?|municipalidad)\b/, /tasas/],
  [/\b(plomero|electricista|cerrajero|pintura|canilla)\b/, /arreglos del edificio/],
  [/\b(laqueado|changa|changas|terceros)\b/, /terceros/],
];
const INGRESOS = [
  [/\bdevolv\w+\b.*\b(adelanto|sueldo)\b/, /devolucion de un adelanto/],
  [/\b(devolv\w+|reintegr\w+)\b/, /devolucion de un proveedor/],
  [/\b(sena|anticipo)\b/, /sena|anticipo/],
  [/\binteres(es)?\b/, /interes/],
  [/\balquiler(es)?\b/, /alquiler/],
  [/\b(socio|aporte|aporto)\b/, /aporte/],
  [/\b(retazos?|chatarra|sobrantes?|recortes?)\b/, /retazos/],
  [/\bvendi\w*\b.*\b(maquina|camioneta|camion|auto|vehiculo)\b/, /venta de una maquina/],
  [/\b(cobre|cobramos|cliente|me pago|me pagaron|nos pago|nos pagaron)\b/, /cobro/],
];

const RE_ENTRO = /\b(cobre|cobramos|recibi|recibimos|me pago|me pagaron|nos pago|nos pagaron|me dieron|me dio|me paso|me pasaron|devolvio|devolvieron|devuelve|me devolvi\w+|entro|entraron|vendi|vendimos|aporto|saque|retire)\b/;
const RE_SALIO = /\b(gaste|gastamos|pague|pagamos|compre|compramos|cargue|cargamos|abone|puse)\b/;
const RE_PASE = /\b(pase|pasamos|le di|le entregue|le transferi|le deje)\b/;

function conceptoDicho(t, lista, frases) {
  for (const [dice, nombre] of frases) {
    if (!dice.test(t)) continue;
    const c = lista.find((x) => nombre.test(normal(x.nombre)));
    if (c) return c;
  }
  // Si no, el que se nombra entero ("arreglo de vehículos")
  return lista.find((x) => normal(x.nombre).length >= 3 && ` ${t} `.includes(` ${normal(x.nombre)} `)) || null;
}

const DE_CAJA = new Set(["caja", "cajas", "banco", "cuenta", "chica"]);
/** La otra caja que se nombra, por su nombre o por quien la tiene; con varias posibles no elige (nombrada: true). */
function cajaDicha(t, cajas) {
  const palabras = new Set(t.split(/[^a-z0-9]+/));
  const van = cajas.filter((c) => normal(`${c.nombre} ${c.persona || ""}`).split(/[^a-z0-9]+/).some((w) => w.length >= 4 && !DE_CAJA.has(w) && palabras.has(w)));
  if (van.length <= 1) return { otra: van[0] || null, nombrada: van.length === 1 };
  const porNombre = van.filter((c) => normal(c.nombre).split(/[^a-z0-9]+/).some((w) => w.length >= 4 && !DE_CAJA.has(w) && palabras.has(w)));
  return { otra: porNombre.length === 1 ? porNombre[0] : null, nombrada: true };
}

const pesos = (n, usd) => `${usd ? "USD" : "$"} ${Number(n).toLocaleString("es-AR", { maximumFractionDigits: 2 })}`;

/**
 * @param {string} texto
 * @param {{ gastos?: object[], ingresos?: object[], destinos?: object[], origenes?: object[], clientes?: object[], proveedores?: object[], hoy?: string, usd?: boolean }} d
 * @returns {null | { que: "gasto"|"ingreso"|"pasar"|"recibi", inicial: object, resumen: string[] }}
 */
export function entenderMiCaja(texto, { gastos = [], ingresos = [], destinos = [], origenes = [], clientes = [], proveedores = [], hoy = "", usd = false } = {}) {
  const t = normal(texto);
  if (t.length < 3) return null;
  const importe = importeDe(texto);
  const ayer = /\bayer\b/.test(t) && hoy ? ayerDe(hoy) : null;
  const comun = {
    ...(importe ? { importe: String(importe).replace(".", ",") } : {}),
    ...(ayer ? { fecha: ayer } : {}),
    descripcion: String(texto).trim().slice(0, 200),
  };
  const cierre = [...(importe ? [pesos(importe, usd)] : []), ...(ayer ? ["ayer"] : [])];
  const hablaDeCaja = /\bcajas?\b/.test(t);

  const salio = RE_SALIO.test(t);
  const entro = !salio && RE_ENTRO.test(t);

  // Entre cajas: nombra la otra caja (o a quien la tiene), o dice "caja"
  if (entro && origenes.length) {
    const { otra, nombrada } = cajaDicha(t, origenes);
    if (nombrada || (hablaDeCaja && !/\bcliente\b/.test(t))) {
      return { que: "recibi", inicial: { ...comun, ...(otra ? { otra: otra.cuenta } : {}) }, resumen: ["📥 Recibí de otra caja", ...(otra ? [otra.nombre] : []), ...cierre] };
    }
  }
  if (!salio && !entro && RE_PASE.test(t) && destinos.length) {
    const { otra, nombrada } = cajaDicha(t, destinos);
    const adelanto = /\b(adelanto|anticipo|sueldo|quincena)\b/.test(t);
    if (!adelanto && (nombrada || hablaDeCaja || /\bpas(e|amos)\b/.test(t))) {
      return { que: "pasar", inicial: { ...comun, ...(otra ? { otra: otra.cuenta } : {}) }, resumen: ["⇄ Le pasé plata a…", ...(otra ? [otra.nombre] : []), ...cierre] };
    }
  }

  if (entro) {
    const c = conceptoDicho(t, ingresos, INGRESOS);
    const cli = c?.pide_cliente ? nombrado(t, clientes) : null;
    const prov = c?.pide_proveedor ? nombrado(t, proveedores) : null;
    return {
      que: "ingreso",
      inicial: { ...comun, ...(c ? { concepto: c.codigo } : {}), ...(cli ? { cliente_id: String(cli.id) } : {}), ...(prov ? { proveedor_id: String(prov.id) } : {}) },
      resumen: ["➕ Recibí plata", ...(c ? [c.nombre] : []), ...(cli ? [cli.nombre] : []), ...(prov ? [prov.nombre] : []), ...cierre],
    };
  }
  const c = conceptoDicho(t, gastos, GASTOS);
  if (!salio && !c) return null;
  return { que: "gasto", inicial: { ...comun, ...(c ? { concepto: c.codigo } : {}) }, resumen: ["➖ Gasté", ...(c ? [c.nombre] : []), ...cierre] };
}

/** Lo que más se carga en esta caja (al menos dos veces), para abrirlo de un toque. */
export function frecuentesMiCaja(movimientos = [], { gastos = [], ingresos = [] } = {}, max = 3) {
  const usos = new Map();
  for (const m of movimientos) {
    const que = m.sale ? "gasto" : "ingreso";
    const c = (que === "gasto" ? gastos : ingresos).find((x) => x.nombre === m.concepto || x.codigo === m.concepto);
    if (!c) continue;
    const k = `${que}:${c.codigo}`;
    usos.set(k, { que, concepto: c.codigo, nombre: c.nombre, n: (usos.get(k)?.n || 0) + 1 });
  }
  return [...usos.values()].filter((x) => x.n >= 2).sort((a, b) => b.n - a.n).slice(0, max);
}
