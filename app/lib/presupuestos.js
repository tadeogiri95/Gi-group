// app/lib/presupuestos.js — 🧮 Presupuestero (pedido de Tadeo, 10/12;
// migración 233). Las reglas del cómputo, sin hablar con la base (las usan la
// pantalla y /api/presupuestos).
//
// Cómo se presupuesta (copiado de la hoja "Computo" de los Excel de GI):
//   - Cada presupuesto tiene un código correlativo: P-2026-226, P-2026-227…
//     Una versión nueva del mismo presupuesto suma "-1", "-2"… al final
//     (P-2026-225-1).
//   - Adentro van los ítems ("Cocina", "Vestidor suite"…), cada uno con su
//     descripción para el cliente y su cantidad.
//   - En cada ítem se computan los materiales del MRP agrupados por familia
//     (Placas, Cantos, Herrajes, Perfiles…): cantidad × precio unitario. El
//     precio viene solo (el último cargado del artículo) y se puede cambiar.
//
//   - Parte 2: cada ítem suma "Otros ítems" y "Servicios tercerizados" (cada
//     renglón con su rentabilidad), horas de mano de obra de producción y de
//     instalación × el valor hora de la empresa, rentabilidad y descuento (del
//     ítem o los generales del presupuesto) e IVA. El precio cambiado de un
//     artículo se puede confirmar: queda en su historial de precios (234).
//   - Parte 3: la lista con estados (Borrador, Enviado, Aprobado, Rechazado),
//     versiones nuevas de un presupuesto (-1, -2…, copia para cambiar sin
//     perder la anterior) y el cómputo en PDF y Excel
//     (app/lib/presupuestoExportar.js).
//   - Parte 4: el resumen para el cliente en PDF (app/lib/presupuestoResumen.js),
//     con ítems alternativos ("Mesada Op 1 / Op 2": ítems con la misma
//     "opción"), un total por cada opción, contacto y condiciones.

export const PREFIJO = "P";
export const MAX_ITEMS = 60;
export const MAX_RENGLONES = 400;
export const SIN_FAMILIA = "Sin familia";
export const AVISO_MIGRACION_234 = "Para confirmar precios desde el presupuesto falta correr la migración 234 en Supabase.";
export const AVISO_MIGRACION_235 = "El cliente se guardó solo con el nombre: falta correr la migración 235 en Supabase para enlazarlo con la agenda.";
export const AVISO_MIGRACION_233 = "Para usar el Presupuestero falta correr la migración 233 en Supabase.";

// variante = el color del cartelito (Badge)
export const ESTADOS = {
  borrador: { texto: "Borrador", variante: "default" },
  enviado: { texto: "Enviado", variante: "info" },
  aprobado: { texto: "Aprobado", variante: "success" },
  rechazado: { texto: "Rechazado", variante: "danger" },
};

/** La versión que sigue de un número: la más alta usada + 1 (la original es la 0). */
export function siguienteVersion(existentes = []) {
  const usadas = (existentes || []).map((p) => Number(p?.version) || 0);
  return usadas.length ? Math.max(...usadas) + 1 : 1;
}

/** Cuántos presupuestos hay en cada estado (para los filtros de la lista). */
export function cuentaPorEstado(lista = []) {
  const out = { todos: (lista || []).length };
  for (const k of Object.keys(ESTADOS)) out[k] = 0;
  for (const p of lista || []) out[ESTADOS[p?.estado] ? p.estado : "borrador"] += 1;
  return out;
}

/** La lista filtrada por estado ("todos" = sin filtro). */
export function filtrarPorEstado(lista = [], estado = "todos") {
  if (!estado || estado === "todos") return lista || [];
  return (lista || []).filter((p) => (ESTADOS[p?.estado] ? p.estado : "borrador") === estado);
}

/** "diseño", "Diseño", "diseno" → true. Las personas del área Diseño presupuestan. */
export function esDeDiseno(area) {
  const a = String(area || "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  // Con el catálogo de puestos (21/12) el área se llama "Diseño y Técnica" (o "Técnica", "DyT")
  return a.startsWith("disen") || a.startsWith("tecnic") || a === "dyt";
}

/** ¿Puede usar el Presupuestero? La oficina (Dueño, Supervisor, Administración) y el área Diseño. */
export function puedePresupuestar(usuario) {
  if (!usuario) return false;
  return usuario.rol === "gerencial" || usuario.rol === "administrativo" || esDeDiseno(usuario.area);
}

/** ¿Puede eliminar presupuestos (11/12)? Solo Dueño y Administración (también el Supervisor, que es administrativo); Diseño no. */
export function puedeEliminarPresupuesto(usuario) {
  return usuario?.rol === "gerencial" || usuario?.rol === "administrativo";
}

/** { anio: 2026, numero: 225, version: 1 } → "P-2026-225-1" (versión 0: sin el final). */
export function codigoPresupuesto({ anio, numero, version = 0 }) {
  const base = `${PREFIJO}-${anio}-${numero}`;
  return version > 0 ? `${base}-${version}` : base;
}

/** "P-2026-225-1" → { anio: 2026, numero: 225, version: 1 }; null si no es un código. */
export function leerCodigo(codigo) {
  const m = /^P-(\d{4})-(\d{1,6})(?:-(\d{1,3}))?$/i.exec(String(codigo || "").trim());
  if (!m) return null;
  return { anio: Number(m[1]), numero: Number(m[2]), version: m[3] ? Number(m[3]) : 0 };
}

/**
 * El número que sigue en el año: el más alto usado + 1. Sin ninguno en el año,
 * `inicial` (para seguir la numeración de los Excel).
 * @param {{ anio: number, numero: number }[]} existentes
 */
export function siguienteNumero(existentes = [], anio, inicial = 1) {
  const delAnio = (existentes || []).filter((p) => Number(p?.anio) === Number(anio)).map((p) => Number(p.numero) || 0);
  if (!delAnio.length) return Math.max(1, Math.floor(Number(inicial) || 1));
  return Math.max(...delAnio) + 1;
}

/**
 * El correlativo que sigue (11/12): el número más alto usado, de cualquier
 * año, + 1. Así al cambiar de año la numeración no vuelve a 1.
 * @param {{ numero: number }[]} existentes
 */
export function siguienteCorrelativo(existentes = [], inicial = 1) {
  const usados = (existentes || []).map((p) => Number(p?.numero) || 0);
  return usados.length ? Math.max(...usados) + 1 : Math.max(1, Math.floor(Number(inicial) || 1));
}

/** El código que Gypi sugiere al crear (11/12): P-Año-N°-1 (primera versión). */
export function codigoSugerido({ anio, numero }) {
  return codigoPresupuesto({ anio, numero, version: 1 });
}

/**
 * El código que escribió la persona al crear: tiene que ser P-Año-N°-Versión
 * (versión 1 o más). Devuelve { anio, numero, version, codigo } o un error.
 * @param {string} texto
 * @param {{ codigo: string }[]} [existentes] para avisar si ya está usado
 */
export function validarCodigoNuevo(texto, existentes = []) {
  const t = String(texto || "").trim().toUpperCase();
  const leido = /^P-\d{4}-\d{1,6}-\d{1,3}$/.test(t) ? leerCodigo(t) : null;
  if (!leido || leido.anio < 2000 || leido.anio > 2100 || leido.numero < 1 || leido.version < 1) {
    return { error: "El código va así: P-Año-Número-Versión, por ejemplo P-2027-225-1." };
  }
  const codigo = codigoPresupuesto(leido);
  if ((existentes || []).some((p) => String(p?.codigo || "").toUpperCase() === codigo)) {
    return { error: `El código ${codigo} ya está usado. Elegí otro.` };
  }
  return { ...leido, codigo };
}

/** Número con hasta 4 decimales (las cantidades del Excel tienen fracciones: 1,25 placas). */
const redondear = (n, d = 4) => Math.round(Number(n) * 10 ** d) / 10 ** d;

/** "1.234,5" o "1234.5" → 1234.5; vacío o malo → null. */
export function leerNumero(texto) {
  if (typeof texto === "number") return Number.isFinite(texto) ? texto : null;
  let t = String(texto ?? "").trim().replace(/\s|\$/g, "");
  if (!t) return null;
  // Con coma: la coma es el decimal y los puntos, miles
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Total de un renglón: cantidad × precio unitario (sin datos, 0). */
export function totalRenglon(r) {
  const c = Number(r?.cantidad);
  const p = Number(r?.precio);
  if (!Number.isFinite(c) || !Number.isFinite(p)) return 0;
  return Math.round(c * p * 100) / 100;
}

/** Familia del renglón para agrupar ("PLACAS", "HERRAJES"…). */
export const familiaDe = (r) => String(r?.familia || "").trim() || SIN_FAMILIA;

/**
 * Materiales de un ítem agrupados por familia, en el orden en que aparece cada
 * familia por primera vez (como en la hoja Computo).
 * @returns {{ familia: string, renglones: object[], total: number }[]}
 */
export function porFamilia(renglones = []) {
  const grupos = new Map();
  for (const r of renglones || []) {
    const f = familiaDe(r);
    if (!grupos.has(f)) grupos.set(f, { familia: f, renglones: [], total: 0 });
    const g = grupos.get(f);
    g.renglones.push(r);
    g.total = Math.round((g.total + totalRenglon(r)) * 100) / 100;
  }
  return [...grupos.values()];
}

/** Total de materiales de un ítem (una unidad del ítem). */
export function totalMateriales(item) {
  return suma((item?.materiales || []).map(totalRenglon));
}

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
const suma = (lista) => centavos(lista.reduce((s, n) => s + (Number(n) || 0), 0));
const pct = (n) => (n === null || n === undefined || n === "" || !Number.isFinite(Number(n)) ? null : Number(n));

// Valores por defecto, los de los Excel de GI: 80 % de rentabilidad sobre
// materiales + mano de obra, 35 % a los otros ítems y tercerizados, IVA 21 %.
export const RENTABILIDAD_DEFECTO = 80;
export const RENTABILIDAD_OTROS_DEFECTO = 35;
export const IVA_DEFECTO = 21;
// El pie de los resúmenes de GI
export const CONDICIONES_DEFECTO = "Forma de pago a convenir\nEste presupuesto tiene una validez de 5 días\nMano de obra de instalación incluida en cada ítem";
export const MAX_CONDICIONES = 2000;
export const MAX_CONTACTO = 500;
const textoDe = (v, max) => (typeof v === "string" ? v.slice(0, max) : null);

/**
 * Los valores generales del presupuesto, con los que faltan completados.
 * El valor hora es el de la empresa (Más → Producción → Costo) salvo que el
 * presupuesto tenga el suyo.
 * @param {object} ajustes presupuestos.ajustes
 * @param {number|null} costoHora costos_empresa.costo_hora
 */
export function ajustesDe(ajustes = {}, costoHora = null) {
  const a = ajustes && typeof ajustes === "object" ? ajustes : {};
  return {
    valor_hora: pct(a.valor_hora) ?? pct(costoHora),
    rentabilidad: pct(a.rentabilidad) ?? RENTABILIDAD_DEFECTO,
    descuento: pct(a.descuento) ?? 0,
    iva: pct(a.iva) ?? IVA_DEFECTO,
    rentabilidad_otros: pct(a.rentabilidad_otros) ?? RENTABILIDAD_OTROS_DEFECTO,
    // Para el resumen del cliente (parte 4)
    condiciones: textoDe(a.condiciones, MAX_CONDICIONES) ?? CONDICIONES_DEFECTO,
    contacto: textoDe(a.contacto, MAX_CONTACTO) ?? "",
    // A1 (20/12): la OT del Plan de trabajo a la que se pasó (no se edita a mano)
    ...(typeof a.ot === "string" && /^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,19}$/.test(a.ot.trim()) ? { ot: a.ot.trim(), ot_at: typeof a.ot_at === "string" ? a.ot_at.slice(0, 40) : null } : {}),
  };
}

/** El grupo de opciones de un ítem ("Mesada"); "" = ítem fijo, va siempre. */
export const opcionDe = (item) => String(item?.opcion || "").trim();
const claveOpcion = (item) => opcionDe(item).toLowerCase();

/**
 * Los grupos de ítems alternativos, en el orden en que aparecen.
 * @returns {{ nombre: string, items: object[] }[]}
 */
export function gruposDeOpciones(items = []) {
  const grupos = new Map();
  for (const it of items || []) {
    const k = claveOpcion(it);
    if (!k) continue;
    if (!grupos.has(k)) grupos.set(k, { nombre: opcionDe(it), items: [] });
    grupos.get(k).items.push(it);
  }
  return [...grupos.values()];
}

export const MAX_COMBINACIONES = 6;
/**
 * Las combinaciones de opciones para los totales del resumen: una por cada
 * opción si hay un solo grupo; con varios grupos, todas las combinaciones
 * (hasta MAX_COMBINACIONES).
 * @returns {object[][]} los ítems elegidos de cada combinación (uno por grupo)
 */
export function combinacionesOpciones(items = []) {
  let combos = [[]];
  for (const g of gruposDeOpciones(items)) {
    combos = combos.flatMap((c) => g.items.map((it) => [...c, it])).slice(0, MAX_COMBINACIONES);
  }
  return combos;
}

/**
 * La numeración del resumen: los ítems fijos 1, 2, 3…; un grupo de opciones
 * toma un número y sus ítems van 3.1, 3.2 (como en los Excel de GI).
 * @returns {Map<string, string>} id del ítem → "3.1"
 */
export function numeracionResumen(items = []) {
  const out = new Map();
  const deGrupo = new Map();
  let n = 0;
  for (const it of items || []) {
    const k = claveOpcion(it);
    if (!k) { out.set(it.id, String(++n)); continue; }
    if (!deGrupo.has(k)) deGrupo.set(k, { numero: ++n, cuantos: 0 });
    const g = deGrupo.get(k);
    g.cuantos += 1;
    out.set(it.id, `${g.numero}.${g.cuantos}`);
  }
  return out;
}

/** Renglones de "Otros ítems" o "Servicios tercerizados": costo, venta con su rentabilidad. */
function conRentabilidad(renglones = [], rentDefecto) {
  const filas = (renglones || []).map((r) => {
    const costo = totalRenglon(r);
    const rent = pct(r?.rentabilidad) ?? rentDefecto;
    return { id: r?.id, costo, rentabilidad: rent, venta: centavos(costo * (1 + rent / 100)) };
  });
  return { filas, costo: suma(filas.map((f) => f.costo)), venta: suma(filas.map((f) => f.venta)) };
}

/**
 * Las cuentas de un ítem, como en la hoja Computo:
 *   materiales + mano de obra (horas × valor hora), más la rentabilidad del
 *   ítem (o la general); más los otros ítems y los tercerizados, cada uno con
 *   su rentabilidad; menos el descuento del ítem (o el general); por la
 *   cantidad del ítem; más el IVA.
 * @param {object} item
 * @param {ReturnType<typeof ajustesDe>} [aj]
 */
export function totalesItem(item, aj = ajustesDe()) {
  const materiales = totalMateriales(item);
  const valorHora = Number(aj.valor_hora) || 0;
  const horasProduccion = Number(item?.horas_produccion) || 0;
  const horasInstalacion = Number(item?.horas_instalacion) || 0;
  const moProduccion = centavos(horasProduccion * valorHora);
  const moInstalacion = centavos(horasInstalacion * valorHora);
  const manoObra = centavos(moProduccion + moInstalacion);
  const rentabilidad = pct(item?.rentabilidad) ?? aj.rentabilidad;
  const base = centavos(materiales + manoObra);
  const ganancia = centavos(base * rentabilidad / 100);
  const otros = conRentabilidad(item?.otros, aj.rentabilidad_otros);
  const tercerizados = conRentabilidad(item?.tercerizados, aj.rentabilidad_otros);
  const subtotal = suma([base, ganancia, otros.venta, tercerizados.venta]);
  const descuentoPct = pct(item?.descuento) ?? aj.descuento;
  const descuento = centavos(subtotal * descuentoPct / 100);
  const unitario = centavos(subtotal - descuento);
  const cantidad = Number(item?.cantidad) > 0 ? Number(item.cantidad) : 1;
  const neto = centavos(unitario * cantidad);
  const iva = centavos(neto * aj.iva / 100);
  const costo = centavos((base + otros.costo + tercerizados.costo) * cantidad);
  return {
    materiales, horas_produccion: horasProduccion, horas_instalacion: horasInstalacion,
    mo_produccion: moProduccion, mo_instalacion: moInstalacion, mano_obra: manoObra,
    rentabilidad, rentabilidad_propia: pct(item?.rentabilidad) !== null, ganancia,
    otros, tercerizados, subtotal,
    descuento_pct: descuentoPct, descuento_propio: pct(item?.descuento) !== null, descuento,
    unitario, cantidad, neto, iva, total: centavos(neto + iva), costo,
  };
}

/**
 * Cuentas del presupuesto: cada ítem, el neto, el IVA y el total. Con ítems
 * alternativos (opciones), el total cuenta la primera opción de cada grupo y
 * `opciones` trae el total con cada combinación.
 */
export function totalesPresupuesto(p, costoHora = null) {
  const aj = ajustesDe(p?.ajustes, costoHora);
  const items = (p?.items || []).map((it) => ({ id: it.id, nombre: it.nombre, opcion: opcionDe(it), ...totalesItem(it, aj) }));
  const porId = new Map(items.map((it) => [it.id, it]));
  const fijos = items.filter((it) => !it.opcion);
  const cuentas = (lista) => {
    const neto = suma(lista.map((it) => it.neto));
    const iva = suma(lista.map((it) => it.iva));
    const costo = suma(lista.map((it) => it.costo));
    return { materiales: suma(lista.map((it) => it.materiales * it.cantidad)), neto, iva, total: centavos(neto + iva), costo, ganancia: centavos(neto - costo) };
  };
  const combos = combinacionesOpciones(p?.items || []);
  const opciones = combos[0].length
    ? combos.map((c) => ({ ids: c.map((it) => it.id), nombres: c.map((it) => it.nombre || "Ítem sin nombre"), ...cuentas([...fijos, ...c.map((it) => porId.get(it.id))]) }))
    : [];
  const base = opciones.length ? cuentas([...fijos, ...combos[0].map((it) => porId.get(it.id))]) : cuentas(items);
  return { ajustes: aj, items, ...base, opciones };
}

/** "Aplicar a todos los ítems": los ítems dejan su rentabilidad o descuento propio y usan el general. */
export function aplicarGeneral(items = [], campo) {
  return (items || []).map((it) => ({ ...it, [campo]: null }));
}

let contador = 0;
/** Un id corto para ítems y renglones (solo tiene que ser único dentro del presupuesto). */
export function idNuevo() {
  contador = (contador + 1) % 1e6;
  return `${Date.now().toString(36)}${contador.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Fotos por ítem (11/12): las que salen en el resumen al cliente. */
export const MAX_FOTOS_ITEM = 6;

/**
 * Las fotos de un ítem que se pueden mostrar: links https del almacenamiento
 * público de Gypi (los que devuelve /api/upload), sin repetir y hasta 6.
 * @param {object} item
 * @param {string} [base] la URL de Supabase; sin ella acepta cualquier https
 */
export function fotosDeItem(item, base = "") {
  const prefijo = base ? `${String(base).replace(/\/+$/, "")}/storage/v1/object/public/` : "https://";
  const fotos = Array.isArray(item?.fotos) ? item.fotos : [];
  return [...new Set(fotos.filter((u) => typeof u === "string" && u.startsWith(prefijo) && !/[\s"'<>]/.test(u)))].slice(0, MAX_FOTOS_ITEM);
}

/** Un ítem vacío. */
export const itemNuevo = (nombre = "") => ({
  id: idNuevo(), nombre, descripcion: "", cantidad: 1, opcion: "", fotos: [], materiales: [],
  horas_produccion: null, horas_instalacion: null, rentabilidad: null, descuento: null, otros: [], tercerizados: [],
});

/** Las listas de renglones de un ítem: materiales, otros ítems y servicios tercerizados. */
export const LISTAS = ["materiales", "otros", "tercerizados"];

/**
 * Un renglón de material a partir de un artículo del MRP y su último precio.
 * @param {{ sku: string, nombre?: string, familia?: string, unidad?: string }} articulo
 * @param {{ precio: number, fecha: string|null }|null} ultimo
 */
export function renglonDeArticulo(articulo, ultimo = null) {
  const precio = ultimo && Number.isFinite(Number(ultimo.precio)) ? redondear(ultimo.precio, 2) : null;
  return {
    id: idNuevo(),
    sku: articulo?.sku || null,
    nombre: articulo?.nombre || articulo?.sku || "",
    familia: String(articulo?.familia || "").trim() || null,
    unidad: articulo?.unidad || null,
    cantidad: null,
    precio,
    // El último precio cuando se eligió: para mostrar si se cambió
    precio_sugerido: precio,
    fecha_precio: ultimo?.fecha || null,
    // Solo cuenta en Otros ítems y Servicios tercerizados (vacío = la general)
    rentabilidad: null,
  };
}

/** Un renglón escrito a mano (un artículo que no está en el MRP). */
export function renglonAMano(nombre, familia = null) {
  return { id: idNuevo(), sku: null, nombre: String(nombre || "").trim(), familia: String(familia || "").trim() || null, unidad: null, cantidad: null, precio: null, precio_sugerido: null, fecha_precio: null, rentabilidad: null };
}

/** ¿El precio del renglón es distinto del último cargado? */
export const precioCambiado = (r) => r?.precio_sugerido != null && r?.precio != null && Math.abs(Number(r.precio) - Number(r.precio_sugerido)) > 0.004;

/** Lo que le falta a un presupuesto para quedar completo (avisos, no impide guardar). */
export function faltantes(p, costoHora = null) {
  const out = [];
  const aj = ajustesDe(p?.ajustes, costoHora);
  const conHoras = (p?.items || []).some((it) => Number(it.horas_produccion) > 0 || Number(it.horas_instalacion) > 0);
  if (conHoras && !(aj.valor_hora > 0)) out.push("Falta el valor hora (cargalo en Valores generales o en Más → Producción → Costo).");
  if (!String(p?.cliente || "").trim()) out.push("Falta el cliente.");
  if (!(p?.items || []).length) out.push("Todavía no tiene ítems.");
  for (const it of p?.items || []) {
    const nombre = it.nombre || "Ítem sin nombre";
    const renglones = LISTAS.flatMap((l) => it[l] || []);
    const sinCant = renglones.filter((r) => !(Number(r.cantidad) > 0)).length;
    const sinPrecio = renglones.filter((r) => r.precio == null).length;
    if (sinCant) out.push(`${nombre}: ${sinCant === 1 ? "1 artículo sin cantidad" : `${sinCant} artículos sin cantidad`}.`);
    if (sinPrecio) out.push(`${nombre}: ${sinPrecio === 1 ? "1 artículo sin precio" : `${sinPrecio} artículos sin precio`}.`);
  }
  return out;
}

/** 1234.5 → "$ 1.234,50". */
export function pesos(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "—";
  return `$ ${v.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** 1.25 → "1,25". */
export function numeroTexto(n) {
  const v = Number(n);
  if (n === null || n === undefined || n === "" || !Number.isFinite(v)) return "";
  return v.toLocaleString("es-AR", { maximumFractionDigits: 4 });
}

/** "2026-12-10" → "10/12/2026". */
export const fechaTexto = (f) => (f ? String(f).slice(0, 10).split("-").reverse().join("/") : "");

/** Filtra la lista por código o cliente. */
export function buscarPresupuestos(lista = [], texto = "") {
  const t = String(texto || "").trim().toLowerCase();
  if (!t) return lista;
  return lista.filter((p) => `${p.codigo} ${p.cliente || ""}`.toLowerCase().includes(t));
}

// ── Cliente de la agenda (235) ─────────────────────────────────────────────
const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export const MAX_CLIENTES_BUSCADOS = 8;

/** Busca en la agenda por nombre, CUIT, teléfono o email (todas las palabras). */
export function buscarClientes(clientes = [], texto = "") {
  const palabras = sinTildes(texto).split(/\s+/).filter(Boolean);
  if (!palabras.length) return [];
  const soloNumeros = (s) => String(s || "").replace(/\D/g, "");
  return (clientes || []).filter((c) => {
    const donde = sinTildes(`${c.nombre} ${c.email || ""} ${c.contacto || ""}`);
    const numeros = `${soloNumeros(c.cuit)} ${soloNumeros(c.telefono)}`;
    return palabras.every((p) => donde.includes(p) || (soloNumeros(p).length >= 3 && numeros.includes(soloNumeros(p))));
  }).slice(0, MAX_CLIENTES_BUSCADOS);
}

/** "CUIT 30-71446707-3 · Tel 351… · mail · dirección" (lo que haya). */
export function datosCliente(c) {
  if (!c) return "";
  return [c.cuit && `CUIT ${c.cuit}`, c.telefono && `Tel ${c.telefono}`, c.email, c.direccion].filter(Boolean).join(" · ");
}
