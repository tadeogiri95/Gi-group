'use client';
// app/components/FinanzasSosVentas.jsx — Finanzas → 👥 Clientes → 📄 Facturas
// del S.O.S (A2 del manual de gerencia, 20/12; /api/finanzas/sos-ventas;
// reglas en app/lib/finanzasSosVentas.js).
//
// Todos los meses se sube el CSV de ventas del S.O.S: Gypi sugiere la OT de
// cada factura (mismo cliente e importe, o la única OT del cliente), se corrige
// lo que haga falta y se guarda. Después muestra, por mes, lo facturado contra
// lo vendido de cada OT, las facturas sin OT, las OT entregadas sin factura y
// el IVA de ventas. No crea asientos.
// 21/12: se elige cualquier OT del Plan (las del cliente primero), aunque no
// tenga la venta anotada; se muestra la observación del S.O.S para ubicarla.
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { plata } from "../lib/finanzasOperaciones";
import { nombreVenta } from "../lib/finanzasSosVentas";
import { nombreMes } from "../lib/finanzasMeses";
import { Chip, Modal, Spinner } from "./ui";
import SelectBuscable from "./ui/SelectBuscable";
import { textoDelArchivo } from "./FinanzasSos";

const fechaCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");
const COMO = { importe: "mismo importe", unica: "única OT del cliente", guardada: "elegida", texto: "la OT está en la observación" };
const importeOt = (v) => (v.neto == null ? "sin venta en Gypi" : plata(v.neto, "ARS"));

async function pedir(body) {
  const res = await apiFetch("/api/finanzas/sos-ventas", { method: "POST", body: JSON.stringify(body) });
  const x = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(x.error || "No se pudo leer el archivo");
  return x;
}

/** Elegir la OT de una factura: primero las del mismo cliente, después todas las del Plan. */
function ElegirOt({ factura, ventas, valor, onCambio, disabled }) {
  const { delCliente, resto } = useMemo(() => {
    const ids = new Set(factura.del_cliente || []);
    if (!factura.del_cliente && factura.cliente_id) for (const v of ventas) if (v.cliente_id === factura.cliente_id) ids.add(v.proyecto_id);
    return { delCliente: ventas.filter((v) => ids.has(v.proyecto_id)), resto: ventas.filter((v) => !ids.has(v.proyecto_id)) };
  }, [factura.del_cliente, factura.cliente_id, ventas]);
  const opcion = (v) => <option key={v.proyecto_id} value={String(v.proyecto_id)}>{nombreVenta(v)} · {importeOt(v)}</option>;
  return (
    <SelectBuscable className="g-input w-full" aria-label={`OT de la factura ${factura.comprobante}`} value={valor ? String(valor) : ""} disabled={disabled}
      onChange={(e) => onCambio(e.target.value ? Number(e.target.value) : null)}>
      <option value="">Sin OT</option>
      {delCliente.length > 0 && <optgroup label="Del cliente">{delCliente.map(opcion)}</optgroup>}
      <optgroup label={delCliente.length ? "Otras OT del Plan" : "OT del Plan"}>{resto.map(opcion)}</optgroup>
    </SelectBuscable>
  );
}

function Subir({ onListo, onCancelar }) {
  const [texto, setTexto] = useState("");
  const [d, setD] = useState(null);
  const [ligas, setLigas] = useState({});
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState(null);

  async function abrir(file) {
    if (!file) return;
    setError(null);
    setOcupado(true);
    try {
      const t = await textoDelArchivo(file);
      const x = await pedir({ accion: "ver", texto: t });
      setTexto(t);
      setD(x);
      setLigas(Object.fromEntries(x.filas.map((f) => [f.clave, f.proyecto_id])));
    } catch (e) {
      setError(e.message);
    } finally {
      setOcupado(false);
    }
  }

  async function guardar() {
    setOcupado(true);
    setError(null);
    try {
      const x = await pedir({ accion: "guardar", texto, ligas });
      onListo(x);
    } catch (e) {
      setError(e.message);
      setOcupado(false);
    }
  }

  if (!d) {
    return (
      <div className="flex flex-col gap-2">
        <p className="m-0 text-[13px] text-gypi-dim">Bajá del S.O.S Contador el CSV de ventas del mes (Ventas → Exportar) y elegilo acá. Gypi sugiere la OT de cada factura.</p>
        <label className="g-btn g-btn-primary self-start min-h-[44px] cursor-pointer">
          {ocupado ? "Leyendo…" : "📄 Elegir el CSV de ventas"}
          <input type="file" accept=".csv,text/csv" className="sr-only" aria-label="CSV de ventas del S.O.S" disabled={ocupado} onChange={(e) => abrir(e.target.files?.[0])} />
        </label>
        {error && <div role="alert" className="text-[13px] text-gypi-red">{error}</div>}
        <button type="button" className="g-btn g-btn-secondary self-start" onClick={onCancelar}>Volver</button>
      </div>
    );
  }
  const sinOt = d.filas.filter((f) => !ligas[f.clave]).length;
  return (
    <div className="flex flex-col gap-2">
      <div className="text-[13px]"><b>{d.filas.length}</b> comprobantes · {sinOt ? `${sinOt} sin OT` : "todos con OT"}</div>
      {d.errores?.length > 0 && <div className="text-[12px] text-gypi-dim">{d.errores.length} renglones no se entendieron: {d.errores.slice(0, 3).join(" · ")}</div>}
      <ul aria-label="Facturas del CSV" className="m-0 p-0 list-none flex flex-col gap-2 max-h-[55vh] overflow-auto">
        {d.filas.map((f) => (
          <li key={f.clave} className="p-2 rounded-[10px] border border-gypi-border">
            <div className="flex flex-wrap gap-x-2 text-[13px]">
              <b>{f.clase === "NC" ? "NC " : ""}{f.comprobante}</b>
              <span>{fechaCorta(f.fecha)}</span>
              <span className="flex-1 min-w-0 truncate">{f.cliente_nombre || f.nombre}</span>
              <span className={f.signo < 0 ? "text-gypi-red" : ""}>{plata(f.signo * f.neto, "ARS")} + IVA {plata(f.signo * f.iva, "ARS")}</span>
            </div>
            {f.observaciones && <div className="text-[12px] text-gypi-dim mt-0.5">📝 {f.observaciones}</div>}
            <div className="flex items-center gap-2 mt-1">
              <div className="flex-1"><ElegirOt factura={f} ventas={d.ventas} valor={ligas[f.clave]} disabled={ocupado} onCambio={(id) => setLigas((l) => ({ ...l, [f.clave]: id }))} /></div>
              {f.como && ligas[f.clave] === f.proyecto_id && <span className="text-[12px] text-gypi-dim">{f.guardada ? "ya guardada" : COMO[f.como]}</span>}
            </div>
          </li>
        ))}
      </ul>
      {error && <div role="alert" className="text-[13px] text-gypi-red">{error}</div>}
      <div className="flex gap-2 justify-end">
        <button type="button" className="g-btn g-btn-secondary" disabled={ocupado} onClick={onCancelar}>Cancelar</button>
        <button type="button" className="g-btn g-btn-primary" disabled={ocupado} onClick={guardar}>{ocupado ? "Guardando…" : `Guardar ${d.filas.length} facturas`}</button>
      </div>
    </div>
  );
}

export default function FinanzasSosVentas({ onCerrar }) {
  const [mes, setMes] = useState(null);
  const [d, setD] = useState(null);
  const [subir, setSubir] = useState(false);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);

  const cargar = useCallback(async (m) => {
    setError(null);
    try {
      const res = await apiFetch(`/api/finanzas/sos-ventas${m ? `?mes=${m}` : ""}`);
      const x = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(x.error || "No se pudo leer");
      setD(x);
      if (!x.meses?.length) setSubir(true);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { cargar(mes); }, [cargar, mes]);

  const ligar = async (clave, id) => {
    try {
      await pedir({ accion: "ligar", clave, proyecto_id: id });
      await cargar(d?.mes);
    } catch (e) {
      setError(e.message);
    }
  };

  const r = d?.resumen;
  return (
    <Modal open onClose={onCerrar} title="📄 Facturas de venta del S.O.S" maxWidth={720}>
      {subir ? (
        <Subir onCancelar={() => (d?.meses?.length ? setSubir(false) : onCerrar())}
          onListo={(x) => { setSubir(false); setAviso(`Listo: ${x.guardadas} facturas guardadas, ${x.ligadas} con su OT.`); setMes(null); cargar(null); }} />
      ) : !d ? (error ? <div role="alert" className="text-[13px] text-gypi-red">{error}</div> : <Spinner />) : (
        <div className="flex flex-col gap-3">
          {aviso && <div role="status" className="text-[13px] text-gypi-green">{aviso}</div>}
          <div className="flex flex-wrap gap-1.5 items-center" role="group" aria-label="Qué mes">
            {d.meses.slice(0, 6).map((m) => <Chip key={m} active={d.mes === m} onClick={() => setMes(m)}>{nombreMes(m)}</Chip>)}
            <button type="button" className="g-btn g-btn-secondary ml-auto" onClick={() => { setAviso(null); setSubir(true); }}>📄 Subir el CSV de ventas</button>
          </div>
          {error && <div role="alert" className="text-[13px] text-gypi-red">{error}</div>}
          <section aria-label="Lo facturado" className="grid grid-cols-3 gap-2 text-center">
            <div className="p-2 rounded-[10px] bg-gypi-surf-hi"><div className="text-[12px] text-gypi-dim">Facturado (sin IVA)</div><b>{plata(r.neto, "ARS")}</b></div>
            <div className="p-2 rounded-[10px] bg-gypi-surf-hi"><div className="text-[12px] text-gypi-dim">IVA de ventas</div><b>{plata(r.iva, "ARS")}</b></div>
            <div className="p-2 rounded-[10px] bg-gypi-surf-hi"><div className="text-[12px] text-gypi-dim">Comprobantes</div><b>{r.cantidad}</b></div>
          </section>
          {r.sin_ot.length > 0 && (
            <section aria-label="Facturas sin OT">
              <div className="text-[14px] font-bold mb-1">⚠️ {r.sin_ot.length} {r.sin_ot.length === 1 ? "factura" : "facturas"} sin OT</div>
              <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
                {r.sin_ot.map((f) => (
                  <li key={f.clave} className="flex flex-wrap items-center gap-2 text-[13px]">
                    <span className="flex-1 min-w-0"><b>{f.comprobante}</b> · {f.cliente_nombre || f.nombre} · {plata(f.signo * f.neto, "ARS")}{f.observaciones && <span className="block text-[12px] text-gypi-dim">📝 {f.observaciones}</span>}</span>
                    <div className="w-full sm:w-[280px]"><ElegirOt factura={f} ventas={d.ventas} valor={null} onCambio={(id) => id && ligar(f.clave, id)} /></div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {r.ots.length > 0 && (
            <section aria-label="Facturado contra vendido">
              <div className="text-[14px] font-bold mb-1">Facturado contra vendido, por OT</div>
              <ul className="m-0 p-0 list-none flex flex-col gap-1 text-[13px]">
                {r.ots.map((o) => (
                  <li key={o.proyecto_id} className="flex flex-wrap gap-x-2">
                    <span className="flex-1 min-w-0 truncate">{o.estado === "completa" ? "✅" : o.estado === "falta" ? "🟡" : o.estado === "sin_venta" ? "🔵" : "🔴"} {nombreVenta(o)}</span>
                    {o.estado === "sin_venta" ? <span>facturado {plata(o.facturado, "ARS")} · la venta todavía no está en Gypi (anticipo o cuota)</span> : <span>vendido {plata(o.neto, "ARS")} · facturado {plata(o.facturado, "ARS")}</span>}
                    {o.estado !== "completa" && o.estado !== "sin_venta" && <b className={o.estado === "falta" ? "" : "text-gypi-red"}>{o.estado === "falta" ? `falta facturar ${plata(o.falta, "ARS")}` : `facturado de más ${plata(-o.falta, "ARS")}`}</b>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {r.entregadas_sin_factura.length > 0 && (
            <section aria-label="Entregadas sin factura">
              <div className="text-[14px] font-bold mb-1">🧾 {r.entregadas_sin_factura.length} OT entregadas en el mes sin ninguna factura</div>
              <ul className="m-0 p-0 list-none flex flex-col gap-1 text-[13px]">
                {r.entregadas_sin_factura.map((v) => <li key={v.proyecto_id}>{nombreVenta(v)} · {plata(v.neto, "ARS")} · entregada el {fechaCorta(v.entregada)}</li>)}
              </ul>
            </section>
          )}
          <p className="m-0 text-[12px] text-gypi-dim">Esto no carga asientos: la venta de cada OT ya la anota Gypi desde el Plan de trabajo. Sirve para controlar que todo lo entregado esté facturado y el IVA de ventas.</p>
        </div>
      )}
    </Modal>
  );
}
