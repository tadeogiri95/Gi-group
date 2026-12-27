'use client';
// app/components/FinanzasTarjeta.jsx — Finanzas → ➕ Cargar → 💳 Consumos de
// tarjeta (pedido de Tadeo del 16/12; /api/finanzas/tarjeta; reglas en
// app/lib/finanzasTarjeta.js). Sin migración.
//
// Se elige la tarjeta (una cuenta "Tarjeta … a pagar" del plan) y la planilla
// de consumos (una hoja por titular). Gypi muestra cada consumo con la cuenta
// sugerida y si ya está cargado; la cuenta se puede cambiar (se copia a los
// demás consumos del mismo comercio) y recordar para la próxima. Al cargar,
// cada consumo queda Debe la cuenta, Haber la tarjeta. 27/12 (cambio 6): el
// que ya tiene su factura de proveedor ("🧾 Ya tiene factura") va como pago de
// esa factura (Debe Proveedores), no como otro gasto.
import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { plata } from "../lib/finanzasOperaciones";
import { claseDeArchivo, grillaDeArchivo } from "../lib/finanzasExtracto";
import { Chip, Modal, Spinner } from "./ui";
import SelectBuscable from "./ui/SelectBuscable";
import SeleccionarTodos from "./ui/SeleccionarTodos";
import { useToast } from "./ui/Toast";

const fechaCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");
const ESTADOS = { nueva: "Nuevos", dudosa: "¿Ya están?", ya_esta: "Ya están", importada: "Ya importados" };
const POR = { recordada: "recordada", historial: "como antes", palabra: "sugerida" };

async function pedir(body) {
  const res = await apiFetch("/api/finanzas/tarjeta", { method: "POST", body: JSON.stringify(body) });
  const x = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(x.error || "No se pudo leer la planilla");
  return x;
}

/** Las hojas de la planilla como grillas de texto (Excel: todas; CSV u otro: una). */
export async function hojasDeArchivo(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (claseDeArchivo(bytes) === "xlsx") {
    const { hojasXlsx, leerHojaXlsx } = await import("../lib/leerXlsx");
    return hojasXlsx(bytes).map((nombre) => ({ nombre, filas: leerHojaXlsx(bytes, nombre, { maxFilas: 5000, maxCols: 30 }) || [] }));
  }
  const filas = await grillaDeArchivo(bytes, { maxFilas: 5000, maxCols: 30 });
  if (!filas) throw new Error("Subí la planilla en Excel (.xlsx) o CSV, no en PDF");
  return [{ nombre: String(file.name || "Planilla").replace(/\.[^.]+$/, ""), filas }];
}

export default function FinanzasTarjeta({ cuentaInicial = "", onCerrar, onImportado }) {
  const toast = useToast();
  const [tarjetas, setTarjetas] = useState(null);
  const [cuenta, setCuenta] = useState(cuentaInicial);
  const [hojas, setHojas] = useState(null);
  const [d, setD] = useState(null);
  const [tildadas, setTildadas] = useState(new Set());
  const [vista, setVista] = useState("nueva");
  const [titular, setTitular] = useState("");
  const [cambiadas, setCambiadas] = useState({});
  const [recordar, setRecordar] = useState(new Set());
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState(null);
  // 27/12 (cambio 6): los consumos con factura que NO van como pago de esa factura (se destildó)
  const [sinPago, setSinPago] = useState(new Set());

  useEffect(() => {
    pedir({ accion: "tarjetas" })
      .then((x) => {
        const lista = x.tarjetas || [];
        setTarjetas(lista);
        // La cuenta que vino de afuera solo si es una tarjeta; con una sola tarjeta, esa
        setCuenta((c) => (lista.some((t) => t.codigo === c) ? c : lista.length === 1 ? lista[0].codigo : ""));
      })
      .catch((e) => { setTarjetas([]); setError(e.message); });
  }, []);

  async function ver(h, c) {
    if (!h || !c) return;
    setError(null);
    setOcupado(true);
    try {
      const x = await pedir({ accion: "ver", cuenta: c, hojas: h });
      setD(x);
      setTildadas(new Set(x.filas.filter((f) => f.estado === "nueva" && (f.cuenta || f.paga)).map((f) => f.clave)));
      setSinPago(new Set());
      setCambiadas({});
      setRecordar(new Set());
      setTitular("");
      setVista(x.filas.some((f) => f.estado === "nueva") ? "nueva" : "ya_esta");
    } catch (e) {
      setD(null);
      setError(e.message);
    } finally {
      setOcupado(false);
    }
  }

  async function abrir(file) {
    if (!file) return;
    setError(null);
    try {
      const h = await hojasDeArchivo(file);
      setHojas(h);
      await ver(h, cuenta);
    } catch (e) {
      setError(e.message || "No pude leer la planilla");
    }
  }

  async function importar() {
    setError(null);
    setOcupado(true);
    try {
      const cuentas = Object.fromEntries(Object.entries(cambiadas).filter(([k]) => tildadas.has(k)));
      const conRecordar = (d.filas || []).filter((f) => cuentas[f.clave] && recordar.has(f.clave_comercio)).map((f) => f.clave);
      const pagar = (d.filas || []).filter((f) => f.paga && tildadas.has(f.clave) && !sinPago.has(f.clave)).map((f) => f.clave);
      const x = await pedir({ accion: "importar", cuenta, hojas, claves: [...tildadas], cuentas, recordar: conRecordar, pagar });
      toast.success(`Listo: ${x.cargadas} consumos cargados por ${plata(x.total)}${x.cuentas_recordadas ? `, ${x.cuentas_recordadas} comercios recordados` : ""}${x.pagos_de_factura ? `, ${x.pagos_de_factura} como pago de su factura` : ""}`);
      onImportado?.();
    } catch (e) {
      setError(e.message);
      setOcupado(false);
    }
  }

  const filas = useMemo(() => d?.filas || [], [d]);
  const cuantos = useMemo(() => {
    const c = {};
    for (const f of filas) c[f.estado] = (c[f.estado] || 0) + 1;
    return c;
  }, [filas]);
  const titulares = useMemo(() => [...new Set(filas.map((f) => f.titular).filter(Boolean))], [filas]);
  const lista = filas.filter((f) => f.estado === vista && (!titular || f.titular === titular));
  const cuentaDe = (f) => cambiadas[f.clave] || f.cuenta;
  const pagaFactura = (f) => Boolean(f.paga && !sinPago.has(f.clave));
  const elegible = (f) => (f.estado === "nueva" || f.estado === "dudosa") && (cuentaDe(f) || pagaFactura(f));
  const tildar = (clave) => setTildadas((s) => { const n = new Set(s); if (n.has(clave)) n.delete(clave); else n.add(clave); return n; });
  // Cambiar la cuenta de un consumo cambia también la de los otros del mismo comercio (los que no se tocaron)
  const cambiar = (f, codigo) => {
    const iguales = filas.filter((x) => x.clave === f.clave
      || (f.clave_comercio && x.clave_comercio === f.clave_comercio && !cambiadas[x.clave] && (x.estado === "nueva" || x.estado === "dudosa")));
    setCambiadas((c) => {
      const n = { ...c };
      for (const x of iguales) { if (!codigo || codigo === x.cuenta) delete n[x.clave]; else n[x.clave] = codigo; }
      return n;
    });
    if (codigo) {
      setTildadas((s) => { const n = new Set(s); for (const x of iguales) if (x.estado === "nueva") n.add(x.clave); return n; });
      if (f.clave_comercio) setRecordar((s) => new Set([...s, f.clave_comercio]));
    }
  };
  const alternar = (k) => setRecordar((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const conSelector = vista === "nueva" || vista === "dudosa";
  const elegidas = filas.filter((f) => tildadas.has(f.clave));
  const totalElegido = elegidas.reduce((s, f) => s + f.signo * f.total, 0);
  const sinCuenta = filas.filter((f) => f.estado === "nueva" && !cuentaDe(f)).length;

  return (
    <Modal open onClose={ocupado ? () => {} : onCerrar} title="💳 Consumos de tarjeta" maxWidth={960}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0 text-[13px] text-gypi-dim">
          Elegí la tarjeta y subí la planilla de consumos (una hoja por titular, con Fecha, Descripción, Monto y Período del resumen). Cada consumo queda en el Debe de su cuenta y en el Haber de la tarjeta. Las cuotas van con la fecha de cierre del resumen. Lo que ya está cargado no se repite.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-[13px] font-semibold min-w-[240px]">
            Tarjeta
            <select className="g-input" aria-label="Tarjeta" value={cuenta} disabled={ocupado || !tarjetas}
              onChange={(e) => { setCuenta(e.target.value); if (hojas) ver(hojas, e.target.value); }}>
              <option value="">{tarjetas ? "Elegí la tarjeta…" : "Cargando…"}</option>
              {(tarjetas || []).map((t) => <option key={t.codigo} value={t.codigo}>{t.nombre}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold">
            Planilla de consumos
            <input type="file" accept=".xlsx,.xls,.csv" aria-label="Planilla de consumos" disabled={ocupado || !cuenta} onChange={(e) => abrir(e.target.files?.[0])} />
          </label>
        </div>
        {tarjetas && !tarjetas.length && (
          <p className="m-0 text-[13px] text-gypi-amber-ink">No encontré cuentas de tarjeta en el plan de cuentas. Tienen que ser del pasivo y tener «Tarjeta» en el nombre (por ejemplo «Tarjeta VISA a Pagar»).</p>
        )}
        {ocupado && !d && <Spinner size={18} />}
        {d && (
          <>
            <div className="flex flex-wrap gap-2">
              {Object.entries(ESTADOS).filter(([k]) => cuantos[k]).map(([k, t]) => (
                <Chip key={k} active={vista === k} onClick={() => setVista(k)}>{t} ({cuantos[k]})</Chip>
              ))}
            </div>
            {titulares.length > 1 && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Titular">
                <Chip active={!titular} onClick={() => setTitular("")}>Todos</Chip>
                {titulares.map((t) => <Chip key={t} active={titular === t} onClick={() => setTitular(t)}>{t}</Chip>)}
              </div>
            )}
            {vista === "dudosa" && <p className="m-0 text-[13px] text-gypi-dim">Hay un consumo con el mismo importe y fecha parecida, pero sin el mismo número. Tildalos solo si no son el mismo.</p>}
            {vista === "nueva" && (() => {
              const claves = lista.filter(elegible).map((f) => f.clave);
              const poner = (si) => setTildadas((s) => { const n = new Set(s); claves.forEach((k) => (si ? n.add(k) : n.delete(k))); return n; });
              return <SeleccionarTodos total={claves.length} elegidos={claves.filter((k) => tildadas.has(k)).length} onTodos={() => poner(true)} onNinguno={() => poner(false)} etiqueta="consumos nuevos" />;
            })()}
            <div className="max-h-[45vh] overflow-y-auto border border-gypi-border rounded-lg">
              <table className="w-full border-collapse text-[13px] block sm:table" aria-label="Consumos de la tarjeta">
                <thead className="hidden sm:table-header-group">
                  <tr className="bg-gypi-surface text-left">
                    {conSelector ? <th className="px-2 py-1 w-8"><span className="sr-only">Cargar</span></th> : null}
                    <th className="px-2 py-1">Consumo</th>
                    <th className="px-2 py-1 text-right">Monto</th>
                    <th className="px-2 py-1">{conSelector ? "Cuenta" : "Ya cargado como"}</th>
                  </tr>
                </thead>
                <tbody className="block sm:table-row-group">
                  {lista.map((f) => (
                    <tr key={f.clave} className="border-t border-gypi-border align-top flex flex-wrap sm:table-row">
                      {conSelector ? (
                        <td className="px-2 py-1 sm:table-cell">
                          <input type="checkbox" aria-label={`Cargar ${f.descripcion_planilla}`} disabled={!elegible(f)} checked={tildadas.has(f.clave)} onChange={() => tildar(f.clave)} />
                        </td>
                      ) : null}
                      <td className="px-2 py-1 flex-1 min-w-0 sm:table-cell">
                        <span className="font-semibold">{f.comercio || f.descripcion_planilla}</span>
                        <span className="block text-[12px] text-gypi-dim">
                          {fechaCorta(f.fecha)} · {f.titular}{f.comp ? ` · Comp. ${f.comp}` : ""}
                          {f.cuota ? ` · cuota ${f.cuota} (compra del ${fechaCorta(f.fecha_consumo)}, va al cierre)` : ""}
                        </span>
                      </td>
                      <td className={`px-2 py-1 text-right font-mono sm:table-cell ${f.signo < 0 ? "text-gypi-green" : ""}`}>{f.signo < 0 ? "-" : ""}{plata(f.total)}</td>
                      {/* En el celular, la cuenta va abajo del consumo, a lo ancho */}
                      <td className="px-2 py-1 text-[12px] w-full pl-9 sm:pl-2 sm:w-auto sm:min-w-[220px] sm:table-cell">
                        {conSelector ? (
                          <>
                            {f.estado === "dudosa" && <span className="block text-gypi-dim">Parecido a: {f.op_descripcion || "—"} {fechaCorta(f.op_fecha)}</span>}
                            {f.paga && (
                              <label className="flex items-start gap-1 text-gypi-text mb-1">
                                <input type="checkbox" className="mt-0.5" aria-label={`Paga la factura (${f.descripcion_planilla})`} checked={!sinPago.has(f.clave)}
                                  onChange={() => setSinPago((x) => { const n = new Set(x); if (n.has(f.clave)) n.delete(f.clave); else n.add(f.clave); return n; })} />
                                <span>🧾 Ya tiene factura: {f.paga.proveedor}{f.paga.referencia ? ` ${f.paga.referencia}` : ""} ({fechaCorta(f.paga.fecha)}, {plata(f.paga.total)}). Va como pago de esa factura, no como otro gasto.</span>
                              </label>
                            )}
                            {!pagaFactura(f) && (
                            <SelectBuscable className="g-input w-full text-[12px]" aria-label={`Cuenta de ${f.descripcion_planilla}`} value={cuentaDe(f) || ""} avanzar={false} onChange={(e) => cambiar(f, e.target.value)}>
                              <option value="">Elegí la cuenta…</option>
                              {(d.opciones || []).map((c) => <option key={c.codigo} value={c.codigo}>{c.nombre} · {c.codigo}</option>)}
                            </SelectBuscable>
                            )}
                            {!cuentaDe(f) && !pagaFactura(f) && <span className="text-gypi-red">Sin cuenta</span>}
                            {cuentaDe(f) && !pagaFactura(f) && !cambiadas[f.clave] && f.sugerida_por && <span className="text-gypi-dim">{POR[f.sugerida_por]}</span>}
                            {cambiadas[f.clave] && f.clave_comercio && (
                              <label className="flex items-center gap-1 text-gypi-dim">
                                <input type="checkbox" checked={recordar.has(f.clave_comercio)} onChange={() => alternar(f.clave_comercio)} />
                                Recordar para este comercio
                              </label>
                            )}
                          </>
                        ) : <>{f.op_descripcion || "—"} <span className="text-gypi-dim">{fechaCorta(f.op_fecha)}</span></>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {d.errores?.length > 0 && (
              <details className="text-[13px]">
                <summary className="cursor-pointer">{d.errores.length} renglones no se cargan</summary>
                <ul className="m-0 pl-5">{d.errores.slice(0, 50).map((x) => <li key={x}>{x}</li>)}</ul>
              </details>
            )}
            {sinCuenta > 0 && <p className="m-0 text-[13px] text-gypi-dim">{sinCuenta} consumos nuevos no tienen cuenta sugerida: elegí la cuenta para poder cargarlos. Al elegirla, se copia a los demás del mismo comercio.</p>}
            {elegidas.length > 0 && <p className="m-0 text-[13px] font-semibold">Elegidos: {elegidas.length} por {plata(totalElegido)}</p>}
          </>
        )}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" disabled={ocupado} onClick={onCerrar}>Cancelar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={!d || ocupado || !tildadas.size} onClick={importar}>
            {ocupado && d ? "Cargando…" : `Cargar ${tildadas.size}`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
