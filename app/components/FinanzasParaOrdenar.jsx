'use client';
// app/components/FinanzasParaOrdenar.jsx — A3 de la auditoría del 17/12: la
// bandeja "Asientos para ordenar", arriba de Finanzas → 📆 Devengamiento.
// Reglas en app/lib/finanzasParaOrdenar.js; datos de /api/finanzas/para-ordenar.
//
// Cada proveedor que cobró sin factura devengada es una tarjeta con dos
// salidas: 🧾 Devengar como gasto (concepto y mes, viene marcado) o ⏳ Es un
// anticipo. Si no hay nada, no se muestra.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { plata } from "../lib/finanzasOperaciones";
import { conOpId, olvidarOp } from "../lib/operacionUnica";
import { gastoParaDevengar } from "../lib/finanzasSinDevengar";
import { SelectBuscable } from "./ui";
import { useToast } from "./ui/Toast";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const textoMes = (mes) => (/^\d{4}-\d{2}$/.test(String(mes || "")) ? `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}` : "");
const fechaCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");

async function postJson(url, body) {
  const res = await apiFetch(url, { method: "POST", body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || "No se pudo guardar");
  return d;
}

/** Una tarjeta: el proveedor, cuánto tiene a favor y las dos salidas. */
function Tarjeta({ it, conceptos, centros, onListo }) {
  const toast = useToast();
  const [tipo, setTipo] = useState(conceptos.some((c) => c.codigo === it.fin_tipo) ? it.fin_tipo : "");
  const [mes, setMes] = useState(String(it.ultimo_pago || "").slice(0, 7));
  const [centro, setCentro] = useState("");
  const [haciendo, setHaciendo] = useState(null);
  const elegido = conceptos.find((c) => c.codigo === tipo);
  const falta = !elegido ? "Elegí el concepto" : elegido.pide_cc && !centro ? "Elegí el centro de costo" : null;

  async function devengar() {
    if (falta) { toast.error(falta); return; }
    setHaciendo("gasto");
    const canal = `para-ordenar-${it.proveedor_id}`;
    try {
      const gasto = gastoParaDevengar({ proveedor: it.proveedor_id, dev_tipo: tipo, dev_mes: mes, dev_centro: centro }, { falta: it.a_favor },
        { fecha: it.ultimo_pago, tipos: conceptos, descripcion: "Devengado desde Asientos para ordenar (pago sin factura)" });
      await postJson("/api/finanzas/operaciones", conOpId(canal, { accion: "gasto", gasto }));
      olvidarOp(canal);
      toast.success(`Listo: ${elegido.nombre || elegido.codigo} de ${it.nombre} quedó devengado`);
      onListo();
    } catch (e) {
      toast.error(e.message);
      setHaciendo(null);
    }
  }
  async function anticipo() {
    setHaciendo("anticipo");
    try {
      await postJson("/api/finanzas/para-ordenar", { accion: "anticipo", proveedor_id: it.proveedor_id, monto: it.a_favor });
      toast.success(`${it.nombre}: queda como anticipo hasta que llegue la factura`);
      onListo();
    } catch (e) {
      toast.error(e.message);
      setHaciendo(null);
    }
  }

  const ocupado = Boolean(haciendo);
  return (
    <li className="rounded-xl border border-gypi-border bg-gypi-surface p-3 flex flex-col gap-2" aria-label={`Para ordenar: ${it.nombre}`}>
      <div className="flex flex-wrap items-baseline gap-2">
        <b className="text-[15px] flex-1 min-w-[160px]">{it.nombre}</b>
        <span className="rounded-full px-2.5 py-1 text-[12px] font-bold bg-gypi-amber/15 text-gypi-amber-ink font-mono">{plata(it.a_favor, "ARS")} a favor</span>
      </div>
      <div className="text-[13px] text-gypi-dim">Se le pagó más de lo devengado. Último pago: {fechaCorta(it.ultimo_pago)}.</div>
      <div className="flex flex-wrap gap-2 items-end">
        <label className="flex flex-col gap-1 text-[12px] font-semibold text-gypi-dim flex-1 min-w-[200px]">
          Concepto del gasto
          <SelectBuscable className="g-input" aria-label={`Concepto del gasto de ${it.nombre}`} value={tipo} disabled={ocupado} onChange={(e) => { setTipo(e.target.value); setCentro(""); }}>
            <option value="">Elegí el concepto (luz, honorarios…)</option>
            {conceptos.map((t) => <option key={t.codigo} value={t.codigo}>{t.nombre || t.codigo}</option>)}
          </SelectBuscable>
        </label>
        <label className="flex flex-col gap-1 text-[12px] font-semibold text-gypi-dim">
          Mes del gasto
          <input type="month" className="g-input" aria-label={`Mes del gasto de ${it.nombre}`} value={mes} disabled={ocupado} onChange={(e) => e.target.value && setMes(e.target.value)} />
        </label>
        {elegido?.pide_cc && (
          <label className="flex flex-col gap-1 text-[12px] font-semibold text-gypi-dim min-w-[160px]">
            Centro de costo
            <select className="g-input" aria-label={`Centro de costo de ${it.nombre}`} value={centro} disabled={ocupado} onChange={(e) => setCentro(e.target.value)}>
              <option value="">Elegí el centro</option>
              {centros.map((c) => <option key={c.codigo} value={c.codigo}>{c.nombre || c.codigo}</option>)}
            </select>
          </label>
        )}
      </div>
      {elegido && (
        <div className="text-[12.5px] text-gypi-text">
          Queda: {elegido.nombre || elegido.codigo} ({textoMes(mes)}) a Proveedores · {it.nombre}: <b className="font-mono">{plata(it.a_favor, "ARS")}</b>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="g-btn g-btn-primary min-h-[44px] flex-1" disabled={ocupado} onClick={devengar}>
          {haciendo === "gasto" ? "Devengando…" : "🧾 Devengar como gasto"}
        </button>
        <button type="button" className="g-btn g-btn-secondary min-h-[44px] flex-1" disabled={ocupado} onClick={anticipo}>
          {haciendo === "anticipo" ? "Guardando…" : "⏳ Es un anticipo"}
        </button>
      </div>
    </li>
  );
}

/** La bandeja entera. Sin nada para ordenar (o si falla la lectura), no se ve. */
export default function FinanzasParaOrdenar({ onCambio = null }) {
  const [datos, setDatos] = useState(null);
  const cargar = useCallback(async () => {
    try {
      const res = await apiFetch("/api/finanzas/para-ordenar");
      const d = await res.json().catch(() => ({}));
      setDatos(res.ok && Array.isArray(d.items) ? d : null);
    } catch {
      setDatos(null);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  if (!datos?.items?.length) return null;
  const total = datos.items.reduce((s, x) => s + x.a_favor, 0);
  const listo = () => { cargar(); onCambio?.(); };
  return (
    <section aria-label="Asientos para ordenar" className="rounded-lg border border-gypi-amber/40 bg-gypi-amber/10 p-3 flex flex-col gap-2">
      <b>🧹 Asientos para ordenar ({datos.items.length})</b>
      <p className="m-0 text-[13px] text-gypi-text">
        A {datos.items.length === 1 ? "este proveedor se le pagó" : "estos proveedores se les pagó"} sin la factura devengada ({plata(total, "ARS")} en total).
        Si es un gasto, devengalo para que aparezca en Resultados; si la factura llega después, marcalo como anticipo.
      </p>
      <ul className="list-none m-0 p-0 flex flex-col gap-2">
        {datos.items.map((it) => (
          <Tarjeta key={it.proveedor_id} it={it} conceptos={datos.conceptos || []} centros={datos.centros || []} onListo={listo} />
        ))}
      </ul>
    </section>
  );
}
