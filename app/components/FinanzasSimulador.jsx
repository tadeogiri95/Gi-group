'use client';
// app/components/FinanzasSimulador.jsx — 14/12 (pedido de Tadeo): simulador
// del mes en "Equilibrio y márgenes". Se elige un nivel de entregas (barra o
// casilla) y muestra cómo daría el mes: costos variables, margen, fijos,
// resultado, rentabilidad, equilibrio, margen de seguridad y bono.
// La base (% variable, fijos por mes y ganancias) sale de los meses reales
// cerrados del lapso o del presupuesto; el % variable y los fijos se pueden
// tocar para probar otros escenarios. Cálculos en finanzasEquilibrio.js
// (baseSimulacion, simularMes).
// 14/12 (pedido de Tadeo): se simula UN mes que se elige (de entrada, el que
// viene), aunque esté fuera del lapso: trae el presupuesto de ese mes (con
// la división elegida) y lo usa de base; la otra base es el promedio de los
// meses reales cerrados del lapso.
import { useEffect, useMemo, useState } from "react";
import { baseSimulacion, equilibrio, partidasPresupuesto, simularMes } from "../lib/finanzasEquilibrio";
import { presupuestoDeDivision } from "../lib/finanzasPresupuesto";
import { presupuestoSinExcluidas } from "../lib/finanzasExcluidas";
import { nombreMes } from "../lib/finanzasMeses";
import { apiFetch } from "../lib/supabase";
import { Chip } from "./ui";

/** "2026-12" → "2027-01". */
export function mesSiguiente(mes) {
  const [a, m] = String(mes).split("-").map(Number);
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
}

const miles = (n) => (n == null ? "—" : Math.round(Number(n) || 0).toLocaleString("es-AR"));
const pct = (n) => (n == null ? "—" : `${String(n).replace(".", ",")} %`);
/** "1.234.567" o "12,5" → número (o null si no se entiende). */
const leer = (t) => {
  const s = String(t ?? "").trim().replace(/\s/g, "");
  if (!s) return null;
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s);
  return Number.isFinite(n) ? n : null;
};

/**
 * real = resultado de equilibrio() del lapso; meses = claves "AAAA-MM";
 * enCurso = el mes que todavía no terminó (no entra en el promedio real).
 * division / ponderador / marcas: para leer el presupuesto del mes elegido
 * igual que el tablero.
 */
export default function FinanzasSimulador({ real, meses, enCurso, tramos, division = "", ponderador = {}, marcas = {}, excluidas = [] }) {
  const [mes, setMes] = useState(() => mesSiguiente(enCurso));
  const [renglones, setRenglones] = useState(null);
  const [errorMes, setErrorMes] = useState(null);
  useEffect(() => {
    if (!/^\d{4}-\d{2}$/.test(mes)) return;
    let vivo = true;
    (async () => {
      try {
        const res = await apiFetch(`/api/finanzas/presupuesto?desde=${mes}&hasta=${mes}`);
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "No se pudo leer el presupuesto");
        if (vivo) { setRenglones(d.renglones || []); setErrorMes(null); }
      } catch (e) {
        if (vivo) { setRenglones([]); setErrorMes(e.message); }
      }
    })();
    return () => { vivo = false; };
  }, [mes]);

  const cerrados = meses.map((m, i) => (m === enCurso ? null : i)).filter((i) => i != null && Math.abs(real.meses[i].entregas) >= 0.01);
  const bases = useMemo(() => {
    const delMes = renglones ? equilibrio(partidasPresupuesto([mes], presupuestoDeDivision(presupuestoSinExcluidas(renglones, excluidas), division, ponderador)), 1, marcas, tramos) : null;
    return {
      ppto: delMes?.hay ? baseSimulacion(delMes.meses) : null,
      real: baseSimulacion(real.meses, cerrados.length ? cerrados : null),
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renglones, mes, division, ponderador, marcas, tramos, real, excluidas]);
  const [elegido, setElegido] = useState("ppto");
  const origen = bases[elegido] ? elegido : bases.ppto ? "ppto" : "real";
  const base = bases[origen];
  const [entregasTxt, setEntregasTxt] = useState("");
  const [variablesTxt, setVariablesTxt] = useState("");
  const [fijosTxt, setFijosTxt] = useState("");

  const vars = leer(variablesTxt) ?? base?.variables_pct ?? 0;
  const fijos = leer(fijosTxt) ?? base?.fijos ?? 0;
  const entregas = leer(entregasTxt) ?? base?.entregas ?? 0;
  const sim = useMemo(() => simularMes({ entregas, variables_pct: vars, fijos, ganancias_pct: base?.ganancias_pct || 0, tramos }), [entregas, vars, fijos, base, tramos]);

  const limpiar = () => { setVariablesTxt(""); setFijosTxt(""); setEntregasTxt(""); };
  const elegir = (o) => { setElegido(o); limpiar(); };
  const cambiarMes = (m) => { if (m) { setMes(m); setElegido("ppto"); limpiar(); } };
  if (!base) {
    return (
      <section aria-label="Simulador del mes" className="rounded-lg border border-gypi-border p-3 flex flex-wrap items-center gap-2 text-[13px]">
        <h3 className="m-0 text-[15px] font-bold">Simulador del mes</h3>
        <input type="month" className="g-input" aria-label="Mes a simular" value={mes} onChange={(e) => cambiarMes(e.target.value)} />
        <span className="text-gypi-dim">{renglones ? `No hay presupuesto para ${nombreMes(mes)} ni meses reales cerrados en el lapso para tomar de base.` : "Leyendo el presupuesto…"}</span>
      </section>
    );
  }
  const tope = Math.max(base.entregas * 2, (sim.pe || 0) * 1.6, (sim.tramos.at(-1)?.entregas || 0) * 1.2, 1);
  const paso = Math.max(1, Math.round(tope / 200 / 1000) * 1000);
  const fijar = (n) => setEntregasTxt(String(Math.round(n)));
  const arriba = sim.pe == null ? null : sim.entregas - sim.pe;
  const sig = sim.siguiente;

  return (
    <section aria-label="Simulador del mes" data-pdf-bloque="" className="rounded-lg border border-gypi-border p-3 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-[15px] font-bold">Simulador del mes: {nombreMes(mes)}</h3>
        <span className="flex flex-wrap items-center gap-1.5 text-[13px]">
          <label className="flex items-center gap-1.5"><span className="text-gypi-dim">Mes:</span>
            <input type="month" className="g-input" aria-label="Mes a simular" value={mes} onChange={(e) => cambiarMes(e.target.value)} />
          </label>
          {mes !== mesSiguiente(enCurso) && <button type="button" className="g-btn g-btn-secondary" onClick={() => cambiarMes(mesSiguiente(enCurso))}>El mes que viene</button>}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
        <span className="text-gypi-dim">Costos de base:</span>
        <Chip active={origen === "ppto"} disabled={!bases.ppto} onClick={() => elegir("ppto")}>Presupuesto de {nombreMes(mes)}</Chip>
        {bases.real && <Chip active={origen === "real"} onClick={() => elegir("real")}>Promedio real ({bases.real.meses} {bases.real.meses === 1 ? "mes cerrado" : "meses cerrados"} del lapso)</Chip>}
      </div>
      {errorMes && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {errorMes}</p>}
      {renglones && !bases.ppto && <p className="m-0 text-[13px] text-gypi-amber-ink">⚠ No hay presupuesto cargado para {nombreMes(mes)}: se usa el promedio real. Cargalo en 📥 Presupuesto.</p>}
      <p className="m-0 text-[13px] text-gypi-dim">Elegí cuánto entregar en {nombreMes(mes)} y mirá cómo daría ese mes por sí solo (el bono se decide mes por mes). El % de costos variables, los fijos y el impuesto a las ganancias salen {origen === "real" ? "del promedio de los meses reales ya cerrados del lapso" : `del presupuesto de ${nombreMes(mes)}`}; podés cambiarlos para probar.</p>

      <div className="flex flex-col gap-1">
        <label className="flex flex-wrap items-center gap-2 text-[13px] font-semibold">
          Entregas del mes
          <input className="g-input w-[160px] text-right font-mono" inputMode="decimal" aria-label="Entregas del mes" value={entregasTxt === "" ? miles(entregas) : entregasTxt} onChange={(e) => setEntregasTxt(e.target.value)} />
        </label>
        <input type="range" className="w-full" aria-label="Entregas del mes (barra)" min={0} max={Math.round(tope)} step={paso} value={Math.min(Math.round(entregas), Math.round(tope))} onChange={(e) => setEntregasTxt(e.target.value)} />
        <div className="flex flex-wrap gap-1.5 text-[12px]">
          <span className="text-gypi-dim self-center">Ir a:</span>
          <button type="button" className="g-btn g-btn-secondary" onClick={() => fijar(base.entregas)}>{origen === "ppto" ? "Presupuesto" : "Promedio"} ({miles(base.entregas)})</button>
          {sim.pe != null && <button type="button" className="g-btn g-btn-secondary" onClick={() => fijar(sim.pe)}>Equilibrio ({miles(sim.pe)})</button>}
          {sim.tramos.map((t) => t.entregas != null && (
            <button key={t.rentabilidad} type="button" className="g-btn g-btn-secondary" onClick={() => fijar(Math.ceil(t.entregas))}>Bono {pct(t.rentabilidad)} neta ({miles(t.entregas)})</button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-4 text-[13px]">
        <label className="flex items-center gap-2">Costos variables
          <input className="g-input w-[80px] text-right font-mono" inputMode="decimal" aria-label="Costos variables en %" value={variablesTxt === "" ? String(base.variables_pct).replace(".", ",") : variablesTxt} onChange={(e) => setVariablesTxt(e.target.value)} />% de las entregas
        </label>
        <label className="flex items-center gap-2">Costos fijos del mes
          <input className="g-input w-[150px] text-right font-mono" inputMode="decimal" aria-label="Costos fijos del mes" value={fijosTxt === "" ? miles(base.fijos) : fijosTxt} onChange={(e) => setFijosTxt(e.target.value)} />
        </label>
        {(variablesTxt !== "" || fijosTxt !== "") && <button type="button" className="g-btn g-btn-secondary" onClick={() => { setVariablesTxt(""); setFijosTxt(""); }}>Volver a la base</button>}
      </div>

      <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(170px,1fr))]" role="list" aria-label="Resultado simulado">
        <Dato titulo="Resultado antes de ganancias" valor={miles(sim.rai)} sub={`rentabilidad ${pct(sim.rentabilidad)}`} color={sim.rai >= 0 ? "text-gypi-green-ink" : "text-gypi-red"} />
        <Dato titulo="Resultado neto" valor={miles(sim.neto)} sub={`neta ${pct(sim.rentabilidad_neta)}`} color={sim.neto >= 0 ? "text-gypi-green-ink" : "text-gypi-red"} />
        <Dato titulo="Contra el equilibrio" valor={arriba == null ? "—" : `${arriba >= 0 ? "+" : ""}${miles(arriba)}`} sub={sim.pe == null ? "sin margen positivo" : `equilibrio ${miles(sim.pe)} · seguridad ${pct(sim.margen_seguridad)}`} color={arriba == null ? "" : arriba >= 0 ? "text-gypi-green-ink" : "text-gypi-red"} />
        <Dato titulo="Bono del mes" valor={sim.bono_tramo == null ? "Sin bono" : miles(sim.bono_monto)} sub={sim.bono_tramo == null ? (sig?.entregas != null ? `faltan ${miles(sig.falta)} para ${pct(sig.rentabilidad)} neta` : "no se llega a ningún tramo") : `neta ${pct(sim.rentabilidad_neta)} · tramo desde ${pct(sim.bono_tramo)} (${pct(sim.bono_pct)})${sig?.entregas != null ? ` · faltan ${miles(sig.falta)} para el próximo` : ""}`} />
      </div>

      <div className="overflow-x-auto border border-gypi-border rounded-lg">
        <table className="w-full border-collapse" aria-label="Cómo se arma el mes simulado">
          <tbody>
            <Fila nombre="Entregas" valor={sim.entregas} />
            <Fila nombre={`− Costos variables (${pct(sim.variables_pct)})`} valor={-sim.variables} />
            <Fila nombre={`= Margen de contribución (${pct(sim.mc_pct)})`} valor={sim.mc} fuerte />
            <Fila nombre="− Costos fijos" valor={-sim.fijos} />
            <Fila nombre="= Resultado antes de ganancias" valor={sim.rai} fuerte />
            <Fila nombre={`− Impuesto a las ganancias (${pct(base.ganancias_pct)} del resultado)`} valor={-sim.ganancias} />
            <Fila nombre="= Resultado neto" valor={sim.neto} fuerte />
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Dato({ titulo, valor, sub, color = "" }) {
  return (
    <div role="listitem" className="rounded-lg border border-gypi-border bg-gypi-surface px-3 py-2 flex flex-col gap-0.5">
      <span className="text-[12px] font-semibold uppercase tracking-wide text-gypi-dim">{titulo}</span>
      <span className={`text-[20px] font-bold leading-tight font-mono ${color}`}>{valor}</span>
      <span className="text-[12px] text-gypi-dim">{sub}</span>
    </div>
  );
}

function Fila({ nombre, valor, fuerte = false }) {
  return (
    <tr className={`border-t border-gypi-border first:border-t-0 ${fuerte ? "font-semibold bg-gypi-surface" : ""}`}>
      <td className="px-2 py-1">{nombre}</td>
      <td className={`px-2 py-1 text-right font-mono whitespace-nowrap ${fuerte ? (valor >= 0 ? "text-gypi-green-ink" : "text-gypi-red") : ""}`}>{miles(valor)}</td>
    </tr>
  );
}
