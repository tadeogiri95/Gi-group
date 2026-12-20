'use client';
// app/components/IndicadoresPersonalTab.jsx — Equipo → Reportes → 📈
// Indicadores (sugerencia H3 del manual de gerencia, 20/12). Los últimos 6
// meses: ausentismo, tardanzas, horas extra (y por división) e ingresos, con
// la tendencia contra el mes anterior. Datos de /api/reportes/indicadores-personal.
import { useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { tendencia } from "../lib/indicadoresPersonal";

const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const nombreMes = (m) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const num = (v, suf = "") => (v === null || v === undefined ? "—" : `${String(v).replace(".", ",")}${suf}`);

function Flecha({ t }) {
  if (!t) return null;
  return <span aria-label={t.bien ? "mejor que el mes anterior" : "peor que el mes anterior"} className={`ml-1 text-[12px] ${t.bien ? "text-gypi-green" : "text-gypi-red"}`}>{t.flecha}</span>;
}

const FILAS = [
  { clave: "ausentismo", nombre: "Ausentismo", suf: " %", ayuda: "Días que tenía que trabajar y no fichó (sin feriados ni vacaciones)" },
  { clave: "tardanzas", nombre: "Tardanzas", suf: "", ayuda: "Fichadas que llegaron tarde" },
  { clave: "tardanzas_pct", nombre: "% de llegadas tarde", suf: " %", ayuda: "De todas las fichadas del mes" },
  { clave: "horas_extra", nombre: "Horas extra", suf: " h", ayuda: "Total del mes" },
  { clave: "ingresos", nombre: "Ingresos", suf: "", ayuda: "Personas que entraron ese mes", sinTendencia: true },
  { clave: "empleados", nombre: "Personas activas", suf: "", sinTendencia: true },
];

export default function IndicadoresPersonalTab() {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let vivo = true;
    apiFetch("/api/reportes/indicadores-personal")
      .then((r) => r.json().then((j) => ({ r, j })))
      .then(({ r, j }) => { if (!vivo) return; if (!r.ok || !j.ok) throw new Error(j.error || "No se pudieron armar los indicadores"); setD(j); })
      .catch((e) => { if (vivo) setError(e.message); });
    return () => { vivo = false; };
  }, []);
  if (error) return <div role="alert" className="text-[13px] text-gypi-red">{error}</div>;
  if (!d) return <div role="status" className="text-[13px] text-gypi-dim">Armando los indicadores…</div>;
  const meses = d.meses || [];
  const ultimo = [...meses].reverse().find((m) => m.esperados) || meses[meses.length - 1];
  return (
    <section aria-label="Indicadores de personal">
      <p className="text-[12px] text-gypi-dim m-0 mb-2">
        Los últimos 6 meses de las personas activas hoy. ▼ verde = mejor que el mes anterior, ▲ rojo = peor. Miralo una vez por mes, en la reunión.
      </p>
      {d.truncado && <div className="text-xs text-gypi-red mb-2">Hay muchas fichadas: el reporte puede estar incompleto.</div>}
      <div className="overflow-x-auto mb-3">
        <table className="w-full border-collapse text-[12px]">
          <thead>
            <tr className="text-left text-gypi-dim">
              <th scope="col" className="p-1.5 font-semibold">Indicador</th>
              {meses.map((m) => <th key={m.mes} scope="col" className="p-1.5 font-semibold text-right whitespace-nowrap">{nombreMes(m.mes)}</th>)}
            </tr>
          </thead>
          <tbody>
            {FILAS.map((f) => (
              <tr key={f.clave} className="border-t border-gypi-border">
                <th scope="row" className="p-1.5 text-left font-normal" title={f.ayuda}>{f.nombre}</th>
                {meses.map((m, i) => (
                  <td key={m.mes} className="p-1.5 text-right tabular-nums whitespace-nowrap">
                    {num(m[f.clave], f.suf)}{!f.sinTendencia && i > 0 && <Flecha t={tendencia(m[f.clave], meses[i - 1][f.clave])} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {ultimo?.extra_por_division?.length > 0 && (
        <div className="g-card text-[13px]">
          <div className="font-bold mb-1">⏱ Horas extra por división · {nombreMes(ultimo.mes)}</div>
          <ul className="list-none p-0 m-0">
            {ultimo.extra_por_division.map((x) => <li key={x.division} className="flex gap-2"><span className="flex-1">{x.division}</span><span className="tabular-nums">{num(x.horas, " h")}</span></li>)}
          </ul>
        </div>
      )}
      <p className="text-[12px] text-gypi-dim m-0 mt-2">La rotación completa no se puede medir todavía: Gypi no guarda la fecha de baja de cada persona.</p>
    </section>
  );
}
