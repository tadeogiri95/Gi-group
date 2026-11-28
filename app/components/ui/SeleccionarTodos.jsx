"use client";
// app/components/ui/SeleccionarTodos.jsx — K2 de la auditoría del 28/11
// (pedido de Tadeo): en toda lista con casillas, dos botones iguales en toda
// la app para tildar o destildar de una vez lo que se ve (con el filtro y la
// búsqueda puestos). Cada casilla se sigue pudiendo tocar de a una.

export const TEXTO_TODO = "Seleccionar todo";
export const TEXTO_NADA = "Deseleccionar todo";

/**
 * total: cuántos renglones se ven (los que tildaría "Seleccionar todo").
 * elegidos: cuántos de esos están tildados.
 * onTodos / onNinguno: tildan o destildan lo que se ve.
 * etiqueta (opcional): de qué lista se trata, para el lector de pantalla.
 * disabled (opcional): mientras guarda o si la lista está cerrada.
 */
export default function SeleccionarTodos({ total = 0, elegidos = 0, onTodos, onNinguno, etiqueta, className = "", disabled = false }) {
  if (!total) return null;
  const todos = elegidos >= total;
  const btn = "min-h-[44px] px-2 bg-transparent border-none text-[13px] font-semibold cursor-pointer font-body disabled:opacity-40 disabled:cursor-default";
  return (
    <div role="group" aria-label={etiqueta ? `Elegir de ${etiqueta}` : "Elegir de la lista"} className={`flex flex-wrap items-center gap-x-1 ${className}`}>
      <button type="button" onClick={onTodos} disabled={disabled || todos} className={`${btn} text-gypi-amber-ink`}>☑ {TEXTO_TODO} ({total})</button>
      <button type="button" onClick={onNinguno} disabled={disabled || !elegidos} className={`${btn} text-gypi-dim`}>☐ {TEXTO_NADA}</button>
      {elegidos > 0 && !todos && <span className="text-[12px] text-gypi-dim">{elegidos} de {total}</span>}
    </div>
  );
}
