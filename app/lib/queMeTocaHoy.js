// "🎯 Qué me toca hoy" en el Inicio del operario (auditoría 17/12, N8).
//
// Del plan confirmado de la semana (Planificación), lo que le toca HOY a la
// persona según su puesto en la planta (1°, 2° y 3°; sin puesto, todo el
// plan de su división), con su etapa y horas, y si el material de esa OT ya
// está en stock o falta algo. Si hoy no tiene nada, lo próximo que viene.
// Los avisos personales (vehículo que no circula, viaje de hoy,
// mantenimiento vencido, caja para confirmar) van en la misma tarjeta.
// Sin migración.

/** Las etapas de la persona: sus puestos 1°, 2° y 3° (sin "otra línea"). Vacío = sin puesto (ve todo). */
export function misEtapas(usuario) {
  return new Set([usuario?.puesto_planta, usuario?.puesto_planta_2, usuario?.puesto_planta_3]
    .filter((x) => x && x !== "otra_linea" && x !== "sin_etapa").map(String));
}

/**
 * ¿Trabaja en otra línea (no se planifica)? Entonces el plan no le habla.
 * También si su puesto del catálogo no tiene etapa (Chofer…) y no tiene un
 * 2° o 3° de la planta (Tadeo, 21/12).
 */
export const esOtraLinea = (usuario) => usuario?.puesto_planta === "otra_linea"
  || (usuario?.puesto_planta === "sin_etapa" && !misEtapas(usuario).size);

const nombreEtapa = (id, nombres) => nombres?.[id] || id;

/**
 * Lo que le toca: el día (hoy o el próximo con trabajo) y sus OT en el orden del plan.
 * @param {{ items: {ot, etapa, fecha, horas, orden}[] }|null} plan
 * @returns {{ fecha: string, esHoy: boolean, ots: { ot: string, etapas: { id, nombre, horas }[] }[] }|null}
 */
export function trabajoDelDia(plan, hoy, usuario, nombres = {}) {
  if (!plan?.items?.length || esOtraLinea(usuario)) return null;
  const mias = misEtapas(usuario);
  const items = plan.items.filter((i) => i.fecha >= hoy && Number(i.horas) > 0 && (!mias.size || mias.has(String(i.etapa))));
  if (!items.length) return null;
  const fecha = items.some((i) => i.fecha === hoy) ? hoy : items.map((i) => i.fecha).sort()[0];
  const porOt = new Map();
  for (const i of items.filter((x) => x.fecha === fecha)) {
    const ot = String(i.ot);
    if (!porOt.has(ot)) porOt.set(ot, { ot, orden: Number(i.orden) || 0, etapas: new Map() });
    const o = porOt.get(ot);
    o.etapas.set(String(i.etapa), (o.etapas.get(String(i.etapa)) || 0) + Number(i.horas));
  }
  const ots = [...porOt.values()].sort((a, b) => a.orden - b.orden).map((o) => ({
    ot: o.ot,
    etapas: [...o.etapas].map(([id, horas]) => ({ id, nombre: nombreEtapa(id, nombres), horas: Math.round(horas * 10) / 10 })),
  }));
  return { fecha, esHoy: fecha === hoy, ots };
}

/**
 * El material de una OT: lo que le falta retirar contra el stock.
 * falta: Map(ot → Map(sku → cantidad por retirar)); articulos: Map(sku → { stock, nombre }).
 * @returns {{ estado: "listo"|"falta"|"sin_dato", faltan: number, nombres: string[] }}
 */
export function materialOt(ot, { falta, articulos } = {}) {
  const skus = falta?.get(String(ot));
  if (!skus) return { estado: "sin_dato", faltan: 0, nombres: [] };
  const nombres = [];
  for (const [sku, cantidad] of skus) {
    const stock = Number(articulos?.get(sku)?.stock);
    if (!(Number.isFinite(stock) && stock >= cantidad)) nombres.push(articulos?.get(sku)?.nombre || sku);
  }
  return nombres.length ? { estado: "falta", faltan: nombres.length, nombres } : { estado: "listo", faltan: 0, nombres };
}

/** "Corte 3,5 h" */
export const textoEtapa = (e) => `${e.nombre} ${String(e.horas).replace(".", ",")} h`;

/** El texto del material: "✅ Material en stock" / "🔴 Faltan 2 artículos: Canto blanco, Bisagra…". */
export function textoMaterial(m) {
  if (m.estado === "listo") return "✅ Material en stock";
  if (m.estado !== "falta") return null;
  const lista = m.nombres.slice(0, 2).join(", ") + (m.nombres.length > 2 ? "…" : "");
  return `🔴 ${m.faltan === 1 ? "Falta 1 artículo" : `Faltan ${m.faltan} artículos`}: ${lista}`;
}
