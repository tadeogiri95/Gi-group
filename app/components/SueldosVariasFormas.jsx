'use client';
// app/components/SueldosVariasFormas.jsx — Finanzas → Sueldos → liquidación →
// "🧩 Varias formas" (27/12, cambio 2 del plan de integración; pedido de
// Tadeo). Reglas en app/lib/sueldosFormas.js; guarda con /api/finanzas/sueldos
// accion "pagar_formas".
//
// Una grilla: los empleados en filas y las formas de pago en columnas (una
// caja o banco, o "lo paga un cliente"). Cada forma paga parte de varios
// sueldos y cada sueldo se completa con varias formas. Ej.: un cliente que
// nos debe $ 3 M transfiere $ 500.000 a 6 empleados ("Repartir en partes
// iguales" entre los tildados) y la segunda columna, efectivo, "Completa lo
// que falta". Abajo de cada columna, lo repartido y lo que queda sin repartir.
import { useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { hoyAr, plata } from "../lib/finanzasOperaciones";
import { cuentasParaPagar } from "../lib/finanzasPagos";
import { FORMAS_SUELDO, MAX_FORMAS, completarConForma, formaVacia, montoDe, repartirIgual, resumenFormas } from "../lib/sueldosFormas";
import { SelectBuscable } from "./ui";
import { useToast } from "./ui/Toast";
import { AvisoCliente } from "./FinanzasPagosComun";

async function postFormas(body) {
  const res = await apiFetch("/api/finanzas/sueldos", { method: "POST", body: JSON.stringify({ accion: "pagar_formas", ...body }) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || "No se pudo guardar");
  return d;
}

/**
 * @param {{ datos: object, liquidacion: object, pendientes: { empleado_id: string, nombre: string, falta: number }[], onCancelar: Function, onHecho: Function }} props
 */
export default function SueldosVariasFormas({ datos, liquidacion, pendientes, onCancelar, onHecho }) {
  const toast = useToast();
  const { cajas, bancos } = useMemo(() => cuentasParaPagar(datos.tesoreria || []), [datos.tesoreria]);
  const lugares = [...bancos, ...cajas];
  const clientes = datos.clientes || [];
  const [fecha, setFecha] = useState(hoyAr());
  const [formas, setFormas] = useState(() => [formaVacia("caja", 1)]);
  const [tildados, setTildados] = useState(() => pendientes.map((p) => String(p.empleado_id)));
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const res = useMemo(() => resumenFormas(formas, pendientes), [formas, pendientes]);
  const pagos = formas.reduce((s, f) => s + pendientes.filter((p) => montoDe(f, p.empleado_id) > 0).length, 0);

  const cambiar = (i, cambios) => setFormas((x) => x.map((f, j) => (j === i ? { ...f, ...cambios } : f)));
  const monto = (i, emp, v) => setFormas((x) => x.map((f, j) => (j === i ? { ...f, montos: { ...f.montos, [emp]: v } } : f)));
  const agregar = (tipo) => setFormas((x) => (x.length >= MAX_FORMAS ? x : [...x, formaVacia(tipo, Math.max(0, ...x.map((f) => f.id)) + 1)]));
  const quitar = (i) => setFormas((x) => x.filter((_, j) => j !== i));
  const tildar = (emp, si) => setTildados((x) => (si ? [...new Set([...x, emp])] : x.filter((e) => e !== emp)));
  const nombreForma = (f) => (f.tipo === "cliente"
    ? clientes.find((c) => String(c.id) === String(f.cliente_id))?.nombre || FORMAS_SUELDO.cliente
    : lugares.find((t) => t.cuenta === f.cuenta)?.nombre || FORMAS_SUELDO.caja);

  async function pagar() {
    setError(null);
    setGuardando(true);
    try {
      const d = await postFormas({
        id: liquidacion.id, fecha,
        formas: formas.map((f) => ({ tipo: f.tipo, cuenta: f.cuenta || null, cliente_id: f.cliente_id ? Number(f.cliente_id) : null, montos: f.montos })),
      });
      toast.success(`Sueldos pagados: ${d.pagos} pago${d.pagos === 1 ? "" : "s"} al libro`);
      onHecho();
    } catch (e) {
      setError(e.message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <fieldset className="border border-gypi-border rounded-lg p-2 m-0 flex flex-col gap-2" data-testid="sueldos-varias-formas">
      <legend className="text-[13px] font-semibold px-1">🧩 Pagar con varias formas</legend>
      <p className="m-0 text-[13px] text-gypi-dim">
        Cada columna es una forma de pago y se puede repartir entre varios empleados. Cada sueldo se completa con las columnas que haga falta.
      </p>
      <div className="flex flex-wrap gap-2 items-end">
        <label className="flex flex-col gap-1 text-[13px] font-semibold">Fecha del pago
          <input type="date" className="g-input" aria-label="Fecha del pago" value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} />
        </label>
        <button type="button" className="g-btn g-btn-secondary min-h-[44px]" disabled={formas.length >= MAX_FORMAS} onClick={() => agregar("caja")}>＋ Caja o banco</button>
        {clientes.length > 0 && (
          <button type="button" className="g-btn g-btn-secondary min-h-[44px]" disabled={formas.length >= MAX_FORMAS} onClick={() => agregar("cliente")}>＋ Lo paga un cliente</button>
        )}
      </div>

      <div className="overflow-x-auto max-h-[55vh] overflow-y-auto border border-gypi-border rounded-lg">
        <table className="text-[13px] border-collapse min-w-full">
          <thead>
            <tr className="align-top">
              <th className="sticky left-0 z-10 bg-gypi-surface text-left p-2 min-w-[170px]">Empleado</th>
              {formas.map((f, i) => (
                <th key={f.id} className="p-2 min-w-[190px] text-left font-normal border-l border-gypi-border">
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className="font-semibold">{f.tipo === "cliente" ? "🤝 Lo paga un cliente" : "💰 Caja o banco"}</span>
                    {formas.length > 1 && (
                      <button type="button" className="g-btn g-btn-secondary min-h-[44px] min-w-[44px]" aria-label={`Quitar la forma ${i + 1}`} onClick={() => quitar(i)}>✕</button>
                    )}
                  </div>
                  {f.tipo === "cliente" ? (
                    <SelectBuscable className="g-input w-full" aria-label={`Cliente que paga (forma ${i + 1})`} value={f.cliente_id} onChange={(e) => cambiar(i, { cliente_id: e.target.value })}>
                      <option value="">Elegí el cliente…</option>
                      {clientes.map((c) => <option key={c.id} value={String(c.id)}>{c.nombre}{c.saldo != null ? ` · debe ${plata(Math.max(0, c.saldo))}` : ""}</option>)}
                    </SelectBuscable>
                  ) : (
                    <SelectBuscable className="g-input w-full" aria-label={`Caja o banco (forma ${i + 1})`} value={f.cuenta} onChange={(e) => cambiar(i, { cuenta: e.target.value })}>
                      <option value="">Elegí la caja o el banco…</option>
                      {lugares.map((t) => <option key={t.cuenta} value={t.cuenta}>{t.nombre}</option>)}
                    </SelectBuscable>
                  )}
                  <input className="g-input w-full mt-1 text-right font-mono" inputMode="decimal" aria-label={`Monto total de la forma ${i + 1}`} placeholder="Monto total (opcional)"
                    value={f.total} onChange={(e) => cambiar(i, { total: e.target.value })} />
                  <div className="flex flex-wrap gap-1 mt-1">
                    <button type="button" className="g-btn g-btn-secondary min-h-[44px] flex-1" disabled={!res.porForma[i]?.total || !tildados.length}
                      title="Reparte el monto total en partes iguales entre los empleados tildados" onClick={() => cambiar(i, { montos: repartirIgual(formas, i, pendientes, tildados) })}>
                      ➗ Partes iguales
                    </button>
                    <button type="button" className="g-btn g-btn-secondary min-h-[44px] flex-1" title="Pone en esta columna lo que le falta a cada uno después de las otras"
                      onClick={() => cambiar(i, { montos: completarConForma(formas, i, pendientes) })}>
                      ✓ Lo que falta
                    </button>
                  </div>
                  {f.tipo === "cliente" && f.cliente_id && (
                    <AvisoCliente cliente={clientes.find((c) => String(c.id) === String(f.cliente_id))} importe={res.porForma[i]?.repartido || 0} />
                  )}
                </th>
              ))}
              <th className="p-2 text-right min-w-[110px] border-l border-gypi-border">Queda</th>
            </tr>
          </thead>
          <tbody>
            {pendientes.map((p) => {
              const r = res.porEmpleado[p.empleado_id] || { queda: p.falta };
              return (
                <tr key={p.empleado_id} className="border-t border-gypi-border">
                  <td className="sticky left-0 z-10 bg-gypi-surface p-2">
                    <label className="flex items-center gap-2 min-h-[44px] cursor-pointer">
                      <input type="checkbox" checked={tildados.includes(String(p.empleado_id))} onChange={(e) => tildar(String(p.empleado_id), e.target.checked)}
                        aria-label={`Incluir a ${p.nombre} al repartir en partes iguales`} />
                      <span className="flex flex-col">
                        <span className="font-semibold">{p.nombre}</span>
                        <span className="text-gypi-dim">falta {plata(p.falta)}</span>
                      </span>
                    </label>
                  </td>
                  {formas.map((f, i) => (
                    <td key={f.id} className="p-2 border-l border-gypi-border">
                      <input className="g-input w-full text-right font-mono" inputMode="decimal" aria-label={`${p.nombre}: importe de ${nombreForma(f)}`}
                        value={f.montos[p.empleado_id] ?? ""} onChange={(e) => monto(i, p.empleado_id, e.target.value)} />
                    </td>
                  ))}
                  <td className={`p-2 text-right font-mono border-l border-gypi-border ${r.queda < -0.009 ? "text-gypi-red font-semibold" : r.queda <= 0.009 ? "text-gypi-green font-semibold" : "text-gypi-dim"}`}>
                    {r.queda < -0.009 ? `${plata(-r.queda)} de más` : r.queda <= 0.009 ? "✓ pagado" : plata(r.queda)}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-gypi-border align-top">
              <td className="sticky left-0 z-10 bg-gypi-surface p-2 font-semibold">Repartido</td>
              {formas.map((f, i) => {
                const x = res.porForma[i];
                return (
                  <td key={f.id} className="p-2 border-l border-gypi-border text-right">
                    <div className="font-mono font-semibold">{plata(x.repartido)}</div>
                    {x.sinRepartir != null && Math.abs(x.sinRepartir) > 0.009 && (
                      <div className={x.sinRepartir < 0 ? "text-gypi-red" : "text-gypi-amber-ink"}>
                        {x.sinRepartir < 0 ? `${plata(-x.sinRepartir)} más que el total` : `${plata(x.sinRepartir)} sin repartir`}
                      </div>
                    )}
                  </td>
                );
              })}
              <td className="p-2 border-l border-gypi-border" />
            </tr>
          </tfoot>
        </table>
      </div>

      {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="g-btn g-btn-secondary flex-1 min-h-[44px]" disabled={guardando} onClick={onCancelar}>Volver al pago simple</button>
        <button type="button" className="g-btn g-btn-primary flex-1 min-h-[44px]" disabled={guardando || !(res.total > 0)} onClick={pagar}>
          {guardando ? "Pagando…" : `💸 Pagar ${plata(res.total)} (${pagos} pago${pagos === 1 ? "" : "s"})`}
        </button>
      </div>
    </fieldset>
  );
}
