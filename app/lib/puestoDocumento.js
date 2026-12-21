// app/lib/puestoDocumento.js — La ficha del puesto para imprimir o guardar en
// PDF (parte 4 de Puestos de trabajo, 21/12): misión, a quién reporta, quién
// le reporta, tareas, requisitos, competencias, seguridad e inducción, con la
// misma cabecera y pie que los demás documentos (identidadDocumento.js).
// También el manual con todos los puestos (uno por hoja) y el organigrama.
import { cabeceraDocumento, cssIdentidad, empresaDocumento, pieDocumento } from "./identidadDocumento";
import { LISTAS_PUESTO, organigrama, textoNivel, textoOcupacion } from "./puestosTrabajo";

const ESCAPES = new Map([["&", "&amp;"], ["<", "&lt;"], [">", "&gt;"], ['"', "&quot;"], ["'", "&#39;"]]);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESCAPES.get(c));
const items = (v) => (Array.isArray(v) ? v : String(v || "").split("\n")).map((x) => String(x).trim()).filter(Boolean);
const fechaHoy = (hoy = new Date()) => hoy.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });

const CSS = `
  .hoja { padding: 22px 26px; max-width: 820px; margin: 0 auto; }
  .hoja + .hoja { page-break-before: always; break-before: page; }
  .datos { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 18px; margin-bottom: 12px; }
  .datos div { border-bottom: 1px solid #e5e7eb; padding: 4px 0; }
  .datos span { display: block; color: #6b7280; font-size: 9.5px; text-transform: uppercase; letter-spacing: .4px; }
  .mision { background: #f3f4f6; border-left: 4px solid var(--marca); padding: 8px 12px; margin-bottom: 12px; font-size: 12px; }
  h2 { font-size: 12px; color: var(--marca); text-transform: uppercase; letter-spacing: .4px; margin: 12px 0 4px; }
  ul { margin: 0; padding-left: 18px; line-height: 1.55; }
  .vacio { color: #9ca3af; }
  .firmas { display: flex; gap: 40px; margin-top: 34px; }
  .firmas div { flex: 1; border-top: 1px solid #9ca3af; padding-top: 4px; text-align: center; color: #6b7280; font-size: 10px; }
  .org ul { list-style: none; padding-left: 18px; border-left: 1px dashed #d1d5db; }
  .org > ul { border-left: 0; padding-left: 0; }
  .org li { margin: 5px 0; }
  .caja { display: inline-block; border: 1px solid #d1d5db; border-left: 4px solid var(--marca); border-radius: 4px; padding: 4px 8px; }
  .caja b { font-size: 11.5px; }
  .falta { color: #b91c1c; }
  @media print { .hoja { padding: 0; } }`;

/** Lo que la ficha necesita saber del catálogo (nombres por id). */
function contexto(cat = {}, { etapas = [], maquinas = [], empleados = [] } = {}) {
  const porId = (l) => new Map((l || []).map((x) => [x.id, x]));
  return {
    areas: porId(cat.areas), niveles: porId(cat.niveles), puestos: porId(cat.puestos),
    todos: cat.puestos || [], etapas, maquinas: porId(maquinas), empleados,
  };
}

function cuerpoFicha(p, ctx) {
  const area = ctx.areas.get(p.area_id);
  const nivel = ctx.niveles.get(p.nivel_id);
  const jefe = ctx.puestos.get(p.reporta_a);
  const aCargo = ctx.todos.filter((x) => x.reporta_a === p.id && x.activo !== false).map((x) => x.nombre).sort((a, b) => a.localeCompare(b, "es"));
  const etapa = p.etapa_codigo ? ctx.etapas.find((e) => String(e.codigo) === String(p.etapa_codigo)) : null;
  const maquina = ctx.maquinas.get(p.maquina_id);
  const gente = ctx.empleados.filter((e) => e.puesto_id === p.id && e.activo !== false).map((e) => e.nombre);
  const dato = (t, v) => `<div><span>${esc(t)}</span>${v ? esc(v) : '<i class="vacio">—</i>'}</div>`;
  const datos = [
    dato("Área", area ? area.nombre : ""),
    dato("Nivel", nivel ? textoNivel(nivel) : ""),
    dato("Reporta a", jefe ? jefe.nombre : "Nadie (es la cabeza)"),
    dato("Le reportan", aCargo.join(", ")),
  ];
  if (etapa || p.etapa_codigo) datos.push(dato("Etapa de la planta", etapa ? etapa.nombre : String(p.etapa_codigo)));
  if (maquina) datos.push(dato("Máquina", [maquina.codigo, maquina.nombre].filter(Boolean).join(" · ")));
  datos.push(dato("Dotación", p.dotacion ? `${p.dotacion} ${Number(p.dotacion) === 1 ? "lugar" : "lugares"}${ctx.empleados.length ? ` (hoy ${gente.length})` : ""}` : ""));
  if (gente.length) datos.push(dato("Lo ocupan", gente.join(", ")));
  const listas = LISTAS_PUESTO.map(({ campo, nombre }) => {
    const l = items(p[campo]);
    return `<h2>${esc(nombre)}</h2>${l.length ? `<ul>${l.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : '<p class="vacio">Sin cargar.</p>'}`;
  }).join("");
  return `<div class="datos">${datos.join("")}</div>
  ${p.mision ? `<div class="mision"><b>Misión:</b> ${esc(p.mision)}</div>` : ""}
  ${listas}
  <div class="firmas"><div>Ocupante del puesto</div><div>Responsable del área</div><div>Recursos Humanos</div></div>`;
}

function documento(emp, titulo, hojas) {
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(titulo)}</title>
<style>${cssIdentidad(emp)}${CSS}</style></head><body>${hojas.join("")}</body></html>`;
}

/**
 * La ficha de un puesto, lista para imprimir.
 * @param {any} puesto
 * @param {{ cat?: any, empresa?: any, etapas?: any[], maquinas?: any[], empleados?: any[], hoy?: Date }} [o]
 */
export function htmlFichaPuesto(puesto, { cat = {}, empresa = null, etapas = [], maquinas = [], empleados = [], hoy = new Date() } = {}) {
  const emp = empresaDocumento(empresa);
  const ctx = contexto({ ...cat, puestos: cat.puestos?.length ? cat.puestos : [puesto] }, { etapas, maquinas, empleados });
  const hoja = `<div class="hoja">${cabeceraDocumento(emp, { titulo: "Descripción de puesto", numero: puesto.nombre, lineas: [`Fecha: ${fechaHoy(hoy)}`] })}
  ${cuerpoFicha(puesto, ctx)}${pieDocumento(emp, `Puesto: ${puesto.nombre}`)}</div>`;
  return documento(emp, `Puesto ${puesto.nombre}`, [hoja]);
}

function ramaHtml(nodos) {
  if (!nodos.length) return "";
  return `<ul>${nodos.map((n) => {
    const faltan = n.faltan ? ` <span class="falta">· faltan ${n.faltan}</span>` : "";
    const gente = n.personas.length ? `<div class="doc-gris">${esc(n.personas.map((e) => e.nombre).join(", "))}</div>` : "";
    return `<li><div class="caja"><b>${esc(n.puesto.nombre)}</b> <span class="doc-gris">${esc([n.puesto.area?.nombre, textoOcupacion(n)].filter(Boolean).join(" · "))}</span>${faltan}${gente}</div>${ramaHtml(n.hijos)}</li>`;
  }).join("")}</ul>`;
}

/** Solo el organigrama, en una hoja. */
export function htmlOrganigrama({ cat = {}, empresa = null, empleados = [], hoy = new Date() } = {}) {
  const emp = empresaDocumento(empresa);
  const arbol = organigrama(cat, empleados);
  const hoja = `<div class="hoja">${cabeceraDocumento(emp, { titulo: "Organigrama", lineas: [`Fecha: ${fechaHoy(hoy)}`] })}
  <div class="org">${arbol.length ? ramaHtml(arbol) : '<p class="vacio">Todavía no hay puestos.</p>'}</div>${pieDocumento(emp, "Organigrama")}</div>`;
  return documento(emp, "Organigrama", [hoja]);
}

/**
 * El manual de puestos: el organigrama y después una hoja por puesto activo,
 * en el orden del organigrama (de arriba hacia abajo).
 */
export function htmlManualPuestos({ cat = {}, empresa = null, etapas = [], maquinas = [], empleados = [], hoy = new Date() } = {}) {
  const emp = empresaDocumento(empresa);
  const ctx = contexto(cat, { etapas, maquinas, empleados });
  const arbol = organigrama(cat, empleados);
  const enOrden = [];
  const recorrer = (ns) => ns.forEach((n) => { enOrden.push(n.puesto); recorrer(n.hijos); });
  recorrer(arbol);
  const portada = `<div class="hoja">${cabeceraDocumento(emp, { titulo: "Manual de puestos", lineas: [`Fecha: ${fechaHoy(hoy)}`, `${enOrden.length} ${enOrden.length === 1 ? "puesto" : "puestos"}`] })}
  <h2>Organigrama</h2><div class="org">${arbol.length ? ramaHtml(arbol) : '<p class="vacio">Todavía no hay puestos.</p>'}</div>${pieDocumento(emp, "Manual de puestos")}</div>`;
  const fichas = enOrden.map((p) => `<div class="hoja">${cabeceraDocumento(emp, { titulo: "Descripción de puesto", numero: p.nombre })}
  ${cuerpoFicha(ctx.puestos.get(p.id) || p, ctx)}${pieDocumento(emp, `Puesto: ${p.nombre}`)}</div>`);
  return documento(emp, "Manual de puestos", [portada, ...fichas]);
}

/** Abre el documento en una ventana nueva y pide imprimir (o guardar en PDF). */
export function imprimirHtml(html) {
  const ventana = window.open("", "_blank");
  if (!ventana) throw new Error("El navegador bloqueó la ventana. Permití las ventanas emergentes e intentá de nuevo.");
  ventana.document.write(html);
  ventana.document.close();
  ventana.focus();
  setTimeout(() => ventana.print(), 500);
}
