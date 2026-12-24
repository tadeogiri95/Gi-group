'use client';
// app/components/GanttAvisos.jsx — la barra de avisos del Gantt de producción
// (termina hoy, espera Técnica, lustrador, pausas, atrasos, corridos y sin
// motivo). Salió de GanttOt.jsx en la auditoría 24/12 (C1): mismo código.
import NombreOt from "./NombreOt";
import { fechaCorta } from "../lib/ot";
import { textoDias } from "../lib/instalacionPlan";
import { textoPausa } from "../lib/pausaOt";
import { textoLustrado } from "../lib/lustradoOt";

export const dias = (n) => `${n} ${n === 1 ? "día" : "días"}`;
/** "12/11; entrega 14/11 − 2 días de instalación" (parte 45). */
export const textoLimite = (r) => (r.diasInstalacion != null && r.entrega
  ? `${fechaCorta(r.objetivo)}; entrega ${fechaCorta(r.entrega)} − ${textoDias(r.diasInstalacion)} de instalación`
  : fechaCorta(r.objetivo));

export default function GanttAvisos({ abiertasPorOt, abrirAjuste, corridas, enLustrador, enPausa, esperanTecnica, grande, porTerminar, puedeAjustar, setVerAvisos, sinMotivo, tardes, tecnicaAbierta, verAvisos, verDetalle }) {
  return (
    <section aria-label="Avisos del Gantt" className="mb-2 rounded-xl border border-gypi-border bg-gypi-surface px-3 shrink-0">
      {/* Los avisos tapaban el Gantt (Tadeo, 05/11): una sola barra que arranca siempre minimizada */}
      <button type="button" onClick={() => setVerAvisos((v) => !v)} aria-expanded={verAvisos}
        className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 bg-transparent border-0 p-0 min-h-11 cursor-pointer text-left text-[15px] font-bold text-gypi-text">
        <span>🔔 Avisos:</span>
        {porTerminar.length > 0 && <span className="text-gypi-amber-ink">⏰ {porTerminar.length} por terminar</span>}
        {enPausa.length > 0 && <span>⏸ {enPausa.length} en pausa</span>}
        {enLustrador.length > 0 && <span className={enLustrador.some((x) => x.atrasado) ? "text-gypi-red" : ""}>🎨 {enLustrador.length} en el lustrador</span>}
        {tardes.length > 0 && <span className="text-gypi-red">⚠ {tardes.length} después de su fecha límite</span>}
        {corridas.length > 0 && <span className="text-gypi-amber-ink">↪ {corridas.length} {corridas.length === 1 ? "corrida" : "corridas"} del plan</span>}
        {sinMotivo.length > 0 && <span>📝 {sinMotivo.length} sin motivo</span>}
        {esperanTecnica.length > 0 && <span>📐 {esperanTecnica.length} esperan Técnica</span>}
        {tecnicaAbierta.length > 0 && <span className="text-gypi-amber-ink">📐 {tecnicaAbierta.length} con Técnica sin terminar</span>}
        <span className="ml-auto text-[14px] text-gypi-dim font-normal">{verAvisos ? "▾ Minimizar" : "▸ Ver"}</span>
      </button>
      {verAvisos && (
        <div className={`pb-3 flex flex-col gap-2 ${grande ? "" : "overflow-auto max-h-[45vh]"}`}>
          {porTerminar.length > 0 && (
          <section aria-label="Procesos por terminar" className="rounded-xl border-2 border-gypi-amber bg-gypi-amber/10 p-3">
            <div className="text-[15px] font-bold text-gypi-text mb-1">⏰ Ya tenían que terminar · {porTerminar.length}</div>
            <ul className="list-none m-0 p-0 flex flex-col gap-1">
              {porTerminar.map((v) => (
                <li key={v.clave} className="flex flex-wrap items-center gap-2 text-[15px] text-gypi-text">
                  <span className="flex-1 min-w-0"><NombreOt proyecto={v.fila?.proyecto || abiertasPorOt.get(String(v.ot)) || { ot: v.ot }} /> · {v.nombre} tenía que terminar a las {v.hora}</span>
                  {puedeAjustar && (
                    <button type="button" onClick={() => abrirAjuste(v.fila, v.fila.procesos.find((q) => q.etapa === v.etapa))}
                      aria-label={`⏱ ${v.nombre} de la OT ${v.ot} necesita más tiempo`} className="g-btn g-btn-secondary">⏱ Necesita más tiempo</button>
                  )}
                  <button type="button" onClick={() => verDetalle(v.fila.proyecto)} aria-label={`Ver la OT ${v.ot} para marcar ${v.nombre} terminado`} className="g-btn g-btn-secondary">✅ Ver / marcar terminado</button>
                </li>
              ))}
            </ul>
          </section>
          )}
          {(esperanTecnica.length > 0 || tecnicaAbierta.length > 0) && (
          <section aria-label="Técnica antes de Producción" className="rounded-xl border-2 border-proc-margen bg-proc-margen/10 p-3">
            <div className="text-[15px] font-bold text-gypi-text mb-1">📐 Técnica antes de Producción</div>
            <div className="text-[13px] text-gypi-dim mb-1">Producción arranca el día hábil siguiente a que termina la Técnica de la OT (en el Gantt 📐 Diseño y Técnica). Si EXCEL ya está hecho puede arrancar antes, pero conviene esperar que esté todo.</div>
            <ul className="list-none m-0 p-0 flex flex-col gap-1">
              {esperanTecnica.map((r) => (
                <li key={`e-${r.ot}`}>
                  <button type="button" onClick={() => verDetalle(r.proyecto)} className="w-full text-left bg-transparent border-0 p-0 min-h-11 cursor-pointer text-[15px] text-gypi-text">
                    <NombreOt proyecto={r.proyecto} /> · espera Técnica: arranca el {fechaCorta(r.esperaTecnica)}
                  </button>
                </li>
              ))}
              {tecnicaAbierta.map((x) => (
                <li key={`a-${x.ot}`}>
                  <button type="button" onClick={() => verDetalle(x.proyecto)} className="w-full text-left bg-transparent border-0 p-0 min-h-11 cursor-pointer text-[15px] text-gypi-amber-ink font-bold">
                    <NombreOt proyecto={x.proyecto || { ot: x.ot }} /> · ⚠ {x.excel ? "Técnica sin terminar (EXCEL hecho)" : "Técnica sin planificar (faltan horas o arquitectas)"}{x.finTecnica ? `: termina el ${fechaCorta(x.finTecnica)}` : ""}
                  </button>
                </li>
              ))}
            </ul>
          </section>
          )}
          {enLustrador.length > 0 && (
          <section aria-label="OT en el lustrador" className="rounded-xl border border-gypi-border bg-gypi-bg p-3">
            <div className="text-[15px] font-bold mb-1">🎨 En el lustrador · {enLustrador.length}</div>
            <div className="text-[13px] text-gypi-dim mb-1">No se pueden entregar ni instalar hasta que vuelvan. Si el lustrado es antes del armado, se arma lo demás.</div>
            <ul className="list-none m-0 p-0 flex flex-col gap-1">
              {enLustrador.map((x) => (
                <li key={x.ot}>
                  <button type="button" onClick={() => verDetalle(x.proyecto)}
                    className={`w-full text-left bg-transparent border-0 p-0 min-h-11 cursor-pointer text-[15px] ${x.atrasado ? "text-gypi-red font-bold" : "text-gypi-text"}`}>
                    <NombreOt proyecto={x.proyecto || { ot: x.ot }} /> · {textoLustrado(x.l).replace(/^🎨 /, "")}
                  </button>
                </li>
              ))}
            </ul>
          </section>
          )}
          {enPausa.length > 0 && (
          <section aria-label="OT en pausa" className="rounded-xl border border-gypi-border bg-gypi-bg p-3">
            <div className="text-[15px] font-bold mb-1">⏸ En pausa · {enPausa.length}</div>
            <div className="text-[13px] text-gypi-dim mb-1">No están en el Gantt: las otras OT ocupan su lugar. Al reanudarlas vuelven al plan desde ese día.</div>
            <ul className="list-none m-0 p-0 flex flex-col gap-1">
              {enPausa.map((x) => (
                <li key={x.ot}>
                  <button type="button" onClick={() => verDetalle(x.proyecto)}
                    className="w-full text-left bg-transparent border-0 p-0 min-h-11 cursor-pointer text-[15px] text-gypi-text">
                    <NombreOt proyecto={x.proyecto || { ot: x.ot }} /> · {textoPausa(x.pausa).replace(/^⏸ /, "")}
                  </button>
                </li>
              ))}
            </ul>
          </section>
          )}
          {(tardes.length > 0 || corridas.length > 0) && (
          <section aria-label="Alertas del plan" className="rounded-xl border border-gypi-red/40 bg-gypi-red/5 p-3">
            <div className="text-[15px] font-bold text-gypi-red mb-1">⚠ {tardes.length} después de su fecha límite · ↪ {corridas.length} corridas del plan</div>
            <ul className="list-none m-0 p-0 flex flex-col gap-1">
              {[...tardes, ...corridas.filter((r) => !r.tarde)].map((r) => (
                <li key={r.ot}>
                  <button type="button" onClick={() => verDetalle(r.proyecto)}
                    className="w-full text-left bg-transparent border-0 p-0 min-h-11 cursor-pointer text-[15px] text-gypi-text">
                    <NombreOt proyecto={r.proyecto || abiertasPorOt.get(String(r.ot)) || { ot: r.ot }} /> · termina el {fechaCorta(r.fin)}
                    {r.tarde && <span className="text-gypi-red font-bold"> · ⚠ {dias(r.diasTarde)} después de su fecha límite ({textoLimite(r)})</span>}
                    {r.diasCorrido > 0 && <span className="text-gypi-amber-ink font-bold"> · ↪ se corrió {dias(r.diasCorrido)} del plan confirmado</span>}
                  </button>
                </li>
              ))}
            </ul>
            {sinMotivo.length > 0 && (
              <div className="mt-2 pt-2 border-t border-gypi-border" role="group" aria-label="Atrasos sin motivo">
                <div className="text-[15px] font-bold text-gypi-amber-ink mb-1">📝 Atrasos sin motivo · {sinMotivo.length}</div>
                <ul className="list-none m-0 p-0 flex flex-col gap-1">
                  {sinMotivo.map((a) => (
                    <li key={`${a.ot}-${a.etapa}`} className="flex items-center gap-2 text-[15px] text-gypi-text">
                      <span className="flex-1 min-w-0"><NombreOt proyecto={a.fila?.proyecto || abiertasPorOt.get(String(a.ot)) || { ot: a.ot }} /> · {a.nombre} · ↪ se corrió {dias(a.dias)}</span>
                      <button type="button" onClick={() => abrirAjuste(a.fila, a.fila.procesos.find((q) => q.etapa === a.etapa), true)}
                        aria-label={`Anotar por qué se corrió ${a.nombre} de la OT ${a.ot}`} className="g-btn g-btn-secondary">Anotar motivo</button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
          )}
        </div>
      )}
    </section>
  );
}
