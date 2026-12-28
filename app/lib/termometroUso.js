// app/lib/termometroUso.js — 🌡️ Termómetro de uso (auditoría 25/12, U10): lo
// que se cargó esta semana contra la semana pasada a la misma altura, en el
// Inicio de gerencia, y el aviso del mediodía al supervisor de la etapa que
// todavía no escaneó nada. Sin migración. Servidor en termometroUsoServidor.js.
import { esEtapaDeInstalacion } from "./costo";

export const CLAVE_AVISO_ESCANEO = "aviso_escaneo";
const MS_DIA = 24 * 60 * 60 * 1000;
const MS_ARG = 3 * 60 * 60 * 1000;

/** Etapas de la planta donde se escanea pieza por pieza (la instalación es en la obra). */
export const etapasDeEscaneo = (etapas = []) => etapas
  .filter((x) => x.activa !== false && x.por_pieza && !esEtapaDeInstalacion(x))
  .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0) || a.codigo - b.codigo);

/**
 * Los dos tramos que se comparan: del lunes hasta ahora, y del lunes pasado
 * hasta la misma hora del mismo día. Contra la semana pasada entera, un martes
 * siempre daría mal.
 */
export function tramosSemana(ahora = new Date()) {
  const local = new Date(ahora.getTime() - MS_ARG);
  const medianoche = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + MS_ARG;
  const lunes = medianoche - ((local.getUTCDay() + 6) % 7) * MS_DIA;
  return { lunes, lunesPasado: lunes - 7 * MS_DIA, corte: ahora.getTime() - 7 * MS_DIA };
}

/** Cuántos registros caen en cada tramo. */
export function contarTramos(filas = [], { lunes, lunesPasado, corte }) {
  let ahora = 0, antes = 0;
  for (const f of filas) {
    const t = Date.parse(f.created_at);
    if (t >= lunes) ahora++;
    else if (t >= lunesPasado && t < corte) antes++;
  }
  return { ahora, antes };
}

/** "sin": nadie cargó esta semana; "baja": menos que la pasada; "bien": igual o más. */
export const estadoTermometro = ({ ahora, antes }) => (!ahora ? "sin" : ahora < antes ? "baja" : "bien");

/**
 * Los renglones del termómetro. Lo que llega en null no se pudo leer o la
 * persona no lo ve: no aparece (un 0 de mentira confundiría).
 * @param {{ etapas: object[], pasos: object[]|null, retiros: object[]|null, conteos: object[]|null, caja: object[]|null, ahora?: Date }} d
 */
export function armarTermometro({ etapas = [], pasos = null, retiros = null, conteos = null, caja = null, ahora = new Date() }) {
  const tramos = tramosSemana(ahora);
  const fila = (id, icono, label, filas) => ({ id, icono, label, ...contarTramos(filas, tramos) });
  return [
    ...(pasos ? etapasDeEscaneo(etapas).map((x) => fila(`etapa-${x.codigo}`, "🔍", `Escaneos de ${x.nombre}`, pasos.filter((p) => Number(p.etapa) === Number(x.codigo)))) : []),
    ...(retiros ? [fila("retiros", "📦", "Retiros de stock", retiros)] : []),
    ...(conteos ? [fila("conteos", "🔢", "Conteos de stock", conteos)] : []),
    ...(caja ? [fila("caja", "💵", "Mi caja", caja)] : []),
  ];
}

/**
 * 28/12 (cambio 10/11 del plan de integración): a dónde lleva cada número del
 * termómetro, con el filtro de la pantalla si lo hay. Los escaneos se ven en
 * el mismo Inicio (🧩 Escaneos en vivo): no llevan a otra pantalla.
 * @returns {{ ir: string, filtro?: string } | null}
 */
export function destinoTermometro(id) {
  if (id === "retiros") return { ir: "inventario:movimientos" };
  if (id === "conteos") return { ir: "inventario:stock-a-revisar" };
  if (id === "caja") return { ir: "finanzas:fin-tesoreria" };
  return null;
}

// ─── Aviso del mediodía ─────────────────────────────────────────────────────

const puestosDe = (p) => [p.puesto_id, p.puesto_2_id, p.puesto_3_id].filter(Boolean);

/** Quiénes trabajan en la etapa: los que la tienen de puesto principal; si no hay, los que tienen un puesto de esa etapa. */
export function gentePorEtapa(codigo, empleados = [], puestos = []) {
  const principal = empleados.filter((p) => p.puesto_planta === `e${codigo}`);
  if (principal.length) return principal;
  const suyos = new Set(puestos.filter((p) => Number(p.etapa_codigo) === Number(codigo)).map((p) => p.id));
  return empleados.filter((p) => puestosDe(p).some((id) => suyos.has(id)));
}

/**
 * Los supervisores de la etapa, según el organigrama: a quién reportan sus
 * puestos. Si ese puesto no tiene a nadie (o no vino hoy), se sube uno más.
 * Sin organigrama, gerencia.
 */
export function supervisoresDe(codigo, empleados = [], puestos = [], ausentes = new Set()) {
  const porId = new Map(puestos.map((p) => [p.id, p]));
  const presentes = empleados.filter((p) => !ausentes.has(p.id));
  const out = new Map();
  for (const puesto of puestos.filter((p) => Number(p.etapa_codigo) === Number(codigo))) {
    const vistos = new Set([puesto.id]);
    let arriba = puesto.reporta_a;
    while (arriba && !vistos.has(arriba)) {
      vistos.add(arriba);
      const id = arriba;
      const gente = presentes.filter((p) => puestosDe(p).includes(id));
      if (gente.length) { for (const g of gente) out.set(g.id, g); break; }
      arriba = porId.get(arriba)?.reporta_a;
    }
  }
  return out.size ? [...out.values()] : presentes.filter((p) => p.rol === "gerencial");
}

/**
 * Las etapas sin ninguna carga hoy. No cuenta la etapa donde hoy no vino nadie
 * (vacaciones o ausencia aprobada).
 * @param {Set<number>} conCarga etapas con algún escaneo o avance a mano hoy
 */
export function etapasSinEscanear({ etapas = [], conCarga = new Set(), empleados = [], puestos = [], ausentes = new Set() }) {
  return etapasDeEscaneo(etapas).filter((x) => {
    if (conCarga.has(Number(x.codigo))) return false;
    const gente = gentePorEtapa(x.codigo, empleados, puestos);
    return !gente.length || gente.some((p) => !ausentes.has(p.id));
  });
}

/** "Corte", "Corte y Canto", "Corte, Canto y CNC". */
export const enLista = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} y ${xs.at(-1)}`);

/**
 * Qué le llega a cada uno: un solo aviso por persona, con todas sus etapas. Si
 * ningún supervisor de la etapa tiene los avisos en el celular, le llega a
 * gerencia, que sabe a quién avisarle.
 * @returns {{ legajos: string[], title: string, body: string }[]}
 */
export function avisosDeEscaneo({ sinEscanear = [], empleados = [], puestos = [], ausentes = new Set(), conCelular = new Set() }) {
  const tiene = (p) => conCelular.has(String(p.legajo));
  const porLegajo = new Map();
  const sumar = (p, etapa, avisarA) => {
    const k = String(p.legajo);
    if (!porLegajo.has(k)) porLegajo.set(k, { etapas: [], avisarA: new Set() });
    porLegajo.get(k).etapas.push(etapa.nombre);
    for (const n of avisarA) porLegajo.get(k).avisarA.add(n);
  };
  for (const etapa of sinEscanear) {
    const jefes = supervisoresDe(etapa.codigo, empleados, puestos, ausentes);
    const con = jefes.filter(tiene);
    if (con.length) for (const p of con) sumar(p, etapa, []);
    else for (const g of empleados.filter((p) => p.rol === "gerencial" && !ausentes.has(p.id) && tiene(p))) sumar(g, etapa, jefes.map((j) => j.nombre));
  }
  return [...porLegajo].map(([legajo, { etapas, avisarA }]) => ({
    legajos: [legajo],
    title: `Hoy nadie escaneó en ${enLista(etapas)}`,
    body: `Ya es mediodía y no hay piezas escaneadas. Si están trabajando, recordales escanear.${avisarA.size ? ` ${enLista([...avisarA])} no ${avisarA.size === 1 ? "tiene" : "tienen"} los avisos en el celular: avisale vos.` : ""}`,
  }));
}
