// app/lib/usoEquipo.js — 📱 Uso de Gypi: quién carga y quién no (auditoría
// 22/12, U1; /api/reportes/uso-equipo; Equipo → Uso de Gypi). Sin migración:
// se arma con lo que cada módulo ya guarda (quién y cuándo).
//
// Cada persona activa queda en un estado, por período (7 o 30 días):
//   carga  registró algo
//   mira   entró a Gypi pero no registró nada
//   nada   ni entró
// No cuenta lo que Gypi hace solo (salidas automáticas, importaciones) ni las
// vacaciones que gerencia le cargó a la persona.

export const PERIODOS = [7, 30];

export const TIPOS_USO = [
  { id: "fichar", icono: "🕐", label: "Fichar" },
  { id: "stock", icono: "📦", label: "Mover stock" },
  { id: "conteo", icono: "🔢", label: "Contar stock" },
  { id: "piezas", icono: "🔍", label: "Escanear piezas" },
  { id: "avance", icono: "📈", label: "Avance y tareas" },
  { id: "carga", icono: "🚚", label: "Carga y viajes" },
  { id: "vehiculos", icono: "🚗", label: "Control de vehículos" },
  { id: "obra", icono: "🏗️", label: "Reportes de obra" },
  { id: "compras", icono: "🛒", label: "Compras" },
  { id: "caja", icono: "💵", label: "Mi caja" },
  { id: "finanzas", icono: "💰", label: "Finanzas" },
  { id: "presupuestos", icono: "🧮", label: "Presupuestos" },
  { id: "permisos", icono: "📨", label: "Pedir permisos" },
  { id: "minutas", icono: "📝", label: "Minutas" },
  { id: "asistente", icono: "💬", label: "Asistente" },
];
export const tipoUso = (id) => TIPOS_USO.find((t) => t.id === id) || { id, icono: "•", label: id };

export const ESTADOS_USO = [
  { id: "nada", icono: "🔴", label: "No la usaron" },
  { id: "mira", icono: "🟡", label: "Entraron y no cargaron" },
  { id: "carga", icono: "🟢", label: "Cargaron" },
];

const MS_DIA = 24 * 60 * 60 * 1000;
const normal = (s) => String(s || "").trim().replace(/\s+/g, " ").toLowerCase();
const dia = (ts) => new Date(new Date(ts).getTime() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10); // hora argentina
const masNuevo = (a, b) => (!a ? b : !b ? a : new Date(b) > new Date(a) ? b : a);

/** Primer día del período: 7 días = hoy y los 6 anteriores. */
export function desdeDe(hoy, dias) {
  return new Date(new Date(`${hoy}T12:00:00Z`).getTime() - (dias - 1) * MS_DIA).toISOString().slice(0, 10);
}

/** Las vacaciones que carga gerencia nacen aprobadas y sin fecha de respuesta. */
export const pidioLaPersona = (s) => !(s.estado === "aprobado" && !s.resuelto_at);

/** De quién es cada nombre o legajo; si dos personas coinciden, de nadie. */
function indiceUnico(empleados, clave) {
  const m = new Map();
  for (const e of empleados) {
    const k = clave(e);
    if (k) m.set(k, m.has(k) ? null : e.id);
  }
  return m;
}

/**
 * @param {object} d
 * @param {string} d.hoy "2026-12-22"
 * @param {object[]} d.empleados activos: id, legajo, nombre, area, estado_activacion
 * @param {{tipo: string, at: string, empleado_id?: string, legajo?: any, nombre?: string}[]} d.eventos lo que registró cada uno
 * @param {{empleado_id: string, at: string}[]} d.entradas ingresos y renovaciones de sesión
 * @param {object[]} d.vacaciones aprobadas: empleado_id, legajo, fecha, fecha_hasta
 */
export function armarUso({ hoy, empleados = [], eventos = [], entradas = [], vacaciones = [] }) {
  const porId = new Map(empleados.map((e) => [e.id, e]));
  const porNombre = indiceUnico(empleados, (e) => normal(e.nombre));
  const porLegajo = indiceUnico(empleados, (e) => (e.legajo == null ? "" : String(e.legajo)));
  const quien = (x) => {
    if (x.empleado_id) return porId.has(x.empleado_id) ? x.empleado_id : null;
    if (x.legajo != null) return porLegajo.get(String(x.legajo)) || null;
    return porNombre.get(normal(x.nombre)) || null;
  };

  const ultimo = new Map();
  const anotar = (id, at) => ultimo.set(id, masNuevo(ultimo.get(id), at));
  for (const x of entradas) { const id = quien(x); if (id && x.at) anotar(id, x.at); }
  const suyos = new Map();
  for (const x of eventos) {
    const id = quien(x);
    if (!id || !x.at) continue;
    anotar(id, x.at);
    if (!suyos.has(id)) suyos.set(id, []);
    suyos.get(id).push({ tipo: x.tipo, dia: dia(x.at) });
  }
  const deVacaciones = new Set(vacaciones.filter((v) => v.fecha <= hoy && (v.fecha_hasta || v.fecha) >= hoy).map(quien).filter(Boolean));

  const periodos = {};
  for (const dias of PERIODOS) {
    const desde = desdeDe(hoy, dias);
    const totales = new Map();
    const personas = empleados.map((e) => {
      const cuenta = new Map();
      const diasCon = new Set();
      for (const x of suyos.get(e.id) || []) {
        if (x.dia < desde) continue;
        cuenta.set(x.tipo, (cuenta.get(x.tipo) || 0) + 1);
        diasCon.add(x.dia);
      }
      const hizo = [...cuenta].map(([tipo, n]) => ({ tipo, n })).sort((a, b) => b.n - a.n);
      for (const h of hizo) {
        const t = totales.get(h.tipo) || { tipo: h.tipo, n: 0, personas: 0 };
        totales.set(h.tipo, { ...t, n: t.n + h.n, personas: t.personas + 1 });
      }
      const ult = ultimo.get(e.id) || null;
      return {
        id: e.id,
        nombre: e.nombre,
        area: e.area || "Sin área",
        estado: hizo.length ? "carga" : ult && dia(ult) >= desde ? "mira" : "nada",
        ultimo: ult,
        dias: diasCon.size,
        hizo,
        ...(e.estado_activacion === "pendiente_activacion" ? { sin_activar: true } : {}),
        ...(deVacaciones.has(e.id) ? { vacaciones: true } : {}),
      };
    });
    periodos[dias] = {
      desde,
      personas,
      usos: TIPOS_USO.map((t) => totales.get(t.id) || { tipo: t.id, n: 0, personas: 0 }).sort((a, b) => b.personas - a.personas || b.n - a.n),
    };
  }
  return periodos;
}

/** "hoy", "ayer", "hace 5 días", "sin ingresos registrados". */
export function textoUltimo(ultimo, hoy) {
  if (!ultimo) return "sin ingresos registrados";
  const d = Math.round((new Date(`${hoy}T12:00:00Z`) - new Date(`${dia(ultimo)}T12:00:00Z`)) / MS_DIA);
  if (d <= 0) return "hoy";
  if (d === 1) return "ayer";
  return `hace ${d} días`;
}

/** Las personas de un estado, juntas por área (la de más gente primero). */
export function porArea(personas, estado) {
  const m = new Map();
  for (const p of personas) {
    if (!m.has(p.area)) m.set(p.area, { area: p.area, total: 0, personas: [] });
    const a = m.get(p.area);
    a.total++;
    if (p.estado === estado) a.personas.push(p);
  }
  const suma = (p) => p.hizo.reduce((s, h) => s + h.n, 0);
  return [...m.values()]
    .filter((a) => a.personas.length)
    .map((a) => ({ ...a, personas: [...a.personas].sort((x, y) => suma(y) - suma(x) || x.nombre.localeCompare(y.nombre)) }))
    .sort((a, b) => b.personas.length - a.personas.length || a.area.localeCompare(b.area));
}

/**
 * 📲 Avisos en el celular (auditoría 24/12, U5): quién tiene Gypi anotado en
 * el celular para recibir avisos y quién no.
 * @param {object[]} empleados activos: id, legajo, nombre, area, estado_activacion
 * @param {Set<string>} conCelular legajos (como texto) con algún celular anotado
 */
export function avisosCelular(empleados = [], conCelular = new Set()) {
  const sin = empleados
    .filter((e) => !conCelular.has(String(e.legajo)))
    .map((e) => ({
      id: e.id,
      legajo: e.legajo,
      nombre: e.nombre,
      area: e.area || "Sin área",
      ...(e.estado_activacion === "pendiente_activacion" ? { sin_activar: true } : {}),
    }))
    .sort((a, b) => a.area.localeCompare(b.area, "es") || String(a.nombre).localeCompare(String(b.nombre), "es"));
  return { total: empleados.length, con: empleados.length - sin.length, sin };
}

/** Lo que dice la hoja impresa debajo del código de cada persona. */
export const PASOS_CELULAR = "1) Abrí la cámara del celular y apuntá a este código. 2) Entrá con tu PIN (o tu contraseña). 3) Tocá \"Instalar Gypi\". 4) En el cartel de avisos tocá \"Activar\" y después \"Permitir\".";
