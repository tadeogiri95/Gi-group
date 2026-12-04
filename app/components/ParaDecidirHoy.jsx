'use client';
// app/components/ParaDecidirHoy.jsx — Tarjeta "🎯 Para decidir hoy" del
// Inicio de gerencia (auditoría 04/12, C3): permisos, OT atrasadas,
// faltantes de stock, Por acomodar (placas, cerrados, canto) y, para el
// Dueño, los pendientes de Finanzas. Cada renglón lleva a su pantalla. Si no
// hay nada, dice "Nada esperando" en una línea. Lo que la empresa no usa o
// el usuario no ve no se consulta.
import { useCallback, useEffect, useState } from "react";
import { apiFetch, sb } from "../lib/supabase";
import { conBoton, opcionesBoton } from "../lib/menuGestion";
import { tieneModulo } from "../lib/modulos";
import { itemsParaDecidir, contarPorAcomodar } from "../lib/paraDecidirHoy";

const TONO = {
  rojo: "border-gypi-red/40 bg-gypi-red/10 text-gypi-red-ink",
  ambar: "border-gypi-amber/40 bg-gypi-amber/10 text-gypi-amber-ink",
  normal: "border-gypi-border bg-gypi-surface text-gypi-text",
};

const leerJson = async (url) => {
  const r = await apiFetch(url);
  if (!r.ok) return null;
  return r.json().catch(() => null);
};

/** ¿Ve el usuario esa pantalla de Materiales (y la empresa tiene el módulo)? */
function veOpcion(boton, id, empresa, usuario) {
  const o = opcionesBoton(boton, empresa, usuario).find((x) => x.id === id);
  return !!o && tieneModulo(empresa, o.modulo);
}

export default function ParaDecidirHoy({ empresa, usuario, permisos = 0, atrasadas = null, goto, vuelta = 0 }) {
  const [datos, setDatos] = useState(null);

  const cargar = useCallback(async () => {
    const ve = (id) => veOpcion("inventario", id, empresa, usuario);
    const dueno = usuario?.rol === "gerencial" && conBoton("finanzas", empresa, usuario);
    const [placas, cerrados, canto, faltantes, fin] = await Promise.all([
      ve("placas-por-asignar") ? leerJson("/api/stock/placas").catch(() => null) : null,
      ve("cerrado-sin-consumo") ? leerJson("/api/stock/cerrados").catch(() => null) : null,
      ve("canto-usado") ? leerJson("/api/stock/canto").catch(() => null) : null,
      ve("stock") ? sb.get("articulos_stock?activo=eq.true&disponible=lt.0&select=sku&limit=1000").catch(() => null) : null,
      dueno ? leerJson("/api/finanzas/inicio").catch(() => null) : null,
    ]);
    setDatos({
      ...contarPorAcomodar({ placas, cerrados, canto }),
      faltantes: Array.isArray(faltantes) ? faltantes.length : null,
      finanzas: Array.isArray(fin?.pendientes) ? fin.pendientes : [],
    });
  }, [empresa, usuario]);

  useEffect(() => { cargar(); }, [cargar, vuelta]);

  const items = itemsParaDecidir({ permisos, atrasadas, ...(datos || {}) });

  return (
    <section aria-label="Para decidir hoy" className="card-hover g-card mb-4">
      <div className="flex justify-between items-center mb-2">
        <h3 className="m-0 font-heading text-[15px] font-bold text-gypi-text">🎯 Para decidir hoy</h3>
        {datos && <span className="text-[12px] font-bold text-gypi-dim">{items.length ? `${items.length} ${items.length === 1 ? "tema" : "temas"}` : ""}</span>}
      </div>
      {!datos && !items.length ? (
        <div className="text-[13px] text-gypi-dim">Revisando pendientes…</div>
      ) : !items.length ? (
        <div className="text-[13px] text-gypi-dim">✅ Nada esperando una decisión.</div>
      ) : (
        <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
          {items.map((it) => (
            <li key={it.id}>
              <button type="button" onClick={() => goto?.(it.ir)}
                className={`w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 rounded-xl border cursor-pointer text-left ${TONO[it.tono] || TONO.normal}`}>
                <span aria-hidden="true" className="text-[18px]">{it.icono}</span>
                <span className="flex-1 min-w-0 text-[14px] font-semibold leading-snug">{it.texto}</span>
                <span aria-hidden="true" className="text-[16px]">›</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
