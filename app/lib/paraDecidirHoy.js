// app/lib/paraDecidirHoy.js — "Para decidir hoy" en el Inicio de gerencia
// (auditoría 04/12, C3). Antes los pendientes de la oficina vivían en 6
// lugares (Permisos, Por acomodar, órdenes de pago, extracto, repetidos…) y
// había que entrar a cada uno para saber si había algo. Ahora el Inicio
// junta en una tarjeta lo que espera una decisión, cada renglón con su número
// y un toque que lleva a la pantalla. Funciones puras: los datos los trae
// app/components/ParaDecidirHoy.jsx.

// 26/12 (Tadeo): de Finanzas, los que llevan a otra pantalla ya filtrada
const FILTRO_FINANZAS = { sin_factura: "compras:sin-factura" };

const plural = (n, uno, varios) => (n === 1 ? uno : varios.replace("N", String(n)));

/**
 * OT atrasadas: con fecha objetivo (la SEMANA del Plan) ya pasada, sin cerrar
 * ni terminar en la planilla y sin el 100 % escaneado.
 * avance: Map ot → porcentaje (opcional).
 */
export function otAtrasadas(proyectos = [], hoy, avance = new Map()) {
  return (proyectos || []).filter((p) => {
    if (!p || p.estado === "cerrado" || p.terminado_planilla) return false;
    if (!p.fecha_objetivo || String(p.fecha_objetivo).slice(0, 10) >= hoy) return false;
    const pct = avance.get(String(p.ot));
    return !(pct >= 100);
  });
}

/** Los id de las OT atrasadas, con el avance como lo da avancePorOt (ot → { porcentaje }). */
export function idsAtrasadas(proyectos = [], hoy, avancePiezas = new Map()) {
  const pct = new Map([...avancePiezas].map(([ot, a]) => [ot, a?.porcentaje]));
  return new Set(otAtrasadas(proyectos, hoy, pct).map((p) => p.id));
}

/**
 * Renglones de la tarjeta, lo más urgente primero. Un número null o 0 no
 * suma renglón (null = no se pudo leer o la empresa no usa ese módulo).
 * finanzas: los pendientes de /api/finanzas/inicio (solo el Dueño).
 * filtro: lo que la pantalla de destino muestra ya filtrado (app/lib/filtroPendiente.js).
 * @returns {{ id, icono, texto, cantidad, ir, filtro?, tono: "rojo"|"ambar"|"normal" }[]}
 */
export function itemsParaDecidir({ permisos = 0, atrasadas = null, negativos = null, sinContar = null, sinOt = null, ingresosPlanilla = null, placas = null, cerrados = null, canto = null, faltantes = null, porFirmar = null, noConformes = null, remitos = null, pedidos = null, conOrdenes = true, finanzas = [] } = {}) {
  const out = [];
  const sumar = (n, item) => { if (Number(n) > 0) out.push({ ...item, cantidad: Number(n) }); };
  sumar(permisos, { id: "permisos", icono: "📨", ir: "solicitudes", tono: "ambar", texto: plural(Number(permisos), "1 permiso del personal para aprobar", "N permisos del personal para aprobar") });
  sumar(atrasadas, { id: "ot_atrasadas", icono: "⏰", ir: "proyectos:ot", filtro: "ot:atrasadas", tono: "rojo", texto: plural(Number(atrasadas), "1 OT pasó su semana del Plan sin terminar", "N OT pasaron su semana del Plan sin terminar") });
  sumar(faltantes, { id: "faltantes", icono: "📦", ir: "inventario:stock", filtro: "stock:faltan", tono: "rojo", texto: plural(Number(faltantes), "1 artículo no alcanza para las OT (disponible en negativo)", "N artículos no alcanzan para las OT (disponible en negativo)") });
  // K2 (07/12, bandeja única de aprobaciones): lo que antes había que ir a buscar
  sumar(noConformes, { id: "no_conformes", icono: "🟥", ir: "proyectos:ot", filtro: "ot:calidad", tono: "ambar", texto: plural(Number(noConformes), "1 pieza no conforme sin decidir (Tablero)", "N piezas no conformes sin decidir (Tablero)") });
  sumar(porFirmar, { id: "por_firmar", icono: "✍️", ir: "proyectos:ot", tono: "ambar", texto: plural(Number(porFirmar), "1 etapa terminada esperando tu firma (Tablero)", "N etapas terminadas esperando tu firma (Tablero)") });
  sumar(remitos, { id: "remitos", icono: "📷", ir: "inventario:movimientos", tono: "normal", texto: plural(Number(remitos), "1 remito con foto para revisar", "N remitos con foto para revisar") });
  sumar(pedidos, { id: "pedidos", icono: "🛒", ir: "inventario:compras", filtro: "compras:pedidos", tono: "normal", texto: conOrdenes
    ? plural(Number(pedidos), "1 pedido de material esperando orden de compra", "N pedidos de material esperando orden de compra")
    : plural(Number(pedidos), "1 pedido de material sin comprar", "N pedidos de material sin comprar") });
  // 15/12 (plan de inventario, parte 3): el stock negativo es un dato a corregir
  sumar(negativos, { id: "negativos", icono: "🧯", ir: "inventario:stock-a-revisar", filtro: "revisar:negativos", tono: "ambar", texto: plural(Number(negativos), "1 artículo con stock en negativo para revisar", "N artículos con stock en negativo para revisar") });
  // 16/12 (parte 6): el hábito de contar y de cargar con OT
  sumar(sinContar, { id: "sin-contar", icono: "🔢", ir: "inventario:stock-a-revisar", filtro: "revisar:salud", tono: "normal", texto: "Esta semana no se contó stock: contá 5 artículos (5 minutos)" });
  sumar(sinOt, { id: "sin-ot", icono: "📋", ir: "inventario:stock-a-revisar", filtro: "revisar:sin-ot", tono: "normal", texto: plural(Number(sinOt), "1 consumo sin OT en los últimos 7 días", "N consumos sin OT en los últimos 7 días") });
  // 16/12 (parte 7): ingresos solo en Gypi
  sumar(ingresosPlanilla, { id: "ingresos-planilla", icono: "📥", ir: "inventario:stock-a-revisar", filtro: "revisar:ingresos", tono: "ambar", texto: plural(Number(ingresosPlanilla), "1 ingreso cargado a mano en la planilla (va en Gypi)", "N ingresos cargados a mano en la planilla (van en Gypi)") });
  sumar(placas, { id: "placas", icono: "🪚", ir: "inventario:placas-por-asignar", tono: "normal", texto: plural(Number(placas), "1 tipo de placa cortado sin OT para asignar", "N tipos de placa cortados sin OT para asignar") });
  sumar(cerrados, { id: "cerrados", icono: "🔌", ir: "inventario:cerrado-sin-consumo", tono: "normal", texto: plural(Number(cerrados), "1 material de una etapa cerrada sin retirar", "N materiales de etapas cerradas sin retirar") });
  sumar(canto, { id: "canto", icono: "✂️", ir: "inventario:canto-usado", tono: "normal", texto: plural(Number(canto), "1 OT con canto usado para asentar", "N OT con canto usado para asentar") });
  for (const p of finanzas || []) {
    if (!p?.texto || !p?.ir) continue;
    const ir = String(p.ir).includes(":") ? p.ir : `finanzas:${p.ir}`;
    out.push({ id: `fin_${p.id}`, icono: "💰", ir, filtro: FILTRO_FINANZAS[p.id] || null, tono: p.tono || "normal", texto: p.texto, cantidad: Number(p.cantidad) || null });
  }
  const orden = { rojo: 0, ambar: 1, normal: 2 };
  return out.map((x, i) => ({ x, i })).sort((a, b) => (orden[a.x.tono] ?? 2) - (orden[b.x.tono] ?? 2) || a.i - b.i).map((r) => r.x);
}

/** Cuántos pendientes hay en Por acomodar según cada respuesta de /api/stock. */
export function contarPorAcomodar({ placas, cerrados, canto } = {}) {
  return {
    placas: Array.isArray(placas?.placas) ? placas.placas.length : null,
    cerrados: Array.isArray(cerrados?.cerrados) ? cerrados.cerrados.filter((c) => Number(c.sinConsumo) > 0).length : null,
    canto: Array.isArray(canto?.ots) ? canto.ots.length : null,
  };
}
