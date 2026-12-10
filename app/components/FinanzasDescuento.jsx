'use client';
// app/components/FinanzasDescuento.jsx — 🏷 Descuento a un cliente (10/12,
// pedido de Tadeo: "cargar descuentos en la cuenta corriente de los
// clientes, ya sea por OT o a la cuenta en general"). Se abre desde la ficha
// del cliente (Finanzas → Clientes). Reglas en app/lib/finanzasDescuentos.js;
// guarda con /api/finanzas/clientes { accion: "descuento" }.
//
// Con OT: baja lo que falta de esa OT y se puede poner en % de su valor.
// Sin OT: baja la cuenta del cliente en general. ✏ Corregir abre el mismo
// formulario con lo cargado y reemplaza el de antes.
import { useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { conOpId, olvidarOp } from "../lib/operacionUnica";
import { hoyAr, numero, plata } from "../lib/finanzasOperaciones";
import { clienteDeOt } from "../lib/finanzasClientes";
import { MAX_MOTIVO_DESCUENTO, importeDePct, motivoDe } from "../lib/finanzasDescuentos";
import { Chip, Modal, SelectBuscable } from "./ui";
import { useToast } from "./ui/Toast";

const campo = (label, input, extra = "") => <label className={`flex flex-col gap-1 text-[13px] font-semibold text-gypi-text ${extra}`}>{label}{input}</label>;
const nombreOt = (p) => [p.ot, p.cliente, p.obra].filter(Boolean).join(" · ");

/**
 * @param {{ cliente: object, datos: { proyectos: object[], clientes: object[] }, ots?: object[], corregir?: object|null, onCerrar: Function, onHecho: Function }} p
 *   ots: las OT del cliente con su valor y saldo (resumirCliente), para el % y lo que falta
 *   corregir: la operación del descuento a corregir
 */
export default function Descuento({ cliente, datos, ots = [], corregir = null, onCerrar, onHecho }) {
  const toast = useToast();
  const [fecha, setFecha] = useState(corregir?.fecha || hoyAr());
  const [ot, setOt] = useState(corregir?.proyecto_id ? String(corregir.proyecto_id) : "");
  const [modo, setModo] = useState("importe");
  const [importe, setImporte] = useState(corregir ? String(corregir.total_ars ?? corregir.total ?? "").replace(".", ",") : "");
  const [pct, setPct] = useState("");
  const [motivo, setMotivo] = useState(corregir ? motivoDe(corregir) : "");
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);

  const otsCliente = useMemo(() => {
    const mias = (datos?.proyectos || []).filter((p) => clienteDeOt(p, datos.clientes || []) === Number(cliente.id));
    return mias.length ? mias : datos?.proyectos || [];
  }, [datos, cliente]);
  const deOt = useMemo(() => new Map(ots.map((o) => [String(o.proyecto_id), o])), [ots]);
  const elegida = ot ? deOt.get(ot) : null;
  const total = modo === "pct" ? importeDePct(elegida?.valor, numero(pct)) : numero(importe);
  const elegirOt = (v) => {
    setOt(v);
    if (!v) setModo("importe");
  };

  async function guardar() {
    setError(null);
    setGuardando(true);
    try {
      const pedido = { accion: "descuento", cliente_id: cliente.id, fecha, proyecto_id: ot ? Number(ot) : null, importe: total, motivo, ...(corregir ? { corrige: corregir.id } : {}) };
      const res = await apiFetch("/api/finanzas/clientes", { method: "POST", body: JSON.stringify(corregir ? pedido : conOpId("fin-descuento", pedido)) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudo guardar");
      if (!corregir) olvidarOp("fin-descuento");
      toast.success(`${corregir ? "Descuento corregido" : "Descuento cargado"}: ${plata(d.total, "ARS")}${d.cuenta_creada ? " (se creó la cuenta Descuentos otorgados)" : ""}`);
      onHecho();
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }

  return (
    <Modal open onClose={onCerrar} title={corregir ? `✏ Corregir el descuento a ${cliente.nombre}` : `🏷 Descuento a ${cliente.nombre}`} maxWidth={560}>
      <div className="flex flex-col gap-3">
        <p className="m-0 text-[12px] text-gypi-dim">
          Baja lo que debe el cliente. Con OT, baja lo que falta de esa OT; sin OT, la cuenta en general. En Resultados resta de los ingresos (Descuentos y notas de crédito).
          {corregir ? " Al guardar, el descuento de antes queda anulado y entra este en su lugar." : ""}
        </p>
        <div className="flex flex-wrap gap-2">
          {campo("Fecha", <input type="date" className="g-input" aria-label="Fecha del descuento" value={fecha} onChange={(e) => setFecha(e.target.value)} />)}
          {campo("OT (opcional)", (
            <SelectBuscable className="g-input w-full" aria-label="OT del descuento" value={ot} onChange={(e) => elegirOt(e.target.value)}>
              <option value="">Sin OT (a la cuenta en general)</option>
              {otsCliente.slice(0, 300).map((p) => <option key={p.id} value={p.id}>{nombreOt(p)}</option>)}
            </SelectBuscable>
          ), "flex-1 min-w-[200px]")}
        </div>
        {elegida && (
          <p className="m-0 text-[13px] text-gypi-dim">
            Valor de la OT {plata(elegida.valor, "ARS")}{elegida.lleva_iva ? " (con IVA)" : ""} · falta cobrar {plata(elegida.saldo, "ARS")}
          </p>
        )}
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Cómo se carga el descuento">
          <Chip active={modo === "importe"} onClick={() => setModo("importe")}>En pesos</Chip>
          <Chip active={modo === "pct"} onClick={() => elegida && setModo("pct")} disabled={!elegida}>En % de la OT</Chip>
        </div>
        <div className="flex flex-wrap gap-2 items-end">
          {modo === "pct"
            ? campo("Porcentaje", <input className="g-input w-[100px] text-right font-mono" inputMode="decimal" aria-label="Porcentaje del descuento" value={pct} onChange={(e) => setPct(e.target.value)} />)
            : campo("Importe", <input className="g-input w-[160px] text-right font-mono" inputMode="decimal" aria-label="Importe del descuento" value={importe} onChange={(e) => setImporte(e.target.value)} />)}
          {modo === "pct" && <p className="m-0 pb-2 text-[14px]">= <b className="font-mono">{plata(total, "ARS")}</b></p>}
        </div>
        {elegida?.lleva_iva && <p className="m-0 text-[12px] text-gypi-dim">La OT lleva IVA: el importe es con IVA. En Resultados resta {plata(total / 1.21, "ARS")} (sin IVA).</p>}
        {campo("Motivo", <input className="g-input w-full" aria-label="Motivo del descuento" maxLength={MAX_MOTIVO_DESCUENTO} placeholder="Ej.: demora en la entrega" value={motivo} onChange={(e) => setMotivo(e.target.value)} />)}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={guardando || !(total > 0)} onClick={guardar}>
            {guardando ? "Guardando…" : corregir ? "Guardar corrección" : `Cargar el descuento${total > 0 ? ` de ${plata(total, "ARS")}` : ""}`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
