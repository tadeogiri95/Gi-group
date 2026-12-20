'use client';
// app/components/PresupuestadoVsReal.jsx — Reportes → 📐 Presupuestado vs real
// (sugerencia A6 del manual de gerencia, 20/12). Solo Dueño y Supervisor.
// Elige el período y muestra el costo por OT (CostoOtTab): lo previsto al lado
// de lo real, el ranking de las OT que más se pasaron o con menor margen, y el
// margen y el desvío por tipo de mueble, cliente o división.
import { useState } from "react";
import { useAuth } from "../context/AuthContext";
import { getDivisionesConTodas } from "../lib/constants";
import { hoyArg } from "../lib/dates";
import { Chip, FilaDeslizable } from "./ui";
import CostoOtTab from "./CostoOtTab";

/** Desde y hasta de cada período, contando hacia atrás desde hoy. */
export function rangoPeriodo(id, hoy = hoyArg()) {
  const [a, m] = hoy.split("-").map(Number);
  const primero = (anio, mes) => {
    const d = new Date(Date.UTC(anio, mes - 1, 1));
    return d.toISOString().slice(0, 10);
  };
  const ultimoDia = (anio, mes) => new Date(Date.UTC(anio, mes, 0)).toISOString().slice(0, 10);
  if (id === "mes") return { desde: primero(a, m), hasta: hoy };
  if (id === "anterior") return { desde: primero(a, m - 1), hasta: ultimoDia(a, m - 1) };
  if (id === "3m") return { desde: primero(a, m - 2), hasta: hoy };
  if (id === "6m") return { desde: primero(a, m - 5), hasta: hoy };
  return { desde: primero(a, 1), hasta: hoy };
}

export const PERIODOS = [
  { id: "mes", label: "Este mes" },
  { id: "anterior", label: "Mes anterior" },
  { id: "3m", label: "Últimos 3 meses" },
  { id: "6m", label: "Últimos 6 meses" },
  { id: "anio", label: "Este año" },
];

export default function PresupuestadoVsReal() {
  const { divisiones } = useAuth();
  const [periodo, setPeriodo] = useState("3m");
  const { desde, hasta } = rangoPeriodo(periodo);
  const label = PERIODOS.find((p) => p.id === periodo)?.label.toLowerCase() || "";
  return (
    <div className="flex-1 overflow-y-auto px-[18px] pb-6">
      <FilaDeslizable role="group" aria-label="Período" activa={periodo} className="gap-1.5 mb-3">
        {PERIODOS.map((p) => <Chip key={p.id} active={periodo === p.id} onClick={() => setPeriodo(p.id)}>{p.label}</Chip>)}
      </FilaDeslizable>
      <CostoOtTab fechaDesde={desde} fechaHasta={hasta} labelPeriodo={label} divisiones={getDivisionesConTodas(divisiones)} division="todas" />
    </div>
  );
}
