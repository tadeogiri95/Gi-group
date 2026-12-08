'use client';
// app/components/FinanzasCorregir.jsx — ✏ Corregir un movimiento (pedido de
// Tadeo del 12/11; reglas en app/lib/finanzasCorregir.js). Se usa en el
// detalle de Movimientos y en la ficha de cada caja o banco.
//
// Desde el 19/11 (migración 199) se corrige en su lugar: fecha, importe,
// cuentas, descripción y referencia, y queda en el historial qué cambió,
// quién y cuándo. Sin la 199, la vieja queda anulada y se carga una nueva.
// 07/12: también de quién es (cliente o proveedor) y, en un ingreso, repartirlo
// entre varios clientes por porcentaje (FinanzasQuienEs.jsx).
import { useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { SelectBuscable } from "./ui";
import AvisoRepetidos, { repetidosDe } from "./FinanzasAvisoRepetidos";
import { useToast } from "./ui/Toast";
import { ElegirQuien, RepartoClientes, pctIguales, valorQuien } from "./FinanzasQuienEs";
import { numeroPct, porQueNoRepartir, problemaReparto } from "../lib/finanzasReparto";

function campo(label, input) {
  return (
    <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-text">
      {label}
      {input}
    </label>
  );
}

const importeTexto = (n) => String(Math.round((Number(n) || 0) * 100) / 100).replace(".", ",");
const leerImporte = (s) => {
  const t = String(s ?? "").trim().replace(/\s/g, "");
  if (!t) return NaN;
  // "1.234.567,89" o "1234567,89" o "1234567.89"
  const limpio = /,\d{1,2}$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  return Number(limpio);
};

/**
 * Qué pasa con la corrección según de dónde salió la operación (06/12: lo del
 * libro, los saldos iniciales y el S.O.S también se corrigen acá).
 * espejo = el libro ya es copia completa de Gypi.
 */
export function avisoCorreccion(op, { espejo = false } = {}) {
  if (op?.origen === "libro" && !espejo) return "En tu planilla del libro sigue como estaba. Si volvés a pasar el histórico, Gypi se queda con esta corrección; solo si cambiás ese renglón en el libro, gana lo del libro.";
  if (op?.origen === "saldo_inicial" && !espejo) return "Ojo: si volvés a pasar el histórico del libro, la apertura se arma de nuevo y esta corrección se pierde.";
  if (op?.origen === "sos") return "Si volvés a importar el mismo CSV del S.O.S, esta compra no se carga de nuevo.";
  return null;
}

/** Las listas de clientes, proveedores y cajas: las de la pantalla, o se leen una vez. */
function useQuienes({ clientes, proveedores, tesoreria }) {
  const tiene = Boolean(clientes?.length && proveedores?.length && tesoreria?.length);
  const [leidas, setLeidas] = useState(null);
  useEffect(() => {
    if (tiene) return undefined;
    let vivo = true;
    apiFetch("/api/finanzas/operaciones?quienes=1").then((r) => (r.ok ? r.json() : null)).then((d) => { if (vivo && d) setLeidas(d); }).catch(() => {});
    return () => { vivo = false; };
  }, [tiene]);
  if (tiene) return { clientes, proveedores, tesoreria, listas: true };
  return { clientes: leidas?.clientes || clientes || [], proveedores: leidas?.proveedores || proveedores || [], tesoreria: leidas?.tesoreria || tesoreria || [], listas: Boolean(leidas) };
}

export default function CorregirOperacion({ op, cuentas = [], espejo = false, clientes: clientesPantalla = null, proveedores: proveedoresPantalla = null, tesoreria: tesoreriaPantalla = null, onCancelar, onCorregida }) {
  const toast = useToast();
  const { clientes, proveedores, tesoreria, listas } = useQuienes({ clientes: clientesPantalla, proveedores: proveedoresPantalla, tesoreria: tesoreriaPantalla });
  const quienInicial = { cliente_id: op.cliente_id ?? null, proveedor_id: op.proveedor_id ?? null, entidad: op.entidad || "" };
  const [quien, setQuien] = useState(quienInicial);
  const [reparto, setReparto] = useState(null);
  const cajas = tesoreria.map((t) => t.cuenta);
  const ingreso = cajas.includes(op.cuenta_debe);
  const sePuedeRepartir = listas && !porQueNoRepartir(op, cajas);
  const [f, setF] = useState({
    fecha: op.fecha, total: importeTexto(op.total), cuenta_debe: op.cuenta_debe, cuenta_haber: op.cuenta_haber,
    descripcion: op.descripcion || "", referencia: op.referencia || "", tipo_cambio: op.tipo_cambio ? String(op.tipo_cambio) : "",
  });
  const [guardando, setGuardando] = useState(false);
  const [repetidos, setRepetidos] = useState(null);
  const cambiar = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const nombreCuenta = (c) => cuentas.find((x) => x.codigo === c)?.nombre || c;
  const opciones = (actual) => [
    ...cuentas.filter((c) => c.activa !== false || c.codigo === actual),
    ...(actual && !cuentas.some((c) => c.codigo === actual) ? [{ codigo: actual, nombre: actual }] : []),
  ];

  const cambioQuien = valorQuien(quien) !== valorQuien(quienInicial);
  const cambioResto = f.fecha !== op.fecha || leerImporte(f.total) !== Math.round((Number(op.total) || 0) * 100) / 100
    || f.cuenta_debe !== op.cuenta_debe || f.cuenta_haber !== op.cuenta_haber || f.descripcion !== (op.descripcion || "")
    || f.referencia !== (op.referencia || "") || (op.moneda === "USD" && leerImporte(f.tipo_cambio) !== Number(op.tipo_cambio));

  // 07/12: repartir entre clientes (después de lo demás, si también cambió)
  async function repartir() {
    const res = await apiFetch("/api/finanzas/operaciones", { method: "POST", body: JSON.stringify({ accion: "repartir", id: op.id, partes: reparto.map((p) => ({ cliente_id: Number(p.cliente_id), pct: numeroPct(p.pct) })) }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || "No se pudo repartir");
    toast.success(`✅ Repartido entre ${d.partes} clientes: queda un movimiento por cliente`);
    onCorregida(d.operacion);
  }

  async function guardar(confirmarRepetido = false) {
    const total = leerImporte(f.total);
    if (!(total > 0)) { toast.error("El importe tiene que ser mayor a cero"); return; }
    if (reparto && problemaReparto(reparto)) { toast.error(problemaReparto(reparto)); return; }
    setGuardando(true);
    try {
      if (reparto && !cambioResto) { await repartir(); return; }
      const cambios = { fecha: f.fecha, total, cuenta_debe: f.cuenta_debe, cuenta_haber: f.cuenta_haber, descripcion: f.descripcion, referencia: f.referencia };
      if (op.moneda === "USD") cambios.tipo_cambio = leerImporte(f.tipo_cambio);
      if (cambioQuien && !reparto) {
        cambios.quien = quien.cliente_id ? { cliente_id: quien.cliente_id } : quien.proveedor_id ? { proveedor_id: quien.proveedor_id } : valorQuien(quien) === "t" ? { entidad: quien.entidad } : {};
      }
      const res = await apiFetch("/api/finanzas/operaciones", { method: "POST", body: JSON.stringify({ accion: "corregir", id: op.id, cambios, confirmar_repetido: confirmarRepetido }) });
      const d = await res.json().catch(() => ({}));
      const rep = repetidosDe(res.status, d);
      if (rep) { setRepetidos(rep); return; }
      if (!res.ok) throw new Error(d.error || "No se pudo corregir");
      // Sin la 199 la corregida es otra operación: el reparto va sobre esa
      if (reparto) {
        if (d.operacion?.id && d.operacion.id !== op.id) throw new Error("Se corrigió, pero para repartirla abrí de nuevo el movimiento corregido.");
        await repartir();
        return;
      }
      toast.success(d.en_su_lugar ? "✅ Corregida: el cambio queda en el historial" : "✅ Corregida: la anterior queda anulada");
      if (d.aviso) toast.info(d.aviso);
      onCorregida(d.operacion);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <section aria-label="Corregir la operación" className="rounded-lg border border-gypi-border bg-gypi-surface p-3 flex flex-col gap-2">
      <p className="m-0 text-[13px] text-gypi-dim">Se corrige esta misma operación. Lo que cambies queda en el 🕓 Historial, con quién y cuándo.</p>
      {avisoCorreccion(op, { espejo }) && <p className="m-0 text-[12px] text-gypi-amber-ink">{avisoCorreccion(op, { espejo })}</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {campo("Fecha", <input type="date" className="g-input w-full" value={f.fecha} onChange={cambiar("fecha")} />)}
        {campo(`Importe${op.moneda === "USD" ? " en dólares" : ""}`, <input inputMode="decimal" className="g-input w-full font-mono" value={f.total} onChange={cambiar("total")} />)}
        {op.moneda === "USD" && campo("Tipo de cambio", <input inputMode="decimal" className="g-input w-full font-mono" value={f.tipo_cambio} onChange={cambiar("tipo_cambio")} />)}
        {campo("Debe (entra a)", (
          <SelectBuscable className="g-input w-full" value={f.cuenta_debe} onChange={cambiar("cuenta_debe")} aria-label="Cuenta del debe">
            {opciones(f.cuenta_debe).map((c) => <option key={c.codigo} value={c.codigo}>{c.nombre}</option>)}
          </SelectBuscable>
        ))}
        {campo("Haber (sale de)", (
          <SelectBuscable className="g-input w-full" value={f.cuenta_haber} onChange={cambiar("cuenta_haber")} aria-label="Cuenta del haber">
            {opciones(f.cuenta_haber).map((c) => <option key={c.codigo} value={c.codigo}>{c.nombre}</option>)}
          </SelectBuscable>
        ))}
      </div>
      {reparto ? (
        <RepartoClientes importe={leerImporte(f.total) || 0} moneda={op.moneda || "ARS"} partes={reparto} clientes={clientes} onChange={setReparto} />
      ) : (
        <div className="flex flex-col gap-1">
          {campo("Cliente o proveedor", (
            <ElegirQuien aria-label="Cliente o proveedor" fila={{ ...quien, importe: ingreso ? 1 : -1 }} clientes={clientes} proveedores={proveedores}
              onChange={setQuien} />
          ))}
          {sePuedeRepartir && (
            <button type="button" className="g-btn g-btn-secondary self-start !py-0.5 !px-2 text-[12px]"
              onClick={() => { const p = pctIguales(2); setReparto([{ cliente_id: quien.cliente_id ? String(quien.cliente_id) : "", pct: p[0] }, { cliente_id: "", pct: p[1] }]); }}>
              ➗ Repartir entre clientes
            </button>
          )}
        </div>
      )}
      {campo("Descripción", <input className="g-input w-full" value={f.descripcion} maxLength={500} onChange={cambiar("descripcion")} />)}
      {campo("Referencia", <input className="g-input w-full" value={f.referencia} maxLength={120} onChange={cambiar("referencia")} />)}
      {(f.cuenta_debe !== op.cuenta_debe || f.cuenta_haber !== op.cuenta_haber) && (
        <p className="m-0 text-[12px] text-gypi-dim">Queda: entra a {nombreCuenta(f.cuenta_debe)} y sale de {nombreCuenta(f.cuenta_haber)}.</p>
      )}
      {repetidos
        ? <AvisoRepetidos repetidos={repetidos} ocupado={guardando} textoIgual="Es otro distinto, corregirla igual" onCargarIgual={() => guardar(true)} onCancelar={() => setRepetidos(null)} />
        : (
          <div className="flex justify-end gap-2">
            <button type="button" className="g-btn g-btn-secondary" onClick={onCancelar}>Cancelar</button>
            <button type="button" className="g-btn g-btn-primary" disabled={guardando} onClick={() => guardar()}>{guardando ? "Guardando…" : "Guardar corrección"}</button>
          </div>
        )}
    </section>
  );
}
