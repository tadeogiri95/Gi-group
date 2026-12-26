'use client';
// app/components/SaludInventario.jsx — 🩺 Salud del inventario (plan de
// control de inventario del 15/12, parte 6), arriba de 🧯 Stock a revisar.
// Cinco números con su meta y semáforo, qué hacer para mejorar, y la
// evolución de las últimas 8 semanas. Datos de GET /api/stock/salud; reglas
// en app/lib/saludInventario.js.
// 20/12 (P3 del manual): los consumos sin OT de la semana, por motivo y por
// persona, con la meta de bajar al 20 %.
import { useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { semaforo, METAS, META_SIN_OT } from "../lib/saludInventario";

const dm = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : "");
const COLOR = {
  verde: "bg-gypi-green/10 text-gypi-green",
  ambar: "bg-gypi-amber/10 text-gypi-amber-ink",
  rojo: "bg-gypi-red/10 text-gypi-red",
  null: "bg-gypi-surface text-gypi-dim",
};
const PUNTO = { verde: "🟢", ambar: "🟡", rojo: "🔴", null: "⚪" };

const INDICADORES = [
  { clave: "negativos", icono: "🧯", nombre: "En negativo", fmt: (v) => String(v) },
  { clave: "con_ot", icono: "📋", nombre: "Consumos con OT", fmt: (v) => `${v}%` },
  { clave: "exactitud", icono: "🎯", nombre: "Conteos que coinciden", fmt: (v) => `${v}%` },
  { clave: "conteos", icono: "🔢", nombre: "Contados en la semana", fmt: (v) => String(v) },
  { clave: "personas", icono: "👥", nombre: "Personas que cargan", fmt: (v) => String(v) },
];

function ListaSinOt({ titulo, filas }) {
  return (
    <div className="flex-1 min-w-[180px]">
      <div className="font-semibold mb-1">{titulo}</div>
      <ul aria-label={titulo} className="list-none p-0 m-0">
        {filas.map((f) => <li key={f.nombre} className="flex gap-2"><span className="flex-1">{f.nombre}</span><span className="tabular-nums">{f.n}</span></li>)}
      </ul>
    </div>
  );
}

/** P3: los consumos sin OT de la semana, por motivo y por persona. */
export function SinOtSemana({ semana, abierto = false }) {
  const d = semana?.sin_ot;
  if (!d || !d.total) return null;
  const arriba = d.pct !== null && d.pct > META_SIN_OT;
  return (
    <details open={abierto || undefined} className="text-[13px] mb-1" aria-label="Consumos sin OT de la semana">
      <summary className="cursor-pointer font-semibold min-h-[44px] flex items-center gap-1 flex-wrap">
        📋 Consumos sin OT de la semana: {d.total} ({d.pct}%)
        <span className={arriba ? "text-gypi-red" : "text-gypi-green"}>{arriba ? `· meta: ${META_SIN_OT}% o menos` : "· dentro de la meta"}</span>
      </summary>
      <p className="m-0 mb-2 text-[12px] text-gypi-dim">Revisalo cada lunes: si alguien retira seguido sin OT, preguntale para qué es. Los de &quot;Placas por asignar&quot; se asignan con los escaneos de Corte.</p>
      <div className="flex flex-wrap gap-4">
        <ListaSinOt titulo="Por motivo" filas={d.por_motivo} />
        <ListaSinOt titulo="Por persona" filas={d.por_persona} />
      </div>
    </details>
  );
}

/** La semana que se muestra: la última con algo cargado (la actual recién empieza). */
export function semanaDeReferencia(semanas = []) {
  return [...semanas].reverse().find((s) => s.movimientos || s.conteos || s.negativos !== null) || semanas[semanas.length - 1] || null;
}

export default function SaludInventario({ abrirSinOt = false } = {}) {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let vivo = true;
    apiFetch("/api/stock/salud")
      .then((r) => r.json().then((j) => ({ r, j })))
      .then(({ r, j }) => { if (!vivo) return; if (!r.ok || !j.ok) throw new Error(j.error || "No se pudo leer la salud del inventario"); setD(j); })
      .catch((e) => { if (vivo) setError(e.message); });
    return () => { vivo = false; };
  }, []);

  if (error) return <div role="alert" className="text-[13px] text-gypi-red mb-3">{error}</div>;
  if (!d) return <div role="status" className="text-[13px] text-gypi-dim mb-3">Midiendo la salud del inventario…</div>;

  const s = semanaDeReferencia(d.semanas);
  const a = d.actual || {};
  return (
    <section aria-label="Salud del inventario" className="p-3 rounded-xl bg-gypi-surface border border-gypi-border mb-4">
      <div className="text-[15px] font-bold mb-1">🩺 Salud del inventario</div>
      <div className="text-[12px] text-gypi-dim mb-2">Semana del {dm(s?.desde)} al {dm(s?.hasta)}.{a.dias_sin_contar !== null && a.dias_sin_contar !== undefined ? (a.dias_sin_contar === 0 ? " Último conteo: hoy." : ` Último conteo: hace ${a.dias_sin_contar} ${a.dias_sin_contar === 1 ? "día" : "días"}.`) : " Todavía no se contó stock."}</div>
      <ul aria-label="Indicadores" className="list-none p-0 m-0 grid grid-cols-2 sm:grid-cols-5 gap-2 mb-3">
        {INDICADORES.map((i) => {
          const v = s?.[i.clave];
          const sem = semaforo(i.clave, v);
          return (
            <li key={i.clave} className={`p-2 rounded-xl ${COLOR[sem]}`}>
              <div className="text-[20px] font-bold tabular-nums">{v === null || v === undefined ? "—" : i.fmt(v)}</div>
              <div className="text-[12px] font-semibold text-gypi-text"><span aria-hidden="true">{i.icono}</span> {i.nombre}</div>
              <div className="text-[12px] text-gypi-dim">Meta: {METAS[i.clave].texto}</div>
            </li>
          );
        })}
      </ul>
      {d.consejos?.length > 0 && (
        <ul aria-label="Para mejorar" className="list-none p-0 m-0 mb-2 flex flex-col gap-1 text-[13px]">
          {d.consejos.map((c) => <li key={c}>{c}</li>)}
        </ul>
      )}
      <SinOtSemana semana={s} abierto={abrirSinOt} />
      <details className="text-[13px]">
        <summary className="cursor-pointer font-semibold min-h-[44px] flex items-center">Semana a semana y quiénes cargan</summary>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12px]">
            <thead>
              <tr className="text-left text-gypi-dim">
                <th scope="col" className="p-1.5 font-semibold">Semana</th>
                {INDICADORES.map((i) => <th key={i.clave} scope="col" className="p-1.5 font-semibold text-right" title={i.nombre}>{i.icono}</th>)}
              </tr>
            </thead>
            <tbody>
              {[...d.semanas].reverse().map((w) => (
                <tr key={w.desde} className="border-t border-gypi-border">
                  <th scope="row" className="p-1.5 text-left font-normal whitespace-nowrap">{dm(w.desde)}</th>
                  {INDICADORES.map((i) => {
                    const v = w[i.clave];
                    const sem = semaforo(i.clave, v);
                    return <td key={i.clave} className="p-1.5 text-right tabular-nums whitespace-nowrap">{v === null || v === undefined ? "—" : <>{i.fmt(v)} <span aria-hidden="true">{PUNTO[sem]}</span></>}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {a.quienes?.length > 0 && (
          <div className="mt-2">
            <div className="font-semibold mb-1">👥 Cargaron en los últimos 30 días</div>
            <ul className="list-none p-0 m-0">
              {a.quienes.map((q) => <li key={q.nombre} className="flex gap-2"><span className="flex-1">{q.nombre}</span><span className="tabular-nums">{q.movimientos}</span></li>)}
            </ul>
          </div>
        )}
      </details>
    </section>
  );
}
