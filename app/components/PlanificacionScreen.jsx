"use client";
// app/components/PlanificacionScreen.jsx — Proyectos → 🗓 Planificación
// (parte 38; diseño en notes/diseno-planificacion-produccion.md). Solo
// gerencia. Dos vistas: la carga de las OT elegidas contra la capacidad de
// la planta (parte 39) y los parámetros de la planta (tiempos, eficiencia,
// relaciones y máquinas; config_sistema clave "planificacion").
// Desde el 29/10 (Tadeo) 📊 Carga va en pasos: ① tildar las OT, ② ordenarlas
// (prioridad de las tildadas; migración 137), ③ ver la carga y ④ el plan para
// confirmar. Un solo criterio de orden: manda el número de prioridad y las sin
// número van después por fecha objetivo; "⚡ Ordenar de la forma más
// eficiente" solo propone esos números.
// El plan (parte 40) programa las OT tildadas con el mismo cálculo que el
// Gantt de Proyectos (secuencia.js) y se guarda como borrador o se confirma
// (parte 41, migración 138): confirmado, la planta lo ve en 📅 Plan de la
// semana y en el Gantt de Proyectos (Tadeo, 29/10: no hace falta otro Gantt acá).
// Desde el 27/10 el plan no tiene límite de semanas (migración 143): va desde
// hoy hasta que terminan las OT tildadas, según las fechas objetivo (SEMANA,
// con horas extra) o según la capacidad de la planta (fechas estimadas). La
// semana o el mes elegidos solo cambian qué parte del plan muestran las tablas.
// Desde el 29/11 (auditoría 28/11, C2) cada parte vive en su archivo, en
// app/components/planificacion/: CargaPlan (📊 Carga), ResumenPlan (lo que
// muestra el plan), PrioridadTildadas (② ordenar) y ParametrosPlan (⚙).
import { useCallback, useEffect, useMemo, useState } from "react";
import { sb } from "../lib/supabase";
import { useAuth } from "../context/AuthContext";
import { CLAVE_PLANIFICACION, normalizarParametros, divisionPlan } from "../lib/planificacion";
import { conProcesos } from "../lib/etapasProduccion";
import { Chip } from "./ui";
import { Cargando } from "./planificacion/comun";
import CargaPlan from "./planificacion/CargaPlan";
import ParametrosPlan from "./planificacion/ParametrosPlan";

const VISTAS = [
  { id: "carga", label: "📊 Carga" },
  { id: "parametros", label: "⚙ Parámetros" },
];

export default function PlanificacionScreen({ empresaId }) {
  const { divisiones = [], etapas = [] } = useAuth();
  const [vista, setVista] = useState("carga");
  const [cfg, setCfg] = useState(undefined);

  const cargarCfg = useCallback(async () => {
    try {
      const rows = await sb.get(`config_sistema?clave=eq.${CLAVE_PLANIFICACION}&select=valor&limit=1`);
      setCfg(normalizarParametros(rows?.[0]?.valor));
    } catch {
      setCfg(normalizarParametros(null));
    }
  }, []);
  useEffect(() => { cargarCfg(); }, [cargarCfg]);

  const division = divisionPlan(divisiones, cfg?.division_id);
  // Con las etapas de Configuración → Etapas, si alguna se planifica (09/12)
  const params = useMemo(() => (cfg ? conProcesos(cfg, etapas, divisiones) : cfg), [cfg, etapas, divisiones]);

  return (
    <div className="flex-1 overflow-y-auto px-[18px] pb-24">
      <div className="flex gap-2 mb-3 flex-wrap" role="group" aria-label="Vista de la planificación">
        {VISTAS.map((v) => <Chip key={v.id} active={vista === v.id} onClick={() => setVista(v.id)}>{v.label}</Chip>)}
      </div>
      {cfg === undefined ? <Cargando />
        : vista === "carga" ? <CargaPlan empresaId={empresaId} divisiones={divisiones} etapas={etapas} division={division} params={params} onParametros={() => setVista("parametros")} />
        : <ParametrosPlan empresaId={empresaId} cfg={cfg} divisiones={divisiones} etapas={etapas} onGuardado={setCfg} />}
    </div>
  );
}

/** Los mismos parámetros, desde Más → Planificación (auditoría 01/11, PR 3:
 *  toda la configuración de la planta en un solo lugar). Lee y guarda la
 *  misma config (CLAVE_PLANIFICACION) que la pestaña ⚙ Parámetros. */
export function ParametrosPlanificacion({ empresaId }) {
  const { divisiones = [], etapas = [] } = useAuth();
  const [cfg, setCfg] = useState(undefined);
  useEffect(() => {
    let vivo = true;
    sb.get(`config_sistema?clave=eq.${CLAVE_PLANIFICACION}&select=valor&limit=1`)
      .then((rows) => { if (vivo) setCfg(normalizarParametros(rows?.[0]?.valor)); })
      .catch(() => { if (vivo) setCfg(normalizarParametros(null)); });
    return () => { vivo = false; };
  }, []);
  return (
    <div className="flex-1 overflow-y-auto px-[18px] pb-24">
      {cfg === undefined ? <Cargando /> : <ParametrosPlan empresaId={empresaId} cfg={cfg} divisiones={divisiones} etapas={etapas} onGuardado={setCfg} />}
    </div>
  );
}
