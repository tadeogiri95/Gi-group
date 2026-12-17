'use client';
// app/components/FinanzasFlujoIndirecto.jsx — Finanzas → 💵 Flujo de caja,
// "Del resultado a la caja" (parte 2 del pedido de Tadeo del 3/12; reglas en
// app/lib/finanzasFlujoIndirecto.js). Del resultado del libro a cuánto cambió
// la caja y bancos, mes por mes, todo en pesos. Cada cuenta se abre en su
// Mayor del período (los movimientos que la explican).
import { useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { fechaCorta } from "../lib/finanzasPagos";
import { nombreMes } from "../lib/finanzasResultados";
import { filasVisiblesFlujo } from "../lib/finanzasFlujo";
import { Modal, Spinner } from "./ui";
import TablaPc from "./TablaPc";

const miles = (n) => Math.round(Number(n) || 0).toLocaleString("es-AR");
const sig = (n) => (Math.abs(Number(n) || 0) >= 0.5 ? miles(n) : "–");
/** Suma a la caja en verde, resta en rojo (con su signo). */
const color = (v) => (v >= 0.5 ? "text-gypi-green-ink" : v <= -0.5 ? "text-gypi-red" : "");

/** El primer y el último día de los meses (AAAA-MM-DD). */
export function rangoDeMeses(meses = []) {
  if (!meses.length) return { desde: "", hasta: "" };
  const [y, m] = meses[meses.length - 1].split("-").map(Number);
  const ultimo = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { desde: `${meses[0]}-01`, hasta: ultimo };
}

function MayorDeCuenta({ fila, meses, onCerrar }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    const { desde, hasta } = rangoDeMeses(meses);
    let vivo = true;
    apiFetch(`/api/finanzas/mayor?cuenta=${encodeURIComponent(fila.cuenta)}&desde=${desde}&hasta=${hasta}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || "No se pudo cargar el mayor");
        if (vivo) setDatos(d.mayor);
      })
      .catch((e) => vivo && setError(e.message));
    return () => { vivo = false; };
  }, [fila.cuenta, meses]);
  return (
    <Modal open onClose={onCerrar} title={`Mayor · ${fila.nombre}`} maxWidth={720}>
      {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
      {!datos && !error && <div className="flex justify-center py-4"><Spinner /></div>}
      {datos && (
        <div className="text-[13px] text-gypi-text">
          <p className="m-0 mb-2 text-gypi-dim">Los movimientos de la cuenta en el período (debe y haber, en pesos). El Mayor también muestra las operaciones para revisar, que el flujo todavía no cuenta.</p>
          <div className="overflow-x-auto border border-gypi-border rounded-lg max-h-[60vh] overflow-y-auto">
            <table className="w-full border-collapse" aria-label="Mayor de la cuenta">
              <thead>
                <tr className="bg-gypi-surface">
                  <th className="text-left px-2 py-1">Fecha</th>
                  <th className="text-left px-2 py-1">Operación</th>
                  <th className="text-right px-2 py-1">Debe</th>
                  <th className="text-right px-2 py-1">Haber</th>
                </tr>
              </thead>
              <tbody>
                {datos.renglones.map((r, i) => (
                  <tr key={i} className="border-t border-gypi-border">
                    <td className="px-2 py-1 font-mono text-[12px] whitespace-nowrap">{fechaCorta(r.op.fecha)}</td>
                    <td className="px-2 py-1">{[r.op.tipo, r.op.descripcion].filter(Boolean).join(" · ")}{r.op.estado === "para_revisar" ? " (para revisar)" : ""}</td>
                    <td className="px-2 py-1 text-right font-mono">{sig(r.debe)}</td>
                    <td className="px-2 py-1 text-right font-mono">{sig(r.haber)}</td>
                  </tr>
                ))}
                {!datos.renglones.length && <tr><td colSpan={4} className="px-2 py-2 text-gypi-dim">No tiene movimientos en el período.</td></tr>}
              </tbody>
            </table>
          </div>
          {datos.recortado && <p className="m-0 mt-1 text-gypi-dim">Se ven los últimos movimientos; el resto está en Finanzas → Mayor.</p>}
        </div>
      )}
    </Modal>
  );
}

/**
 * @param {{ ind: object, conDetalle: boolean, cerradas: Set<string>, abrirCerrar: (id: string) => void }} p
 *   ind = datos.indirecto de /api/finanzas/flujo; las secciones cerradas las
 *   guarda la pantalla, así el PDF sale igual.
 */
/**
 * Del resultado de gestión al del libro (parte 3, 3/12): por qué el
 * resultado del Estado de Resultados no es el mismo que el del libro.
 */
function Puente({ p }) {
  const total = (xs) => xs.reduce((s, v) => s + (Number(v) || 0), 0);
  return (
    <div className="mb-3">
      <h3 className="m-0 mb-1 text-[14px] font-bold text-gypi-text">Del resultado de gestión al del libro</h3>
      <p className="m-0 mb-2 text-[13px] text-gypi-dim">El Estado de Resultados cuenta las entregas del Plan (también las OT terminadas que no están anotadas en el libro) y estima el costo de materiales; el libro tiene lo cargado en Finanzas. Esto explica la diferencia, mes por mes. <span className="text-gypi-green-ink font-semibold">Verde</span> = el libro da más, <span className="text-gypi-red font-semibold">rojo</span> = da menos.</p>
      <TablaPc titulo="Del resultado de gestion al del libro" className="border border-gypi-border rounded-lg">
        <table className="w-full border-collapse text-[13px]" aria-label="Del resultado de gestión al del libro">
          <thead>
            <tr className="bg-gypi-surface">
              <th className="text-left px-2 py-1.5 sticky left-0 bg-gypi-surface min-w-[260px]">Concepto</th>
              {p.meses.map((x) => <th key={x} className="text-right px-2 py-1.5 whitespace-nowrap">{nombreMes(x)}</th>)}
              <th className="text-right px-2 py-1.5 whitespace-nowrap">Total</th>
            </tr>
          </thead>
          <tbody>
            {p.filas.map((f) => {
              const fuerte = f.tipo !== "linea";
              return (
                <tr key={f.id} className={`border-t border-gypi-border text-gypi-text ${fuerte ? "font-semibold" : ""} ${f.tipo === "resultado" ? "bg-gypi-surface" : ""}`}>
                  <td className={`pr-2 py-1 sticky left-0 ${f.tipo === "resultado" ? "bg-gypi-surface pl-2" : fuerte ? "bg-gypi-bg pl-2" : "bg-gypi-bg pl-5"}`}>{f.tipo === "linea" ? (f.total >= 0 ? "+ " : "− ") : ""}{f.nombre}</td>
                  {f.valores.map((v, i) => <td key={i} className={`px-2 py-1 text-right font-mono whitespace-nowrap ${fuerte ? (v < 0 ? "text-gypi-red" : "") : color(v)}`}>{sig(v)}</td>)}
                  <td className={`px-2 py-1 text-right font-mono whitespace-nowrap ${fuerte ? (f.total < 0 ? "text-gypi-red" : "") : color(f.total)}`}>{sig(total(f.valores))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TablaPc>
    </div>
  );
}

export default function DelResultadoALaCaja({ ind, puente = null, conDetalle = true, cerradas = new Set(), abrirCerrar = () => {} }) {
  const [mayor, setMayor] = useState(null);
  if (!ind?.filas?.length) return null;
  const { meses, control: c } = ind;
  const visibles = filasVisiblesFlujo(ind.filas, { cerradas, conDetalle });
  const total = (xs) => xs.reduce((s, v) => s + (Number(v) || 0), 0);
  const hayDiferencia = !c.cuadra;
  return (
    <section aria-label="Del resultado a la caja" className="mt-5">
      <h2 className="m-0 mb-1 text-[16px] font-bold text-gypi-text">Del resultado a la caja (todo en pesos)</h2>
      <p className="m-0 mb-2 text-[13px] text-gypi-dim">Cómo el resultado del período termina en la caja y bancos. Si ganaste plata, se ve en más caja, o en más cuentas a cobrar, más stock o inversiones; si perdiste, en menos caja, o en más deudas o préstamos. <span className="text-gypi-green-ink font-semibold">Verde</span> = suma caja, <span className="text-gypi-red font-semibold">rojo</span> = resta. Es el resultado del libro (lo cargado en Finanzas). Tocá una cuenta para ver su Mayor.</p>
      {puente && <Puente p={puente} />}
      <TablaPc titulo="Del resultado a la caja" className="border border-gypi-border rounded-lg">
        <table className="w-full border-collapse text-[13px]" aria-label="Del resultado a la caja">
          <thead>
            <tr className="bg-gypi-surface">
              <th className="text-left px-2 py-1.5 sticky left-0 bg-gypi-surface min-w-[260px]">Concepto</th>
              {meses.map((x) => <th key={x} className="text-right px-2 py-1.5 whitespace-nowrap">{nombreMes(x)}</th>)}
              <th className="text-right px-2 py-1.5 whitespace-nowrap">Total</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-gypi-border text-gypi-dim">
              <td className="px-2 py-1 sticky left-0 bg-gypi-bg">Caja y bancos al empezar el mes</td>
              {meses.map((x, i) => { const v = i ? c.cierre[i - 1] : c.apertura; return <td key={x} className={`px-2 py-1 text-right font-mono ${v < 0 ? "text-gypi-red" : ""}`}>{miles(v)}</td>; })}
              <td />
            </tr>
            {visibles.map((f) => {
              const detalle = f.tipo === "cuenta";
              return (
                <tr key={f.id} className={`border-t border-gypi-border ${detalle ? "text-gypi-dim text-[12px]" : "text-gypi-text"} ${f.tipo === "seccion" ? "bg-gypi-surface font-bold" : ""} ${f.tipo === "linea" ? "font-semibold" : ""}`}>
                  <td className={`pr-2 py-1 sticky left-0 ${f.tipo === "seccion" ? "bg-gypi-surface pl-2" : detalle ? "bg-gypi-bg pl-9" : "bg-gypi-bg pl-5"}`}>
                    {f.tipo === "seccion" ? (
                      <button type="button" className="bg-transparent border-none p-0 font-bold text-gypi-text cursor-pointer text-left" aria-expanded={!cerradas.has(f.id)} onClick={() => abrirCerrar(f.id)}>
                        {cerradas.has(f.id) ? "▸ " : "▾ "}{f.nombre}
                      </button>
                    ) : detalle ? (
                      <button type="button" className="bg-transparent border-none p-0 text-gypi-dim cursor-pointer text-left underline decoration-dotted" onClick={() => setMayor(f)} title="Ver el Mayor de la cuenta">{f.nombre}</button>
                    ) : f.nombre}
                  </td>
                  {f.valores.map((v, i) => <td key={i} className={`px-2 py-1 text-right font-mono whitespace-nowrap ${color(v)}`}>{sig(v)}</td>)}
                  <td className={`px-2 py-1 text-right font-mono whitespace-nowrap font-semibold ${color(f.total)}`}>{sig(f.total)}</td>
                </tr>
              );
            })}
            <tr className="border-t-2 border-gypi-border bg-gypi-surface font-bold text-gypi-text">
              <td className="px-2 py-1.5 sticky left-0 bg-gypi-surface">Variación de caja y bancos</td>
              {c.explicado.map((v, i) => <td key={i} className={`px-2 py-1.5 text-right font-mono whitespace-nowrap ${color(v)}`}>{miles(v)}</td>)}
              <td className={`px-2 py-1.5 text-right font-mono ${color(total(c.explicado))}`}>{miles(total(c.explicado))}</td>
            </tr>
            {hayDiferencia && (
              <tr className="border-t border-gypi-border text-gypi-amber-ink">
                <td className="px-2 py-1 sticky left-0 bg-gypi-bg">⚠ Diferencia con el flujo</td>
                {c.diferencia.map((v, i) => <td key={i} className="px-2 py-1 text-right font-mono whitespace-nowrap">{sig(v)}</td>)}
                <td className="px-2 py-1 text-right font-mono">{sig(total(c.diferencia))}</td>
              </tr>
            )}
            <tr className="border-t border-gypi-border font-semibold text-gypi-text">
              <td className="px-2 py-1.5 sticky left-0 bg-gypi-bg">Caja y bancos al cerrar el mes</td>
              {c.cierre.map((v, i) => <td key={i} className={`px-2 py-1.5 text-right font-mono whitespace-nowrap ${v < 0 ? "text-gypi-red" : ""}`}>{miles(v)}</td>)}
              <td />
            </tr>
          </tbody>
        </table>
      </TablaPc>
      <p className={`m-0 mt-2 text-[14px] font-semibold ${c.cuadra ? "text-gypi-green-ink" : "text-gypi-amber-ink"}`}>
        {c.cuadra
          ? "✓ Cierra: el resultado, con sus ajustes, explica todo lo que cambió la caja y bancos."
          : "⚠ No cierra del todo: hay operaciones que mueven la caja con un asiento que no balancea. Revisalas en Finanzas → Mayor."}
      </p>
      {mayor && <MayorDeCuenta fila={mayor} meses={meses} onCerrar={() => setMayor(null)} />}
    </section>
  );
}
