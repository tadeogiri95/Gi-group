// app/lib/repartoAvisos.js — Reparto del día, parte 3 (pedido de Tadeo, 27/12):
// avisos mientras se arma el reparto en la reunión de Buenos Días y el texto
// para mandarlo por WhatsApp. Avisa si alguien está de vacaciones, si un
// vehículo no puede circular (arreglo "no circula" o papeles vencidos), si un
// vehículo o quien maneja ya tiene un viaje de Logística ese día, y si una
// obra del plan de instalación quedó sin nadie. No toca la base.
import { noCircula } from "./arreglosFlota";
import { avisosVehiculo } from "./flota";
import { vacacionesVigentes, rangoCorto } from "./vacacionesCargadas";
import { nombreInstalador } from "./planInstalacion";
import { nombreVehiculo, obrasDe, textoReparto } from "./repartoDia";
import { esDelReparto } from "./repartoViajes";

const enUso = (c) => c.personas.length > 0 || c.ots.length > 0;

/**
 * Lo que no circula de cada vehículo: arreglos "no circula" pendientes y
 * papeles vencidos a esa fecha. Map vehiculo_id → [texto].
 */
export function problemasVehiculos(vehiculos = [], { arreglos = [], papeles = [], fecha } = {}) {
  const m = new Map();
  for (const v of vehiculos || []) {
    const lista = [
      ...noCircula(arreglos).filter((a) => a.vehiculo_id === v.id).map((a) => `arreglo que no lo deja circular${a.descripcion ? `: ${a.descripcion}` : ""}`),
      ...avisosVehiculo(v, papeles, null, fecha).filter((a) => a.nivel === "vencido").map((a) => `${a.texto} vencido`),
    ];
    if (lista.length) m.set(v.id, lista);
  }
  return m;
}

/**
 * Los avisos del día. Cada uno { clave, nivel: "rojo" | "amarillo", texto,
 * cuadrilla } (cuadrilla = la tarjeta donde mostrarlo, o null si es general).
 * Los de un vehículo que nadie usa se marcan con libre: true (se muestran solo
 * en su tarjeta, para no elegirlo).
 */
export function avisosReparto(cuadrillas = [], {
  fecha, vacaciones = [], arreglos = [], papeles = [], viajes = [], planItems = [],
  gente = new Map(), vehiculos = [], proyectos = new Map(),
} = {}) {
  const avisos = [];
  const nombre = (id) => (gente.get(id) ? nombreInstalador(gente.get(id)) : "Una persona");
  const porId = new Map((vehiculos || []).map((v) => [v.id, v]));

  // Vacaciones aprobadas que caen ese día
  const deVacaciones = new Map();
  for (const s of vacacionesVigentes(vacaciones, { hoy: fecha })) {
    if (s.desde <= fecha && s.hasta >= fecha && !deVacaciones.has(s.empleado_id)) deVacaciones.set(s.empleado_id, s);
  }
  // Vehículos que no deberían salir
  const problemas = problemasVehiculos(vehiculos, { arreglos, papeles, fecha });
  // Viajes de Logística del mismo día (los cancelados no cuentan)
  // Los viajes que armó el mismo reparto (cambio 9) no son un choque
  const delDia = (viajes || []).filter((v) => v && v.fecha === fecha && v.estado !== "cancelado" && !esDelReparto(v));

  for (const c of cuadrillas) {
    for (const p of c.personas) {
      const s = deVacaciones.get(p);
      if (s) avisos.push({ clave: `vac-${p}`, nivel: "rojo", cuadrilla: c.clave, texto: `${nombre(p)} está de vacaciones (${rangoCorto(s.desde, s.hasta)})` });
    }
    if (c.vehiculo_id == null) continue;
    const v = porId.get(c.vehiculo_id);
    const libre = !enUso(c);
    for (const [i, t] of (problemas.get(c.vehiculo_id) || []).entries()) {
      avisos.push({ clave: `veh-${c.vehiculo_id}-${i}`, nivel: "rojo", cuadrilla: c.clave, libre, texto: `${nombreVehiculo(v)}: ${t}` });
    }
    for (const viaje of delDia.filter((x) => x.vehiculo_id === c.vehiculo_id)) {
      avisos.push({ clave: `viaje-v-${viaje.id}`, nivel: "amarillo", cuadrilla: c.clave, libre, texto: `${nombreVehiculo(v)} también tiene el viaje ${viaje.numero ? `N° ${viaje.numero} ` : ""}de Logística ese día` });
    }
  }
  // El que maneja un viaje de Logística y además va en el reparto
  const todas = new Map(cuadrillas.flatMap((c) => c.personas.map((p) => [p, c])));
  for (const viaje of delDia) {
    const c = viaje.chofer_id ? todas.get(viaje.chofer_id) : null;
    if (c && c.vehiculo_id !== viaje.vehiculo_id) {
      avisos.push({ clave: `viaje-c-${viaje.id}`, nivel: "amarillo", cuadrilla: c.clave, texto: `${nombre(viaje.chofer_id)} también maneja el viaje ${viaje.numero ? `N° ${viaje.numero} ` : ""}de Logística ese día` });
    }
  }
  // Obras del plan de instalación a las que no va nadie (si va alguien a una
  // de sus OT, la obra está atendida)
  const cubiertas = new Set(cuadrillas.filter((c) => c.personas.length).flatMap((c) => c.ots));
  const delPlan = [...new Set((planItems || []).filter((i) => i.fecha === fecha).flatMap((i) => (i.ots || []).map(String)))];
  for (const o of obrasDe(delPlan, proyectos).filter((x) => !x.ots.some((ot) => cubiertas.has(ot)))) {
    avisos.push({ clave: `obra-${o.clave}`, nivel: "amarillo", cuadrilla: null, texto: `La obra ${o.nombre} (OT ${o.ots.join(", ")}) está en el plan y no va nadie` });
  }
  return avisos;
}

/** El mensaje para el grupo de WhatsApp: título, una línea por vehículo y sus notas. */
export function mensajeWhatsapp(cuadrillas = [], { titulo = "", vehiculos = [], gente = new Map(), proyectos = new Map() } = {}) {
  const lineas = textoReparto(cuadrillas, { vehiculos, gente, proyectos }).split("\n").filter(Boolean);
  const usadas = cuadrillas.filter((c) => c.personas.length || c.ots.length);
  const conNotas = lineas.map((l, i) => {
    const nota = String(usadas[i]?.notas || "").trim();
    return nota ? `${l}\n   📝 ${nota}` : l;
  });
  return [`👷 *${titulo || "Reparto del día"}*`, "", ...(conNotas.length ? conNotas : ["Todavía no hay nadie asignado."])].join("\n");
}
