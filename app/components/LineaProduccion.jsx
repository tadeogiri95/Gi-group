'use client';
// app/components/LineaProduccion.jsx — Arriba de Configuración → Etapas: las
// etapas que se planifican, en el orden de la línea (etapas configurables,
// 09/12; migración 231). Mientras ninguna tenga el tilde muestra las 4 de
// siempre y ofrece traer lo de ⚙ Parámetros de planificación a las etapas.
import { useEffect, useState } from "react";
import { apiFetch, sb } from "../lib/supabase";
import { CLAVE_PLANIFICACION, divisionPlan, normalizarParametros } from "../lib/planificacion";
import { etapasDePlanta, ordenarEtapas, resumenPlanEtapa, traerDeParametros } from "../lib/etapasProduccion";
import { rutaDe } from "../lib/rutas";

const BOTON = "min-w-[44px] min-h-[44px] rounded-lg border border-gypi-border bg-gypi-surface text-gypi-text text-sm font-bold cursor-pointer disabled:opacity-40 disabled:cursor-default";

const patch = async (body) => {
  const r = await apiFetch("/api/config-empresa", { method: "PATCH", body: JSON.stringify({ action: "update_etapa", ...body }) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || "No se pudo guardar");
  return data.etapa;
};

export default function LineaProduccion({ etapas = [], divisiones = [], onEtapas, avisar = () => {} }) {
  const [cfgValor, setCfgValor] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    sb.get(`config_sistema?clave=eq.${CLAVE_PLANIFICACION}&select=valor&limit=1`)
      .then((d) => setCfgValor(d?.[0]?.valor || null)).catch(() => {});
  }, []);

  const linea = etapasDePlanta(etapas, cfgValor, divisiones);
  const configurada = linea.some((e) => e.configurada);
  const division = divisionPlan(divisiones, normalizarParametros(cfgValor).division_id);
  const conRuta = rutaDe(division).length > 0;
  const porCodigo = new Map(etapas.map((e) => [e.codigo, e]));

  // Guarda una tanda de cambios y devuelve las etapas como quedaron
  const guardar = async (cambios, mensaje) => {
    setOcupado(true);
    try {
      const nuevas = new Map();
      for (const c of cambios) nuevas.set(c.id, await patch(c));
      onEtapas?.(etapas.map((e) => nuevas.get(e.id) || e));
      avisar(mensaje);
    } catch (err) {
      avisar(err.message, "error");
    } finally {
      setOcupado(false);
    }
  };

  const traer = () => {
    const lista = traerDeParametros(etapas, cfgValor, divisiones);
    if (!lista.length) return avisar("No encontré etapas de Corte, Canteado, Mecanizado o Armado. Creálas abajo y tildá \"Se planifica\".", "error");
    guardar(lista.map(({ etapa, plan }) => ({ id: etapa.id, plan })), `Listo: ${lista.length} etapas con lo de Parámetros de planificación`);
  };

  // Sin ruta en la división, el orden de la línea es el orden de las etapas
  const mover = (i, delta) => {
    const ordenadas = ordenarEtapas(linea.map((x) => porCodigo.get(x.codigo)).filter(Boolean), null);
    const nueva = [...ordenadas];
    [nueva[i], nueva[i + delta]] = [nueva[i + delta], nueva[i]];
    const cambios = nueva.map((e, k) => ({ id: e.id, orden: (k + 1) * 10 })).filter((c, k) => porCodigo.get(nueva[k].codigo)?.orden !== c.orden);
    guardar(cambios, "Orden guardado");
  };

  return (
    <div className="g-card mb-3.5">
      <div className="g-label mb-1">🏭 Línea de producción</div>
      <div className="text-xs text-gypi-dim mb-2.5">
        {configurada
          ? "Estas etapas se planifican, en este orden. Una OT pasa de una a la otra."
          : "Hoy Gypi planifica con las 4 de siempre y los tiempos de ⚙ Parámetros de planificación. Para sumar, sacar o cambiar etapas, tildá \"Se planifica\" en cada una (o traé lo de hoy con el botón)."}
      </div>
      {linea.map((e, i) => (
        <div key={e.id} className="flex items-center gap-2 p-2.5 rounded-xl border border-gypi-border bg-gypi-surf-lo mb-1.5">
          <span className="w-6 text-center text-xs font-bold text-gypi-dim">{i + 1}</span>
          <span className="text-lg">{e.icon || "🔨"}</span>
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-bold text-gypi-text truncate">{e.nombre}</div>
            <div className="text-xs text-gypi-dim">{resumenPlanEtapa(e) || "—"}</div>
          </div>
          {configurada && !conRuta && <>
            <button type="button" className={BOTON} disabled={ocupado || i === 0} onClick={() => mover(i, -1)} aria-label={`Subir ${e.nombre}`}>↑</button>
            <button type="button" className={BOTON} disabled={ocupado || i === linea.length - 1} onClick={() => mover(i, 1)} aria-label={`Bajar ${e.nombre}`}>↓</button>
          </>}
        </div>
      ))}
      {configurada && conRuta && (
        <div className="text-xs text-gypi-dim mt-1">El orden sale de la ruta de {division.label} (pestaña Rutas).</div>
      )}
      {!configurada && (
        <button type="button" className="g-btn g-btn-secondary mt-1.5" disabled={ocupado} onClick={traer}>
          Traer lo de hoy a las etapas
        </button>
      )}
    </div>
  );
}
