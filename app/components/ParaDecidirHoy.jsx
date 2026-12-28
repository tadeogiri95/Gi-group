'use client';
// app/components/ParaDecidirHoy.jsx — Tarjeta "🎯 Para decidir hoy" del
// Inicio de gerencia (auditoría 04/12, C3): permisos, OT atrasadas,
// faltantes de stock, Por acomodar (placas, cerrados, canto) y, para el
// Dueño, los pendientes de Finanzas. Desde K2 (07/12, bandeja única de
// aprobaciones) también las piezas no conformes, los
// remitos con foto para revisar y los pedidos esperando orden de compra. Cada renglón lleva a su pantalla. Si no
// hay nada, dice "Nada esperando" en una línea. Lo que la empresa no usa o
// el usuario no ve no se consulta.
import { useCallback, useEffect, useState } from "react";
import { apiFetch, sb } from "../lib/supabase";
import { conBoton, opcionesBoton } from "../lib/menuGestion";
import { moduloApagado, tieneModulo } from "../lib/modulos";
import { itemsParaDecidir, contarPorAcomodar } from "../lib/paraDecidirHoy";
// 26/12 (Tadeo): el toque abre la pantalla ya filtrada en lo que hay que corregir
import { pedirFiltro } from "../lib/filtroPendiente";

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

const esOficina = (u) => u?.rol === "gerencial" || u?.rol === "administrativo";

/** ¿Ve el usuario esa pantalla (y la empresa tiene el módulo)? */
function veOpcion(boton, id, empresa, usuario) {
  const o = opcionesBoton(boton, empresa, usuario).find((x) => x.id === id);
  return !!o && tieneModulo(empresa, o.modulo);
}

/**
 * 28/12 (cambio 10): vive en la campana del Inicio. onCantidad avisa cuántos
 * temas hay (el número de la campana); pedidoFinanzas, si viene, es la lectura
 * de /api/finanzas/inicio ya hecha por el Inicio (la comparte con 💰 Finanzas).
 */
export default function ParaDecidirHoy({ empresa, usuario, permisos = 0, atrasadas = null, goto, vuelta = 0, onCantidad, pedidoFinanzas = null }) {
  const [datos, setDatos] = useState(null);

  const cargar = useCallback(async () => {
    const ve = (id) => veOpcion("inventario", id, empresa, usuario);
    const dueno = usuario?.rol === "gerencial" && conBoton("finanzas", empresa, usuario);
    const veProd = (id) => veOpcion("proyectos", id, empresa, usuario);
    const contar = (q) => sb.get(q).then((r) => (Array.isArray(r) ? r.length : null)).catch(() => null);
    const [placas, cerrados, canto, faltantes, fin, noConformes, remitos, pedidos, negativos, salud, ingresosPlanilla] = await Promise.all([
      ve("placas-por-asignar") ? leerJson("/api/stock/placas").catch(() => null) : null,
      ve("cerrado-sin-consumo") ? leerJson("/api/stock/cerrados").catch(() => null) : null,
      ve("canto-usado") ? leerJson("/api/stock/canto").catch(() => null) : null,
      ve("stock") ? sb.get("articulos_stock?activo=eq.true&disponible=lt.0&select=sku&limit=1000").catch(() => null) : null,
      dueno ? (pedidoFinanzas || leerJson("/api/finanzas/inicio")).catch(() => null) : null,
      // K2 (07/12): no conformes, remitos y pedidos, en la misma bandeja (26/12: sin etapas por firmar)
      veProd("ot") && !moduloApagado(empresa, "no_conformes") ? contar("no_conformidades?decision=is.null&select=id&limit=2000") : null,
      ve("movimientos") && esOficina(usuario) ? leerJson("/api/stock/remitos").then((r) => (Array.isArray(r?.pendientes) ? r.pendientes.length : null)).catch(() => null) : null,
      ve("compras") && esOficina(usuario) ? contar("pedidos_compra?estado=eq.pendiente&select=id&limit=2000") : null,
      // 15/12 (plan de inventario, parte 3): lo negativo según la planilla (el número exacto, en la pantalla)
      ve("stock-a-revisar") ? contar("articulos_stock?activo=eq.true&stock=lt.0&select=sku&limit=2000") : null,
      // 16/12 (parte 6): el hábito de contar y de cargar con OT
      ve("stock-a-revisar") ? leerJson("/api/stock/salud").catch(() => null) : null,
      // 16/12 (parte 7): ingresos cargados a mano en la planilla (si rige "solo en Gypi")
      ve("stock-a-revisar") ? leerJson("/api/stock/ingresos-planilla").then((r) => (r?.ok && r.activo ? r.cargados.length : null)).catch(() => null) : null,
    ]);
    setDatos({
      ...contarPorAcomodar({ placas, cerrados, canto }),
      faltantes: Array.isArray(faltantes) ? faltantes.length : null,
      finanzas: Array.isArray(fin?.pendientes) ? fin.pendientes : [],
      noConformes, remitos, pedidos, negativos,
      // Sin conteos en 7 días (o nunca) y consumos sin OT de la semana
      sinContar: salud?.ok && (salud.actual?.dias_sin_contar === null || salud.actual?.dias_sin_contar >= 7) ? 1 : null,
      sinOt: salud?.ok ? salud.actual?.sin_ot_7d ?? null : null,
      ingresosPlanilla,
    });
  }, [empresa, usuario, pedidoFinanzas]);

  useEffect(() => { cargar(); }, [cargar, vuelta]);

  const items = itemsParaDecidir({ permisos, atrasadas, conOrdenes: !moduloApagado(empresa, "ordenes_compra"), ...(datos || {}) });
  const cantidad = datos ? items.length : null;
  useEffect(() => { if (cantidad !== null) onCantidad?.(cantidad); }, [cantidad, onCantidad]);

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
              <button type="button" onClick={() => { pedirFiltro(it.filtro); goto?.(it.ir); }}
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
