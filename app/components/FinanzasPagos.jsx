'use client';
// app/components/FinanzasPagos.jsx — Finanzas → 💸 Pagos (parte F2b, 2;
// migración 175; /api/finanzas/pagos; reglas en app/lib/finanzasPagos.js).
//
// La Orden de Pago: desde la ficha del proveedor (botón 💸 Pagar) o desde
// acá se eligen las compras que se pagan y con qué (efectivo, transferencia,
// e-cheq Credicoop o cheques de la cartera). El dueño la paga cuando quiere
// (💸 Registrar pago: ahí se generan las operaciones y los cheques), sin
// esperar a nadie. Al CFO se le manda por WhatsApp solo para que sepa lo que
// tiene para firmar en el banco (/op/<token>, sin usuario; 13/11): puede
// apretar 👍 Visto. El PDF sale de la ventana de imprimir.
//
// 12/11 (migración 186): 📋 Resumen para el CFO junta varias órdenes, con el
// comprobante de cada una (foto, opcional) y la suma de lo inmediato
// (efectivo y transferencia) y de los cheques. Se lo invita al CFO por
// WhatsApp (/op/resumen/<token>, solo para mirar) o se exporta en PDF.
// 20/11: cada e-cheq puede llevar el plazo fijo nuevo que lo calza (🏦); la
// orden y el resumen muestran "A rescatar del FCI" (transferencias + plazos).
// 04/12: 🤝 "Lo paga un cliente": un cliente le paga directo al proveedor;
// baja lo que nos debe y lo que le debemos, sin caja ni banco.
// 20/12 (sugerencia P4 del manual): la orden nueva (desde acá o desde la
// ficha del proveedor) avisa si paga más de lo que se le debe, igual que
// ➕ Registrar → Pagos: es un gasto del mes (se devenga al guardar) o un
// anticipo hasta que llegue la factura.
// Solo el rol Dueño (la pantalla ni aparece para los demás).
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { hoyAr, plata } from "../lib/finanzasOperaciones";
import {
  ESTADOS_ORDEN, SIN_PAGAR, fechaCorta, sinRegistrar, vistaPorCfo,
} from "../lib/finanzasPagos";
import { Chip, Modal, Spinner } from "./ui";
import { useToast } from "./ui/Toast";
import { saldosPorOc } from "../lib/finanzasProveedores";
import {
  ESTADOS_RESUMEN, totalesResumen,
} from "../lib/finanzasResumenPago";

import { useApagado } from "../hooks/useApagado";
import { AvisoContable, useContable } from "./FinanzasContable";
import { ordenesParaAprobar } from "../lib/finanzasContable";

import { normal, postPagos } from "./FinanzasPagosComun";
import { NuevaOrden } from "./FinanzasPagosNueva";
import { Detalle, NuevoResumen, DetalleResumen, DatosCfo } from "./FinanzasPagosDetalle";
export { mandarWhatsappResumen, AvisoCliente, formaParaEditar, CampoTercero, terceroParaMandar } from "./FinanzasPagosComun";
export { NuevaOrden } from "./FinanzasPagosNueva";
/** Lee lo que necesita la orden de pago (también lo usa la ficha del proveedor). */
export async function leerDatosPagos(anuladas = false) {
  const res = await apiFetch(`/api/finanzas/pagos${anuladas ? "?anuladas=1" : ""}`);
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || "No se pudieron cargar las órdenes de pago");
  return d;
}

/**
 * Cuánto se pagó de cada orden de compra (11/11, conexión del plan Finanzas
 * e Inventario): lo facturado de la OC, lo pagado y lo que falta.
 */
export function SaldoPorOc({ buscar = "" }) {
  const [filas, setFilas] = useState(null);
  const [error, setError] = useState(null);
  const [todas, setTodas] = useState(false);
  useEffect(() => {
    let vivo = true;
    apiFetch("/api/finanzas/proveedores")
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || "No se pudieron leer las compras");
        if (vivo) setFilas(saldosPorOc(d.operaciones || [], new Set(d.cuentas_proveedores || []), d.proveedores || []));
      })
      .catch((e) => { if (vivo) setError(e.message); });
    return () => { vivo = false; };
  }, []);
  if (error) return <p role="alert" className="m-0 text-[14px] text-gypi-red">⚠ {error}</p>;
  if (!filas) return <div className="py-6 flex justify-center"><Spinner /></div>;
  const b = normal(buscar);
  const visibles = filas.filter((x) => (todas || x.falta > 0.009) && (!b || normal(`${x.numero} ${x.proveedor}`).includes(b)));
  const falta = visibles.reduce((s, x) => s + x.falta, 0);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-2 text-[13px] text-gypi-dim">
        <span className="flex-1 min-w-[200px]">Lo facturado de cada orden de compra, lo pagado y lo que falta. Los pagos al proveedor se aplican a sus compras más viejas primero.</span>
        <label className="flex items-center gap-1"><input type="checkbox" checked={todas} onChange={(e) => setTodas(e.target.checked)} /> Ver también las pagadas</label>
      </div>
      {visibles.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] border-collapse" aria-label="Saldo por orden de compra">
            <thead>
              <tr className="text-gypi-dim text-left">
                <th className="font-semibold py-1">Orden de compra</th>
                <th className="font-semibold py-1 text-right">Facturado</th>
                <th className="font-semibold py-1 text-right">Pagado</th>
                <th className="font-semibold py-1 text-right">Falta</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((x) => (
                <tr key={`${x.clave}|${x.numero}`} className="border-t border-gypi-border">
                  <td className="py-1"><b>OC N° {x.numero}</b> · {x.proveedor} <span className="block text-[12px] text-gypi-dim">Factura del {fechaCorta(x.desde)}</span></td>
                  <td className="py-1 text-right font-mono">{plata(x.facturado, "ARS")}</td>
                  <td className="py-1 text-right font-mono">{plata(x.pagado, "ARS")}</td>
                  <td className={`py-1 text-right font-mono font-semibold ${x.falta > 0.009 ? "" : "text-gypi-green"}`}>{x.falta > 0.009 ? plata(x.falta, "ARS") : "✅ Pagada"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="m-0 mt-2 text-[13px]">Falta pagar: <b>{plata(falta, "ARS")}</b></p>
        </div>
      ) : (
        <p className="m-0 text-[13px] text-gypi-dim">{filas.length ? "Todas las órdenes de compra facturadas están pagadas." : "Todavía no hay facturas de órdenes de compra en Finanzas."}</p>
      )}
    </div>
  );
}

/**
 * ✏ Corregir un pago desde cualquier movimiento (06/12, pedido de Tadeo: que
 * no haga falta ir hasta Órdenes de pago). Abre la orden con el formulario de
 * corrección ya abierto; al cerrar queda la orden, con sus demás botones.
 */
export function CorregirOrdenPago({ ordenId, onCerrar, onCambio }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const cargar = useCallback(async () => {
    try {
      setDatos(await leerDatosPagos(false));
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  const orden = datos ? (datos.ordenes || []).find((o) => Number(o.id) === Number(ordenId)) : null;
  if (error || (datos && !orden)) {
    return (
      <Modal open onClose={onCerrar} title="Orden de pago" maxWidth={480}>
        <p role="alert" className="m-0 text-[14px] text-gypi-red">⚠ {error || "No encontré la orden de pago de este movimiento (¿está anulada?)."}</p>
      </Modal>
    );
  }
  if (!datos) return <Modal open onClose={onCerrar} title="Orden de pago" maxWidth={480}><div className="flex justify-center py-6"><Spinner /></div></Modal>;
  return <Detalle orden={orden} datos={datos} url={datos.links?.[orden.id]} corregirAlAbrir onCerrar={onCerrar} onCambio={() => { cargar(); onCambio?.(); }} />;
}

const FILTROS = {
  pendientes: { nombre: "Sin pagar", estados: SIN_PAGAR },
  pagada: { nombre: "Pagadas", estados: ["pagada"] },
  todas: { nombre: "Todas", estados: null },
};

/**
 * P1 parte 3 (20/12): las órdenes que armó Administración contable, arriba de
 * todo para el Dueño. ✅ Aprobar y pagar registra el pago con la fecha de hoy
 * (un toque). Si el pago se puede unir con algo que ya está en el banco, se
 * abre la orden para elegir.
 */
export function ParaAprobar({ ordenes, onAbrir, onCambio }) {
  const toast = useToast();
  const [haciendo, setHaciendo] = useState(null);
  const lista = ordenesParaAprobar(ordenes);
  if (!lista.length) return null;
  async function aprobar(o) {
    setHaciendo(o.id);
    try {
      await postPagos({ accion: "pagar", id: o.id, fecha: hoyAr() });
      toast.success(`OP N° ${o.numero} aprobada y pagada`);
      onCambio();
    } catch (e) {
      if (Array.isArray(e.datos?.elegir)) onAbrir(o.id);
      else toast.error(e.message);
    } finally {
      setHaciendo(null);
    }
  }
  return (
    <section aria-label="Para aprobar" className="mb-3 p-3 rounded-lg border border-gypi-amber/40 bg-gypi-amber/10">
      <div className="text-[14px] font-bold text-gypi-amber-ink mb-1.5">✅ {lista.length === 1 ? "1 orden armada por Administración" : `${lista.length} órdenes armadas por Administración`} para aprobar</div>
      <ul className="list-none m-0 p-0 flex flex-col gap-1.5">
        {lista.map((o) => (
          <li key={o.id} className="flex flex-wrap items-center gap-2 text-[13px]">
            <button type="button" className="flex-1 min-w-[180px] min-h-[44px] text-left bg-transparent border-none p-0 cursor-pointer text-gypi-text" onClick={() => onAbrir(o.id)}>
              <b>OP N° {o.numero}</b> · {o.proveedor_nombre || "Proveedor"} · <span className="font-mono">{plata(o.total, "ARS")}</span>
              {o.cargada_por_nombre && <span className="text-gypi-dim"> · armó {o.cargada_por_nombre}</span>}
            </button>
            <button type="button" className="g-btn g-btn-primary" disabled={haciendo !== null} onClick={() => aprobar(o)}>
              {haciendo === o.id ? "Pagando…" : "✅ Aprobar y pagar"}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function FinanzasPagos() {
  const contable = useContable();
  const sinOrdenes = useApagado("ordenes_compra");
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [filtro, setFiltro] = useState("pendientes");
  const [buscar, setBuscar] = useState("");
  const [anuladas, setAnuladas] = useState(false);
  const [nueva, setNueva] = useState(false);
  const [abierta, setAbierta] = useState(null);
  const [cfo, setCfo] = useState(false);
  const [porOc, setPorOc] = useState(false);
  const [verResumenes, setVerResumenes] = useState(false);
  const [nuevoResumen, setNuevoResumen] = useState(false);
  const [resumenAbierto, setResumenAbierto] = useState(null);

  const cargar = useCallback(async () => {
    try {
      setDatos(await leerDatosPagos(anuladas));
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, [anuladas]);
  useEffect(() => { cargar(); }, [cargar]);

  const lista = useMemo(() => {
    const b = normal(buscar);
    const est = FILTROS[filtro].estados;
    return (datos?.ordenes || []).filter((o) => (!est || est.includes(o.estado)) && (!b || normal(`${o.numero} ${o.proveedor_nombre}`).includes(b)));
  }, [datos, filtro, buscar]);

  if (error) return <p role="alert" className="m-[18px] text-[14px] text-gypi-red">⚠ {error}</p>;
  if (!datos) return <div className="flex-1 flex items-center justify-center py-10"><Spinner /></div>;
  const cuantas = (f) => (datos.ordenes || []).filter((o) => !FILTROS[f].estados || FILTROS[f].estados.includes(o.estado)).length;
  const orden = abierta ? datos.ordenes.find((o) => o.id === abierta) : null;
  const resumenes = datos.resumenes || [];
  const resumen = resumenAbierto ? resumenes.find((r) => r.id === resumenAbierto) : null;
  const otraVista = porOc || verResumenes;

  return (
    <div className="flex-1 overflow-y-auto px-[18px] pb-6">
      <AvisoContable />
      {!contable && <ParaAprobar ordenes={datos.ordenes || []} onAbrir={setAbierta} onCambio={cargar} />}
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <p className="m-0 text-[13px] text-gypi-dim flex-1 min-w-[200px]">
          CFO (solo le avisamos): <b className="text-gypi-text">{datos.cfo?.nombre || "sin cargar"}</b>{datos.cfo?.telefono ? ` · ${datos.cfo.telefono}` : ""}{" "}
          {!contable && <button type="button" className="bg-transparent border-none p-0 text-gypi-amber-ink font-semibold cursor-pointer" onClick={() => setCfo(true)}>Cambiar</button>}
        </p>
        {!datos.falta_186 && <button type="button" className="g-btn g-btn-secondary" onClick={() => setNuevoResumen(true)}>📋 Resumen para el CFO</button>}
        <button type="button" className="g-btn g-btn-primary" onClick={() => setNueva(true)}>+ Orden de pago</button>
      </div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        {Object.entries(FILTROS).map(([k, f]) => <Chip key={k} active={!otraVista && filtro === k} onClick={() => { setPorOc(false); setVerResumenes(false); setFiltro(k); }}>{f.nombre} ({cuantas(k)})</Chip>)}
        {!datos.falta_186 && <Chip active={verResumenes} onClick={() => { setPorOc(false); setVerResumenes(true); }}>📋 Resúmenes ({resumenes.length})</Chip>}
        {!sinOrdenes && <Chip active={porOc} onClick={() => { setVerResumenes(false); setPorOc(true); }}>📄 Saldo por orden de compra</Chip>}
        <input className="g-input flex-1 min-w-[160px]" aria-label="Buscar orden" placeholder="Buscar proveedor o N°" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        {!otraVista && (
          <label className="flex items-center gap-1 text-[13px] text-gypi-dim">
            <input type="checkbox" checked={anuladas} onChange={(e) => setAnuladas(e.target.checked)} /> Ver anuladas
          </label>
        )}
      </div>
      {porOc ? <SaldoPorOc buscar={buscar} /> : verResumenes ? (
        <ul className="list-none m-0 p-0 flex flex-col gap-1.5" aria-label="Resúmenes de órdenes de pago">
          {resumenes.map((r) => {
            const de = (datos.ordenes || []).filter((o) => o.resumen_id === r.id);
            const t = totalesResumen(de);
            const est = ESTADOS_RESUMEN[r.estado] || { nombre: r.estado, icono: "" };
            return (
              <li key={r.id}>
                <button type="button" onClick={() => setResumenAbierto(r.id)}
                  className="w-full text-left min-h-[48px] px-3 py-2 rounded-lg border border-gypi-border bg-gypi-surface cursor-pointer">
                  <span className="flex items-baseline gap-2 text-[14px] text-gypi-text">
                    <span className="font-mono text-[12px] text-gypi-dim">N° {r.numero}</span>
                    <span className="font-semibold flex-1 min-w-0 truncate">Resumen · {t.ordenes} {t.ordenes === 1 ? "orden" : "órdenes"}</span>
                    <span className="font-mono font-semibold">{plata(t.total, "ARS")}</span>
                  </span>
                  <span className="block text-[12px] text-gypi-dim">
                    {est.icono} {est.nombre} · {fechaCorta(r.fecha)} · ⚡ {plata(t.inmediato, "ARS")} · 🧾 {plata(t.cheques, "ARS")}{t.rescatar > 0 ? ` · 💰 FCI ${plata(t.rescatar, "ARS")}` : ""} · {t.pagadas} de {t.ordenes} pagadas · 👍 {t.vistas} vistas
                  </span>
                </button>
              </li>
            );
          })}
          {!resumenes.length && <li className="text-[13px] text-gypi-dim">Todavía no hay resúmenes. Armá uno con &quot;📋 Resumen para el CFO&quot;.</li>}
        </ul>
      ) : (<>
      <ul className="list-none m-0 p-0 flex flex-col gap-1.5" aria-label="Órdenes de pago">
        {lista.map((o) => {
          const est = ESTADOS_ORDEN[o.estado] || { nombre: o.estado, icono: "" };
          return (
            <li key={o.id}>
              <button type="button" onClick={() => setAbierta(o.id)}
                className="w-full text-left min-h-[48px] px-3 py-2 rounded-lg border border-gypi-border bg-gypi-surface cursor-pointer">
                <span className="flex items-baseline gap-2 text-[14px] text-gypi-text">
                  <span className="font-mono text-[12px] text-gypi-dim">N° {o.numero}</span>
                  <span className="font-semibold flex-1 min-w-0 truncate">{o.proveedor_nombre}</span>
                  <span className="font-mono font-semibold">{plata(o.total, "ARS")}</span>
                </span>
                <span className={`block text-[12px] ${o.estado === "pagada" ? "text-gypi-green font-semibold" : "text-gypi-dim"}`}>
                  {est.icono} {est.nombre}{sinRegistrar(o) ? " · sin registrar" : ""}{o.estado === "pagada" && vistaPorCfo(o) ? " · 👍 vista por el CFO" : ""} · {fechaCorta(o.fecha)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {!lista.length && (
        <p className="mt-2 text-[13px] text-gypi-dim">
          {(datos.ordenes || []).length ? "Ninguna orden con ese filtro." : "Todavía no hay órdenes de pago. Armá la primera con \"+ Orden de pago\" o desde la ficha del proveedor (💸 Pagar)."}
        </p>
      )}
      </>)}

      {nueva && <NuevaOrden datos={datos} onCerrar={() => setNueva(false)} onGuardada={(o) => { setNueva(false); setAbierta(o.id); cargar(); }} />}
      {orden && <Detalle orden={orden} datos={datos} url={datos.links?.[orden.id]} onCerrar={() => setAbierta(null)} onCambio={cargar} />}
      {nuevoResumen && <NuevoResumen datos={datos} onCerrar={() => setNuevoResumen(false)} onGuardado={(r) => { setNuevoResumen(false); setVerResumenes(true); setPorOc(false); setResumenAbierto(r.id); cargar(); }} />}
      {resumen && !orden && <DetalleResumen resumen={resumen} datos={datos} url={datos.links_resumen?.[resumen.id]} onCerrar={() => setResumenAbierto(null)} onCambio={cargar} onAbrirOrden={setAbierta} />}
      {cfo && <DatosCfo cfo={datos.cfo} onCerrar={() => setCfo(false)} onGuardado={() => { setCfo(false); cargar(); }} />}
    </div>
  );
}
