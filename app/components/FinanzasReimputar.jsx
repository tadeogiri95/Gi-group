'use client';
// app/components/FinanzasReimputar.jsx — Cambiar la cuenta de compras ya
// cargadas de un proveedor (pedido de Tadeo del 03/12; reglas en
// app/lib/finanzasReimputar.js y app/lib/finanzasImputar.js). Se abre desde
// la ficha del proveedor (🔁 Cambiar cuenta de compras) y al guardar la
// cuenta de un proveedor (Aplicar también a las compras ya cargadas).
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { plata } from "../lib/finanzasOperaciones";
import { NOTA_REIMPUTAR, comprasEnRango, enTandas, resumenReimputar, sePuedeCambiar, tildadasPorDefecto } from "../lib/finanzasReimputar";
import { Modal, SelectBuscable, Spinner } from "./ui";
import { useToast } from "./ui/Toast";
import SeleccionarTodos from "./ui/SeleccionarTodos";

const fechaCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");
const ORIGENES = {
  sos: "S.O.S", factura_oc: "Factura de OC", factura_oc_otra: "Factura de OC", factura_suelta: "Factura suelta",
  compra_manual: "Compra sin factura", gasto: "Gasto", libro: "Libro", manual: "A mano",
};

/**
 * @param {{ proveedorId: number, nombre: string, cuentaInicial?: string|null, cuentas: object[], cuentasProv: Set<string>,
 *   nota?: string, onCerrar: () => void, onHecho: () => void }} props
 */
export default function ReimputarCompras({ proveedorId, nombre, cuentaInicial = null, cuentas = [], cuentasProv = new Set(), nota = NOTA_REIMPUTAR, onCerrar, onHecho }) {
  const toast = useToast();
  const [cuenta, setCuenta] = useState(cuentaInicial || "");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [tildadas, setTildadas] = useState(() => new Set());
  const [guardando, setGuardando] = useState(false);
  const [saltadas, setSaltadas] = useState(null);
  const [cambiadas, setCambiadas] = useState(0);
  const nombreCuenta = useMemo(() => new Map(cuentas.map((c) => [c.codigo, c.nombre])), [cuentas]);
  const opciones = useMemo(() => cuentas.filter((c) => !cuentasProv.has(c.codigo) && c.activa !== false), [cuentas, cuentasProv]);

  const cargar = useCallback(async () => {
    setError(null);
    setDatos(null);
    try {
      const res = await apiFetch("/api/finanzas/operaciones", { method: "POST", body: JSON.stringify({ accion: "reimputar_ver", proveedor_id: proveedorId, cuenta: cuenta || null }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudieron leer las compras");
      setDatos(d);
    } catch (e) {
      setError(e.message);
    }
  }, [proveedorId, cuenta]);
  useEffect(() => { cargar(); }, [cargar]);

  const visibles = useMemo(() => comprasEnRango(datos?.compras || [], { desde, hasta }), [datos, desde, hasta]);
  // Al cambiar la cuenta o el rango, vienen tildadas todas las que se pueden
  useEffect(() => { setTildadas(tildadasPorDefecto(visibles)); }, [visibles]);
  const posibles = visibles.filter(sePuedeCambiar);
  const resumen = resumenReimputar(visibles, tildadas);
  const ver = (c) => nombreCuenta.get(c) || c || "—";

  function tildar(id) {
    setTildadas((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function cambiar() {
    if (!cuenta) { toast.error("Elegí la cuenta nueva"); return; }
    const ids = visibles.filter((c) => tildadas.has(c.id) && sePuedeCambiar(c)).map((c) => c.id);
    if (!ids.length) { toast.error("Tildá al menos una compra"); return; }
    setGuardando(true);
    setSaltadas(null);
    let hechas = 0;
    const salta = [];
    try {
      for (const tanda of enTandas(ids, datos?.max || 200)) {
        const res = await apiFetch("/api/finanzas/operaciones", { method: "POST", body: JSON.stringify({ accion: "imputar", ids: tanda, campo: "cuenta", valor: cuenta, nota }) });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "No se pudo cambiar la cuenta");
        hechas += d.imputadas || 0;
        salta.push(...(d.saltadas || []));
      }
    } catch (e) {
      toast.error(e.message);
    } finally {
      setGuardando(false);
    }
    setCambiadas((n) => n + hechas);
    if (hechas) toast.success(`✅ ${hechas === 1 ? "Cambiada 1 compra" : `Cambiadas ${hechas} compras`} a ${ver(cuenta)}`);
    if (salta.length) setSaltadas(salta);
    if (hechas) cargar();
  }

  function cerrar() {
    if (guardando) return;
    if (cambiadas) onHecho();
    else onCerrar();
  }

  const motivos = saltadas ? [...saltadas.reduce((m, s) => m.set(s.motivo, (m.get(s.motivo) || 0) + 1), new Map())] : [];
  return (
    <Modal open onClose={cerrar} title={`Cambiar la cuenta de compras · ${nombre || "Proveedor"}`} maxWidth={960}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0 text-[13px] text-gypi-dim">
          Tildá las compras ya cargadas que van a otra cuenta: todas, algunas o una sola. Cambia solo la cuenta del gasto; lo que le debés al proveedor y el IVA quedan igual. En cada compra queda anotado quién la cambió, cuándo y de qué cuenta venía.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-[13px] font-semibold flex-1 min-w-[220px]">
            Cuenta nueva
            <SelectBuscable className="g-input w-full" aria-label="Cuenta nueva" value={cuenta} onChange={(e) => setCuenta(e.target.value)}>
              <option value="">Elegí…</option>
              {opciones.map((c) => <option key={c.codigo} value={c.codigo}>{c.nombre} ({c.codigo})</option>)}
            </SelectBuscable>
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold">
            Desde
            <input type="date" className="g-input" aria-label="Desde" value={desde} onChange={(e) => setDesde(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold">
            Hasta
            <input type="date" className="g-input" aria-label="Hasta" value={hasta} onChange={(e) => setHasta(e.target.value)} />
          </label>
        </div>
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        {!datos && !error && <Spinner />}
        {datos && (
          visibles.length ? (
            <>
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <b>{tildadas.size} de {posibles.length} tildadas</b>
                <SeleccionarTodos etiqueta="las compras" total={posibles.length} elegidos={tildadas.size}
                  onTodos={() => setTildadas(new Set(posibles.map((c) => c.id)))} onNinguno={() => setTildadas(new Set())} />
              </div>
              <div className="max-h-[50vh] overflow-y-auto">
                <table className="w-full text-[13px] border-collapse" aria-label="Compras del proveedor">
                  <thead>
                    <tr className="text-gypi-dim text-left">
                      <th className="font-semibold py-1 w-8"><span className="sr-only">Tildar</span></th>
                      <th className="font-semibold py-1">Fecha</th>
                      <th className="font-semibold py-1">Compra</th>
                      <th className="font-semibold py-1 text-right">Importe</th>
                      <th className="font-semibold py-1">Cuenta de hoy</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibles.map((c) => {
                      const puede = sePuedeCambiar(c);
                      return (
                        <tr key={c.id} className="border-t border-gypi-border align-top">
                          <td className="py-1">
                            <input type="checkbox" aria-label={`Tildar compra del ${fechaCorta(c.fecha)}`} disabled={!puede} checked={puede && tildadas.has(c.id)} onChange={() => tildar(c.id)} />
                          </td>
                          <td className="py-1 whitespace-nowrap">{fechaCorta(c.fecha)}</td>
                          <td className="py-1">
                            {c.nota_credito ? "Nota de crédito · " : ""}{c.referencia || c.descripcion || c.tipo}
                            <span className="block text-[12px] text-gypi-dim">{ORIGENES[c.origen] || c.origen}</span>
                          </td>
                          <td className="py-1 text-right whitespace-nowrap">{plata(c.nota_credito ? -c.total_ars : c.total_ars, "ARS")}</td>
                          <td className="py-1">
                            {ver(c.cuenta_actual)}
                            {c.ya_esta && <span className="block text-[12px] text-gypi-green">Ya está en esa cuenta</span>}
                            {c.motivo && <span className="block text-[12px] text-gypi-amber-ink">{c.motivo}</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {datos.truncado && <p className="m-0 text-[12px] text-gypi-dim">Son muchas: se muestran las 5000 más nuevas.</p>}
            </>
          ) : <p className="m-0 text-[13px] text-gypi-dim">No hay compras de este proveedor{desde || hasta ? " en esas fechas" : ""}.</p>
        )}
        {motivos.length > 0 && (
          <div role="status" className="text-[12px] text-gypi-amber-ink">
            {saltadas.length === 1 ? "Una no se pudo:" : `${saltadas.length} no se pudieron:`}
            <ul className="m-0 pl-4">{motivos.map(([m, n]) => <li key={m}>{n} · {m}</li>)}</ul>
          </div>
        )}
        <div className="flex flex-wrap justify-end items-center gap-2">
          {cuenta && resumen.n > 0 && <span className="text-[13px] text-gypi-dim mr-auto">{resumen.n} compra{resumen.n === 1 ? "" : "s"} por {plata(resumen.total, "ARS")} pasan a <b className="text-gypi-text">{ver(cuenta)}</b></span>}
          <button type="button" className="g-btn g-btn-secondary" disabled={guardando} onClick={cerrar}>{cambiadas ? "Listo" : "Cancelar"}</button>
          <button type="button" className="g-btn g-btn-primary" disabled={guardando || !cuenta || !resumen.n} onClick={cambiar}>
            {guardando ? "Cambiando…" : `Cambiar ${resumen.n || ""} a la cuenta nueva`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
