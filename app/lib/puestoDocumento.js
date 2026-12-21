// app/lib/puestoDocumento.js — La ficha del puesto para imprimir o guardar en
// PDF (parte 4 de Puestos de trabajo, 21/12): misión, a quién reporta, quién
// le reporta, tareas, requisitos, competencias, seguridad e inducción, con la
// misma cabecera y pie que los demás documentos (identidadDocumento.js).
// También el manual con todos los puestos (uno por hoja) y el organigrama.
import { cabeceraDocumento, cssIdentidad, empresaDocumento, pieDocumento } from "./identidadDocumento";
import { dibujarOrganigrama, escalaPara } from "./organigramaDibujo";
import { LISTAS_PUESTO, nombreEnPuesto, organigrama, textoNivel, textoOcupacion } from "./puestosTrabajo";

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
  /* Nombre del puesto bien visible arriba de cada ficha (Tadeo, 21/12: en la
     cabecera chica pasaba desapercibido) */
  .puesto-tit { border-left: 6px solid var(--marca); background: #f3f4f6; border-radius: 4px; padding: 10px 14px; margin: 0 0 14px; }
  .puesto-tit span { display: block; color: #6b7280; font-size: 10px; text-transform: uppercase; letter-spacing: .6px; }
  .puesto-tit b { display: block; font-size: 26px; line-height: 1.15; color: var(--marca); }
  .puesto-tit em { display: block; font-style: normal; color: #374151; font-size: 12px; margin-top: 3px; }
  .mision { background: #f3f4f6; border-left: 4px solid var(--marca); padding: 8px 12px; margin-bottom: 12px; font-size: 12px; }
  h2 { font-size: 12px; color: var(--marca); text-transform: uppercase; letter-spacing: .4px; margin: 12px 0 4px; }
  ul { margin: 0; padding-left: 18px; line-height: 1.55; }
  .vacio { color: #9ca3af; }
  .firmas { display: flex; gap: 40px; margin-top: 34px; }
  .firmas div { flex: 1; border-top: 1px solid #9ca3af; padding-top: 4px; text-align: center; color: #6b7280; font-size: 10px; }
  .falta { color: #b91c1c; }
  /* Organigrama clásico (Tadeo, 21/12): cajas de arriba hacia abajo, cada
     puesto en la fila de su nivel, hoja apaisada y un color por área. Las
     posiciones salen de organigramaDibujo.js y todo se achica para entrar. */
  .hoja[data-org] { max-width: none; }
  .lienzo { margin: 4px auto 0; overflow: hidden; break-inside: avoid; }
  .dibujo { position: relative; transform-origin: 0 0; }
  .dibujo svg { position: absolute; left: 0; top: 0; overflow: visible; }
  .dibujo path { fill: none; stroke: #94a3b8; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .nodo { position: absolute; width: 150px; height: 80px; overflow: hidden; border-radius: 10px; padding: 6px 9px 6px;
    background: color-mix(in srgb, var(--c) 7%, #fff); border: 1px solid color-mix(in srgb, var(--c) 30%, #fff); border-top: 4px solid var(--c);
    box-shadow: 0 1px 2px rgba(15, 23, 42, .08), 0 4px 10px rgba(15, 23, 42, .05); }
  .nodo .cab { display: flex; align-items: center; gap: 3px; margin-bottom: 2px; min-height: 12px; }
  .nodo .niv { flex: 0 1 auto; min-width: 0; font-size: 8px; font-weight: 700; letter-spacing: .5px; text-transform: uppercase; color: #fff; background: var(--c); border-radius: 999px; padding: 1px 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .nodo b { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 11.5px; line-height: 1.2; color: #0f172a; }
  .nodo .gente { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 9.5px; line-height: 1.3; color: #334155; margin-top: 2px; }
  .nodo .vac { font-size: 9.5px; color: #94a3b8; font-style: italic; margin-top: 2px; }
  .nodo .pie { margin-left: auto; flex: 0 0 auto; display: flex; gap: 3px; }
  .nodo .pie span { font-size: 8px; white-space: nowrap; border-radius: 999px; padding: 1px 5px; background: #fff; border: 1px solid #e2e8f0; color: #475569; }
  .nodo .pie .falta { border-color: #fecaca; background: #fef2f2; color: #b91c1c; font-weight: 700; }
  .nodo .cubre { font-size: 8.5px; color: #64748b; margin-top: 1px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .leyenda { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px 14px; margin-top: 10px; font-size: 9.5px; color: #475569; }
  .leyenda i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; background: var(--c); margin-right: 4px; vertical-align: -1px; }
  /* Un color por área (en el orden de las áreas), moderno y que se distinga impreso */
  .c0 { --c: #2563eb; } .c1 { --c: #059669; } .c2 { --c: #d97706; } .c3 { --c: #7c3aed; } .c4 { --c: #db2777; }
  .c5 { --c: #0891b2; } .c6 { --c: #65a30d; } .c7 { --c: #dc2626; } .c8 { --c: #4f46e5; } .c9 { --c: #0d9488; }
  .csin { --c: #64748b; }
  @media print { .hoja { padding: 0; } }`;

const CANT_COLORES = 10;
const SIN_AREA = "csin";

/** La clase de color de cada área (c0…c9), en el orden de las áreas. */
function coloresDeAreas(areas = []) {
  const orden = [...areas].sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99) || String(a.nombre).localeCompare(String(b.nombre), "es"));
  return new Map(orden.map((a, i) => [a.id, `c${i % CANT_COLORES}`]));
}

// Lo que entra del dibujo en la hoja apaisada (px a 96 ppp, menos márgenes,
// cabecera, leyenda y pie)
const LUGAR = { A4: { ancho: 1040, alto: 520 }, A3: { ancho: 1500, alto: 850 }, portada: { ancho: 1040, alto: 470 } };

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
  // Como el organigrama: sin etapa, el 2° y el 3° también lo ocupan; con etapa, lo cubren
  const deOficina = p.etapa_codigo == null || p.etapa_codigo === "";
  const deSegundo = (e) => e.puesto_id !== p.id && (e.puesto_2_id === p.id || e.puesto_3_id === p.id);
  const activos = ctx.empleados.filter((e) => e.activo !== false).sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), "es"));
  const gente = activos.filter((e) => e.puesto_id === p.id || (deOficina && deSegundo(e))).map((e) => nombreEnPuesto(e, p.id));
  const cubren = deOficina ? [] : activos.filter(deSegundo).map((e) => nombreEnPuesto(e, p.id));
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
  if (cubren.length) datos.push(dato("Lo cubren si hace falta", cubren.join(", ")));
  const listas = LISTAS_PUESTO.map(({ campo, nombre }) => {
    const l = items(p[campo]);
    return `<h2>${esc(nombre)}</h2>${l.length ? `<ul>${l.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : '<p class="vacio">Sin cargar.</p>'}`;
  }).join("");
  const sub = [area?.nombre, nivel?.nombre].filter(Boolean).join(" · ");
  return `<div class="puesto-tit"><span>Puesto</span><b>${esc(p.nombre)}</b>${sub ? `<em>${esc(sub)}</em>` : ""}</div>
  <div class="datos">${datos.join("")}</div>
  ${p.mision ? `<div class="mision"><b>Misión:</b> ${esc(p.mision)}</div>` : ""}
  ${listas}
  <div class="firmas"><div>Ocupante del puesto</div><div>Responsable del área</div><div>Recursos Humanos</div></div>`;
}

function documento(emp, titulo, hojas, css = "") {
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(titulo)}</title>
<style>${cssIdentidad(emp)}${CSS}${css}</style></head><body>${hojas.join("")}</body></html>`;
}

/**
 * La ficha de un puesto, lista para imprimir.
 * @param {any} puesto
 * @param {{ cat?: any, empresa?: any, etapas?: any[], maquinas?: any[], empleados?: any[], hoy?: Date }} [o]
 */
export function htmlFichaPuesto(puesto, { cat = {}, empresa = null, etapas = [], maquinas = [], empleados = [], hoy = new Date() } = {}) {
  const emp = empresaDocumento(empresa);
  const ctx = contexto({ ...cat, puestos: cat.puestos?.length ? cat.puestos : [puesto] }, { etapas, maquinas, empleados });
  const hoja = `<div class="hoja">${cabeceraDocumento(emp, { titulo: "Descripción de puesto", lineas: [`Fecha: ${fechaHoy(hoy)}`] })}
  ${cuerpoFicha(puesto, ctx)}${pieDocumento(emp, `Puesto: ${puesto.nombre}`)}</div>`;
  return documento(emp, `Puesto ${puesto.nombre}`, [hoja]);
}

function nodoHtml({ nodo: n, x, y }, colores) {
  // El área va en el color (y en la leyenda)
  const c = colores.get(n.puesto.area_id) || SIN_AREA;
  const gente = n.personas.length
    ? `<div class="gente">${esc(n.personas.map((e) => nombreEnPuesto(e, n.puesto.id)).join(", "))}</div>`
    : '<div class="vac">Sin ocupar</div>';
  const pie = [
    Number(n.puesto.dotacion) ? `<span>${esc(textoOcupacion(n))}</span>` : "",
    n.faltan ? `<span class="falta">${n.faltan === 1 ? "falta 1" : `faltan ${n.faltan}`}</span>` : "",
  ].join("");
  const cubre = n.cubren?.length ? `<div class="cubre">Lo cubren: ${esc(n.cubren.map((e) => nombreEnPuesto(e, n.puesto.id)).join(", "))}</div>` : "";
  const cab = (n.puesto.nivel ? `<span class="niv">${esc(n.puesto.nivel.nombre)}</span>` : "") + (pie ? `<span class="pie">${pie}</span>` : "");
  return `<div class="nodo ${c}" style="left:${Math.round(x)}px;top:${Math.round(y)}px">${cab ? `<div class="cab">${cab}</div>` : ""}<b>${esc(n.puesto.nombre)}</b>${gente}${cubre}</div>`;
}

/** El organigrama clásico (cajas y líneas) con la leyenda de colores por área. */
function organigramaHtml(cat, arbol, hoja = "A4") {
  if (!arbol.length) return '<p class="vacio">Todavía no hay puestos.</p>';
  const colores = coloresDeAreas(cat.areas || []);
  const usadas = new Set();
  const recorrer = (ns) => ns.forEach((n) => { usadas.add(n.puesto.area_id || null); recorrer(n.hijos); });
  recorrer(arbol);
  const areas = (cat.areas || []).filter((a) => usadas.has(a.id)).sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99));
  const leyenda = [...areas.map((a) => `<span><i class="${colores.get(a.id)}"></i>${esc(a.nombre)}</span>`),
    ...(usadas.has(null) ? [`<span><i class="${SIN_AREA}"></i>Sin área</span>`] : [])].join("");
  const d = dibujarOrganigrama(arbol);
  const lugar = LUGAR[hoja] || LUGAR.A4;
  const k = escalaPara(d, lugar.ancho, lugar.alto);
  const svg = `<svg width="${d.ancho}" height="${d.alto}" viewBox="0 0 ${d.ancho} ${d.alto}" aria-hidden="true">${d.lineas.map((l) => `<path d="${l}"/>`).join("")}</svg>`;
  return `<div class="lienzo" style="width:${Math.ceil(d.ancho * k)}px;height:${Math.ceil(d.alto * k)}px"><div class="dibujo" style="width:${d.ancho}px;height:${d.alto}px;transform:scale(${k.toFixed(4)})">${svg}${d.cajas.map((c) => nodoHtml(c, colores)).join("")}</div></div>${leyenda ? `<div class="leyenda">${leyenda}</div>` : ""}`;
}

/** Solo el organigrama, en una hoja. */
export function htmlOrganigrama({ cat = {}, empresa = null, empleados = [], hoy = new Date(), hoja = "A4" } = {}) {
  const emp = empresaDocumento(empresa);
  const arbol = organigrama(cat, empleados);
  const tam = hoja === "A3" ? "A3" : "A4";
  const html = `<div class="hoja" data-org="${tam}">${cabeceraDocumento(emp, { titulo: "Organigrama", lineas: [`Fecha: ${fechaHoy(hoy)}`] })}
  ${organigramaHtml(cat, arbol, tam)}${pieDocumento(emp, "Organigrama")}</div>`;
  // Toda la hoja apaisada (Chrome arma el ancho con la hoja de base)
  return documento(emp, "Organigrama", [html], `@page { size: ${tam} landscape; margin: 8mm; }`);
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
  const portada = `<div class="hoja" data-org="A4">${cabeceraDocumento(emp, { titulo: "Manual de puestos", lineas: [`Fecha: ${fechaHoy(hoy)}`, `${enOrden.length} ${enOrden.length === 1 ? "puesto" : "puestos"}`] })}
  <h2>Organigrama</h2>${organigramaHtml(cat, arbol, "portada")}${pieDocumento(emp, "Manual de puestos")}</div>`;
  const fichas = enOrden.map((p) => `<div class="hoja">${cabeceraDocumento(emp, { titulo: "Descripción de puesto" })}
  ${cuerpoFicha(ctx.puestos.get(p.id) || p, ctx)}${pieDocumento(emp, `Puesto: ${p.nombre}`)}</div>`);
  // La portada con el organigrama va apaisada (Tadeo, 21/12) y las fichas
  // verticales: una hoja con nombre propio, con la base A4 vertical declarada
  // (sin la base, Chrome arma el ancho como carta y achica todo)
  return documento(emp, "Manual de puestos", [portada, ...fichas],
    "@page { size: A4 portrait; margin: 12mm; } @page apaisada { size: A4 landscape; margin: 8mm; } .hoja[data-org] { page: apaisada; }");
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
