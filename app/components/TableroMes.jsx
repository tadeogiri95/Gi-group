'use client';
// app/components/TableroMes.jsx — 🎯 Tablero del mes (manual de gerencia,
// A5, 20/12): una sola hoja con los 8 números de la reunión mensual y su
// semáforo (reglas en app/lib/tableroMes.js). Lee lo que ya calculan otras
// pantallas: Estado de resultados (entregas, margen, equilibrio), Situación
// patrimonial (cobro, pago, stock), las OT y los Indicadores del personal.
// Solo el Dueño (las de Finanzas son solo suyas). Lo que falla queda en gris.
import { useEffect, useState } from "react";
import { apiFetch, sbGetAll } from "../lib/supabase";
import { equilibrio, partidasReales } from "../lib/finanzasEquilibrio";
import { otAtrasadas } from "../lib/paraDecidirHoy";
import { hoyArg } from "../lib/dates";
import { finDeMesDe, mesAnteriorDe, mesesHastaDe, numerosTablero } from "../lib/tableroMes";
import { nombreMes } from "../lib/finanzasMeses";
import { useApagado } from "../hooks/useApagado";
import { Chip, Spinner } from "./ui";

const leerJson = (url) => apiFetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);

const TONO = {
  verde: { borde: "border-gypi-green/50 bg-gypi-green/10", punto: "🟢" },
  amarillo: { borde: "border-gypi-amber/50 bg-gypi-amber/10", punto: "🟡" },
  rojo: { borde: "border-gypi-red/50 bg-gypi-red/10", punto: "🔴" },
  gris: { borde: "border-gypi-border bg-gypi-surface", punto: "⚪" },
};

export default function TableroMes({ empresaId }) {
  const hoy = hoyArg();
  const sinFichaje = useApagado("fichaje"); // las horas extra salen de las fichadas (N14)
  const [enCurso, setEnCurso] = useState(false);
  const mes = enCurso ? hoy.slice(0, 7) : mesAnteriorDe(hoy.slice(0, 7));
  const [numeros, setNumeros] = useState(null);

  useEffect(() => {
    let vivo = true;
    setNumeros(null);
    const meses = mesesHastaDe(mes, 4);
    const fin = enCurso ? hoy : finDeMesDe(mes);
    Promise.all([
      leerJson(`/api/finanzas/resultados?desde=${meses[0]}&hasta=${mes}`),
      leerJson(`/api/finanzas/patrimonio?hasta=${fin}`),
      empresaId ? sbGetAll(`proyectos?empresa_id=eq.${empresaId}&estado=neq.cerrado&select=ot,estado,terminado_planilla,fecha_objetivo`, { maxFilas: 20000 }).then((r) => r.data || []).catch(() => null) : null,
      sinFichaje ? null : leerJson("/api/reportes/indicadores-personal"),
    ]).then(([res, pat, proyectos, pers]) => {
      if (!vivo) return;
      const eq = res?.meses?.length ? equilibrio(partidasReales(res), res.meses.length, res.config?.comportamiento || {}).meses : [];
      const fila = (m) => pers?.meses?.find((x) => x.mes === m);
      const horas = fila(mes) ? { actual: fila(mes).horas_extra, anterior: fila(mesAnteriorDe(mes))?.horas_extra ?? null } : null;
      setNumeros(numerosTablero({ meses: eq, situacion: pat?.situacion || null, atrasadas: proyectos ? otAtrasadas(proyectos, hoy).length : null, horas, sinFichaje }));
    });
    return () => { vivo = false; };
  }, [mes, enCurso, hoy, empresaId, sinFichaje]);

  return (
    <section aria-label="Tablero del mes" className="flex-1 overflow-y-auto px-[18px] pb-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
        <h2 className="m-0 text-[17px] font-bold font-heading">🎯 Tablero de {nombreMes(mes)}{enCurso ? " (hasta hoy)" : ""}</h2>
        <div role="group" aria-label="Qué mes" className="flex gap-1.5">
          <Chip active={!enCurso} onClick={() => setEnCurso(false)}>Mes pasado</Chip>
          <Chip active={enCurso} onClick={() => setEnCurso(true)}>Este mes</Chip>
        </div>
      </div>
      <p className="m-0 mb-3 text-[13px] text-gypi-dim">Los {sinFichaje ? 7 : 8} números de la reunión mensual. Verde está bien, amarillo hay que mirarlo, rojo hay que hablarlo.</p>
      {!numeros ? <div className="py-10 flex justify-center"><Spinner /></div> : (
        <ul aria-label={`Los ${numeros.length} números`} className="m-0 p-0 list-none grid gap-2.5 grid-cols-2 lg:grid-cols-4">
          {numeros.map((n) => (
            <li key={n.id} className={`rounded-xl border p-3 ${TONO[n.tono].borde}`}>
              <div className="text-[12px] font-bold text-gypi-dim"><span aria-label={`semáforo ${n.tono}`}>{TONO[n.tono].punto}</span> {n.titulo}</div>
              <div className="font-heading text-[22px] font-extrabold leading-tight mt-1">{n.valor}</div>
              <div className="text-[12px] text-gypi-dim leading-snug mt-0.5">{n.detalle}</div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
