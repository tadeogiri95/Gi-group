'use client';
// app/components/BuscadorGeneral.jsx — Buscador general (auditoría 04/12, C2).
// Una ventana con un solo campo: OT (número, cliente u obra), artículo (código
// o nombre), proveedor, persona o pantalla del menú. En la PC se abre con
// Ctrl+K o "/"; en el celular con la 🔍 del Inicio y de cada pantalla.
// ↓ ↑ marcan, Enter abre, Escape cierra.
import { useEffect, useMemo, useRef, useState } from "react";
import Modal from "./ui/Modal";
import { sbGetAll } from "../lib/supabase";
import { useOts } from "../hooks/useOts";
import { useTecladoLista, CLASE_MARCADA } from "../hooks/useTecladoLista";
import { resultadosBusqueda, pantallasDelMenu } from "../lib/buscadorGeneral";
import { gruposMenu } from "./nav/MenuLateral";
import { seccionesMas } from "../lib/menuGestion";
import { moduloApagado } from "../lib/modulos";

// Se leen una vez cada 5 minutos y se comparten entre aperturas
const VIGENCIA_MS = 5 * 60 * 1000;
const cache = new Map();
function leerLista(clave, path, maxFilas) {
  const c = cache.get(clave);
  if (c && Date.now() - c.en < VIGENCIA_MS) return c.promesa;
  const promesa = sbGetAll(path, { maxFilas }).then(({ data }) => (Array.isArray(data) ? data : [])).catch(() => { cache.delete(clave); return []; });
  cache.set(clave, { en: Date.now(), promesa });
  return promesa;
}
/** Para los tests: olvida lo leído. */
export function olvidarBuscador() { cache.clear(); }

export default function BuscadorGeneral({ open, onClose, onElegir, empresa, usuario, empleados = [] }) {
  const [texto, setTexto] = useState("");
  const [articulos, setArticulos] = useState([]);
  const [proveedores, setProveedores] = useState([]);
  const inputRef = useRef(null);
  const porOt = useOts(open);

  useEffect(() => {
    if (!open) return;
    let vivo = true;
    setTexto("");
    leerLista("articulos", "articulos_stock?activo=eq.true&select=sku,nombre,unidad&order=sku.asc", 20000).then((d) => { if (vivo) setArticulos(d); });
    leerLista("proveedores", "proveedores?activo=eq.true&select=id,nombre,cuit&order=nombre.asc", 5000).then((d) => { if (vivo) setProveedores(d); });
    const t = setTimeout(() => inputRef.current?.focus(), 30);
    return () => { vivo = false; clearTimeout(t); };
  }, [open]);

  const pantallas = useMemo(
    () => pantallasDelMenu(gruposMenu(empresa, usuario, 0, "finanzas"), seccionesMas({ empresa, usuario })),
    [empresa, usuario],
  );
  // Sin fichaje la persona abre su ficha en Equipo, no su historial de fichadas (N14)
  const sinFichaje = moduloApagado(empresa, "fichaje");
  const ots = useMemo(() => [...porOt.values()], [porOt]);
  const grupos = useMemo(
    () => resultadosBusqueda(texto, { ots, articulos, proveedores, empleados, pantallas, sinFichaje }),
    [texto, ots, articulos, proveedores, empleados, pantallas, sinFichaje],
  );
  const planos = useMemo(() => grupos.flatMap((g) => g.items), [grupos]);
  const elegir = (r) => { onClose?.(); onElegir?.(r); };
  const teclado = useTecladoLista(planos, elegir, () => setTexto(""));

  // Lugar de cada resultado en la lista entera (para las flechas)
  const inicios = grupos.map((_, gi) => grupos.slice(0, gi).reduce((n, g) => n + g.items.length, 0));

  if (!open) return null;
  return (
    <Modal open onClose={onClose} title="🔍 Buscar en Gypi">
      <div className="p-4 text-gypi-text">
        <input
          ref={inputRef}
          type="search"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={teclado.onKeyDown}
          aria-label="Buscar OT, artículo, proveedor, persona o pantalla"
          placeholder="OT, artículo, proveedor, persona o pantalla…"
          className="w-full min-h-[48px] px-3.5 rounded-xl border border-gypi-border bg-gypi-surface text-[16px] text-gypi-text outline-none focus:border-gypi-amber"
        />
        <div className="mt-3 max-h-[60vh] overflow-y-auto" aria-live="polite">
          {!texto.trim() && (
            <div className="text-[13px] text-gypi-dim">Escribí un número de OT, un cliente, un código o nombre de artículo, un proveedor, una persona o el nombre de una pantalla.</div>
          )}
          {texto.trim() && !grupos.length && (
            <div className="text-[14px] text-gypi-dim">No encontré nada con “{texto.trim()}”.</div>
          )}
          {grupos.map((g, gi) => (
            <div key={g.titulo} className="mb-3">
              <div className="g-overline text-gypi-dim mb-1">{g.titulo}</div>
              {g.items.map((r, k) => {
                const i = inicios[gi] + k;
                const marcada = i === teclado.activa;
                return (
                  <button key={r.id} type="button" onClick={() => elegir(r)} {...teclado.props(i)}
                    className={`w-full min-h-[48px] flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg border-none cursor-pointer text-left bg-transparent ${marcada ? CLASE_MARCADA : ""}`}>
                    <span aria-hidden="true" className="w-6 text-center text-[18px]">{r.icono}</span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[15px] font-semibold text-gypi-text truncate">{r.titulo}</span>
                      {r.detalle && <span className="block text-[12px] text-gypi-dim truncate">{r.detalle}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="solo-pc mt-1 text-[12px] text-gypi-dim">↓ ↑ para elegir · Enter abre · Esc cierra · Ctrl+K lo abre desde cualquier pantalla</div>
      </div>
    </Modal>
  );
}
