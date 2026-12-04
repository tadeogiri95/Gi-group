// app/lib/finanzasMaterialesOt.js — el costo de materiales de varias OT sin
// guardar nada (necesidades de la OT × precio fijo de la OT o el elegido por
// fecha). Lo usan la cuenta corriente de clientes por OT (parte 6) y el
// estado de resultados para estimar las entregas sin PRECIO en el Plan
// (13/11). Antes vivía en /api/finanzas/ot-clientes.
import { sbGetAll } from "./sbHelpers";
import { fechaCargaOt } from "./costoMateriales";
import { materialesOt } from "./finanzasOtClientes";
import { CLAVE_FECHA_OBJETIVO, normalizarModo } from "./semanaObjetivo";

const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);
const lista = (xs) => xs.map((s) => `%22${encodeURIComponent(s)}%22`).join(",");
/**
 * El PRECIO del Plan (sin IVA) de cada OT que lo tiene: Map ot → precio.
 * Pagina: Supabase corta cada respuesta en 1000 filas sin avisar, y la
 * planilla ya tiene más OT que eso (20/11: con un solo pedido, ~270 OT con
 * precio quedaban afuera y se mostraban estimadas por materiales).
 * Sin la migración 142 devuelve un Map vacío.
 */
export async function leerPreciosOt(sesion, empresaId) {
  try {
    const filas = await leer(sesion, `precios_ot?empresa_id=eq.${empresaId}&precio=gt.0&select=ot,precio&order=ot.asc`, 50000);
    return new Map(filas.map((f) => [String(f.ot), Number(f.precio) || 0]));
  } catch {
    return new Map();
  }
}

/**
 * Las OT para la cuenta corriente de clientes, con lo que haga falta de cada
 * una. Prueba de la más completa a la más corta, por si la base todavía no
 * tiene alguna columna: ENTREGA y SEMANA del Plan (097, 135; 01/12, la fecha
 * de la OT en la cuenta), el cliente unido (184) y si lleva IVA (201).
 */
export async function leerProyectosCc(sesion, empresaId) {
  const base = "id,ot,cliente,obra,descripcion,estado,created_at";
  const intentos = [
    `${base},cliente_id,lleva_iva,fecha_entrega,fecha_objetivo,semana_objetivo`,
    `${base},cliente_id,lleva_iva,fecha_entrega,fecha_objetivo`,
    `${base},cliente_id,lleva_iva`,
    `${base},cliente_id`,
    base,
  ];
  let error;
  for (const cols of intentos) {
    try {
      return await leer(sesion, `proyectos?empresa_id=eq.${empresaId}&select=${cols}&order=id.desc`, 20000);
    } catch (e) {
      error = e;
    }
  }
  throw error;
}

/** Cómo cuenta las semanas la empresa (Configuración, ot_fecha_objetivo); el de siempre si no hay. */
export async function leerModoSemana(sesion, empresaId) {
  try {
    const [fila] = await leer(sesion, `config_sistema?empresa_id=eq.${empresaId}&clave=eq.${CLAVE_FECHA_OBJETIVO}&select=valor&limit=1`, 1);
    return normalizarModo(fila?.valor?.modo);
  } catch {
    return normalizarModo(null);
  }
}

/**
 * El día de entrega de cada OT que Gypi anotó en Finanzas (operaciones
 * "entrega_ot" vivas): Map p<id> → fecha (22/11, resumen de cuenta). Las OT
 * terminadas antes de que se prendieran las ventas no tienen día; si falla, vacío.
 */
export async function leerEntregasOt(sesion, empresaId) {
  try {
    const filas = await leer(sesion, `fin_operaciones?empresa_id=eq.${empresaId}&origen=eq.entrega_ot&anulada_at=is.null&select=origen_id,fecha&order=id.asc`, 50000);
    return new Map(filas.filter((f) => f.origen_id && f.fecha).map((f) => [String(f.origen_id), String(f.fecha)]));
  } catch {
    return new Map();
  }
}

const enTandas = async (xs, n, fn) => {
  const out = [];
  for (let i = 0; i < xs.length; i += n) out.push(...(await fn(xs.slice(i, i + n))));
  return out;
};

/**
 * Costo de materiales de cada OT (de a tandas, sin guardar).
 * @param {object|null} sesion la del usuario (con su empresa_id); null = con la llave del servidor (la sync)
 * @param {object[]} proyectos con ot y created_at
 * @param {string} [empresaId] la empresa, cuando no hay sesión
 * @returns {Promise<Map<string, { total: number, sinPrecio: number, articulos: number }>>} por código de OT
 */
export async function materialesDeOts(sesion, proyectos, empresaId = sesion?.empresa_id) {
  const e = empresaId;
  const ots = proyectos.map((p) => String(p.ot));
  if (!ots.length) return new Map();
  const [necesidades, fijos] = await Promise.all([
    enTandas(ots, 80, (t) => leer(sesion, `necesidades_stock?empresa_id=eq.${e}&ot=in.(${lista(t)})&select=ot,sku,cantidad`, 100000).catch(() => [])),
    enTandas(ots, 80, (t) => leer(sesion, `precios_fijos_ot?empresa_id=eq.${e}&ot=in.(${lista(t)})&select=ot,sku,precio_ars`, 100000).catch(() => [])),
  ]);
  const fijosDe = new Map();
  for (const f of fijos) {
    if (!fijosDe.has(f.ot)) fijosDe.set(f.ot, new Map());
    fijosDe.get(f.ot).set(f.sku, f);
  }
  const necDe = new Map();
  for (const n of necesidades) {
    if (!necDe.has(n.ot)) necDe.set(n.ot, []);
    necDe.get(n.ot).push(n);
  }
  const faltan = [...new Set(necesidades.filter((n) => !fijosDe.get(n.ot)?.has(n.sku)).map((n) => n.sku))];
  const filas = await enTandas(faltan, 150, (t) => leer(sesion,
    `v_precios_articulos?empresa_id=eq.${e}&sku=in.(${lista(t)})&precio_ars=not.is.null&select=sku,fecha,precio_ars&order=sku.asc,fecha.asc`, 100000).catch(() => []));
  const precios = new Map();
  for (const p of filas) {
    if (!precios.has(p.sku)) precios.set(p.sku, []);
    precios.get(p.sku).push(p);
  }
  const out = new Map();
  for (const p of proyectos) {
    const ot = String(p.ot);
    out.set(ot, materialesOt({ necesidades: necDe.get(ot) || [], fijos: fijosDe.get(ot) || new Map(), precios, fechaOt: fechaCargaOt(p) }));
  }
  return out;
}

/**
 * 04/12 (Estado de Resultados, materiales por necesidades): las necesidades
 * del MRP de cada OT y todos los precios con fecha de sus artículos, para
 * valorizar en el mes de la entrega (finanzasMaterialesNecesidades.js).
 * @param {object} sesion la del usuario
 * @param {{ id: number, ot: string }[]} proyectos las OT entregadas
 * @returns {Promise<{ necesidades: Map<number, object[]>, precios: Map<string, object[]> }>} necesidades por id de OT
 */
export async function necesidadesYPrecios(sesion, proyectos) {
  const e = sesion.empresa_id;
  const idDe = new Map(proyectos.filter((p) => p?.ot).map((p) => [String(p.ot), Number(p.id)]));
  const ots = [...idDe.keys()];
  const necesidades = new Map();
  const precios = new Map();
  if (!ots.length) return { necesidades, precios };
  const filas = await enTandas(ots, 80, (t) => leer(sesion, `necesidades_stock?empresa_id=eq.${e}&ot=in.(${lista(t)})&select=ot,sku,nombre,cantidad`, 100000));
  for (const n of filas) {
    const id = idDe.get(String(n.ot));
    if (!id) continue;
    if (!necesidades.has(id)) necesidades.set(id, []);
    necesidades.get(id).push(n);
  }
  const skus = [...new Set(filas.map((n) => n.sku).filter(Boolean))];
  const ps = await enTandas(skus, 150, (t) => leer(sesion,
    `v_precios_articulos?empresa_id=eq.${e}&sku=in.(${lista(t)})&precio_ars=not.is.null&select=sku,fecha,precio_ars&order=sku.asc,fecha.asc`, 100000));
  for (const p of ps) {
    if (!precios.has(p.sku)) precios.set(p.sku, []);
    precios.get(p.sku).push(p);
  }
  return { necesidades, precios };
}

/**
 * 04/12: necesidades y precios de las OT con entregas de Gypi en las
 * operaciones (y las otras OT que se pasen: las del Plan y las estimadas).
 */
export async function necesidadesDeEntregas(sesion, ops = [], cuentas = [], otrasIds = [], proyectos = []) {
  const ent = new Set(cuentas.filter((c) => /^ING_ENT/i.test(String(c.linea_eerr || ""))).map((c) => c.codigo));
  const ids = new Set([...ops.filter((o) => o.proyecto_id && o.origen === "entrega_ot" && (ent.has(o.cuenta_haber) || ent.has(o.cuenta_debe))).map((o) => Number(o.proyecto_id)), ...otrasIds.map(Number)]);
  if (!ids.size) return { necesidades: new Map(), precios: new Map() };
  return necesidadesYPrecios(sesion, proyectos.filter((p) => ids.has(Number(p.id))));
}
