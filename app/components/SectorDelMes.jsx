'use client';
// app/components/SectorDelMes.jsx — 🏆 Sector del mes (manual de gerencia,
// H5, 20/12): reconoce con datos al sector que trabajó con menos defectos,
// nombra los que tuvieron cero defectos y al que más defectos encontró, y
// repite que anotar un defecto está bien. Va en el Inicio de gerencia y en el
// de la planta (ahí solo el mes pasado). Datos: /api/reportes/sector-del-mes.
import { useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { MENSAJE_DEFECTOS, nombreMes } from "../lib/sectorDelMes";
import { hoyArg } from "../lib/dates";
import { Chip } from "./ui";

const MARCA = "var(--color-amber)";

export default function SectorDelMes({ oficina = false, vuelta = 0 }) {
  const [enCurso, setEnCurso] = useState(false);
  const [datos, setDatos] = useState(null);
  const [verTodos, setVerTodos] = useState(false);

  useEffect(() => {
    let vivo = true;
    const mes = enCurso ? `?mes=${hoyArg().slice(0, 7)}` : "";
    apiFetch(`/api/reportes/sector-del-mes${mes}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((j) => { if (vivo) setDatos(j); });
    return () => { vivo = false; };
  }, [enCurso, vuelta]);

  // Sin datos del mes pasado (o sin escaneos) la tarjeta no aparece; en el mes en curso se ve vacía
  if (!datos?.ok || (!datos.sectores?.length && !enCurso)) return null;
  const g = datos.ganador;

  return (
    <section aria-label="Sector del mes" className="g-card mb-4">
      <div className="flex items-baseline justify-between gap-2 mb-2">
        <h2 className="m-0 text-[15px] font-bold text-gypi-text font-heading"><span aria-hidden="true">🏆</span> Sector del mes</h2>
        <span className="text-[12px] text-gypi-dim">{nombreMes(datos.mes)}{datos.en_curso ? " (hasta hoy)" : ""}</span>
      </div>
      {oficina && (
        <div role="group" aria-label="Qué mes" className="flex gap-1.5 mb-2.5">
          <Chip active={!enCurso} onClick={() => setEnCurso(false)} color={MARCA}>Mes pasado</Chip>
          <Chip active={enCurso} onClick={() => setEnCurso(true)} color={MARCA}>Este mes</Chip>
        </div>
      )}

      {g ? (
        <div className="rounded-xl border border-gypi-amber/40 bg-gypi-amber/10 p-3 mb-2">
          <div className="font-heading text-[20px] font-extrabold text-gypi-text leading-tight">{g.nombre}</div>
          <div className="text-[13px] text-gypi-text mt-0.5">{g.motivo}{g.firmadas > 0 && g.piezas > 0 ? ` · ${g.firmadas} ${g.firmadas === 1 ? "etapa terminada" : "etapas terminadas"}` : ""}</div>
        </div>
      ) : (
        <p className="text-[13px] text-gypi-dim m-0 mb-2">Todavía no hay sectores con trabajo suficiente para elegir (mínimo 10 piezas escaneadas).</p>
      )}

      {datos.cero?.length > 0 && (
        <p className="text-[13px] text-gypi-text m-0 mb-1"><span aria-hidden="true">✅</span> También con cero defectos: {datos.cero.join(", ")}</p>
      )}
      {datos.buen_ojo && (
        <p className="text-[13px] text-gypi-text m-0 mb-1"><span aria-hidden="true">👀</span> Buen ojo: {datos.buen_ojo.nombre} encontró {datos.buen_ojo.detectados} {datos.buen_ojo.detectados === 1 ? "defecto" : "defectos"} antes de que siga a la próxima etapa.</p>
      )}
      <p className="text-[12px] text-gypi-dim m-0 mt-1.5">{MENSAJE_DEFECTOS}</p>

      {oficina && datos.sectores?.length > 0 && (
        <div className="mt-2">
          <button type="button" onClick={() => setVerTodos((v) => !v)} aria-expanded={verTodos}
            className="min-h-[44px] px-2 bg-transparent border-none text-[13px] font-bold text-gypi-amber-ink cursor-pointer">
            {verTodos ? "Ocultar sectores" : `Ver los ${datos.sectores.length} sectores`}
          </button>
          {verTodos && (
            <table className="w-full text-[13px] mt-1">
              <thead>
                <tr className="text-left text-gypi-dim text-[12px]"><th className="font-semibold py-1">Sector</th><th className="font-semibold text-right">Piezas</th><th className="font-semibold text-right">Terminadas</th><th className="font-semibold text-right">Defectos</th><th className="font-semibold text-right">Encontró</th></tr>
              </thead>
              <tbody>
                {datos.sectores.map((s) => (
                  <tr key={s.codigo} className="border-t border-gypi-border">
                    <td className="py-1.5 font-semibold">{s.nombre}</td>
                    <td className="text-right font-mono">{s.piezas}</td>
                    <td className="text-right font-mono">{s.firmadas}</td>
                    <td className="text-right font-mono">{s.defectos}{s.por_cien != null && s.defectos > 0 ? ` (${s.por_cien.toLocaleString("es-AR")} %)` : ""}</td>
                    <td className="text-right font-mono">{s.detectados}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}
