'use client';
// app/components/FinanzasPagosDetalle.jsx — detalle de una orden de pago y
// resúmenes de pago (salieron de FinanzasPagos.jsx en la auditoría 24/12, C1).
import { useMemo, useState } from "react";
import { hoyAr, plata } from "../lib/finanzasOperaciones";
import {
  ESTADOS_ORDEN, accionesOrden, adjuntosDe, comprobantesFactura, fechaCorta, imprimirOrdenPago, mandadaAlCfo, sinRegistrar, sumasPagos, textoForma, textoPlazo, vistaPorCfo,
} from "../lib/finanzasPagos";
import { Modal } from "./ui";
import { useToast } from "./ui/Toast";
import {
  ESTADOS_RESUMEN, iconoClase, imprimirResumenPago, puedeEntrar, renglonesResumen, totalesResumen,
} from "../lib/finanzasResumenPago";
import Comprobantes from "./FinanzasComprobantes";
import RescateFci from "./RescateFci";

import SeleccionarTodos from "./ui/SeleccionarTodos";
import { useContable } from "./FinanzasContable";
import { ACCIONES_CONTABLE, esperaAlDueno } from "../lib/finanzasContable";

import { postPagos, mandarWhatsapp, mandarWhatsappResumen, BotonComprobante, campo } from "./FinanzasPagosComun";
import { NuevaOrden } from "./FinanzasPagosNueva";

export function Detalle({ orden, datos, url, onCerrar, onCambio, corregirAlAbrir = false }) {
  const resumen = orden.resumen_id ? (datos.resumenes || []).find((r) => r.id === orden.resumen_id) : null;
  const toast = useToast();
  const [fecha, setFecha] = useState(hoyAr());
  const [haciendo, setHaciendo] = useState(null);
  const [confirmarAnular, setConfirmarAnular] = useState(false);
  const [error, setError] = useState(null);
  // 19/11: varios movimientos del banco pueden ser este pago → cuál es
  const [elegir, setElegir] = useState(null);
  const [unir, setUnir] = useState({});
  const est = ESTADOS_ORDEN[orden.estado] || { nombre: orden.estado, icono: "" };
  // P1 parte 2 (20/12): Administración contable arma y manda; pagar, anular y corregir, el Dueño
  const contable = useContable();
  const acciones = accionesOrden(orden.estado, orden).filter((a) => !contable || ACCIONES_CONTABLE.pagos.includes(a));
  const marcada = sinRegistrar(orden);
  // ✏ Corregir (06/12): si estaba pagada, al guardar se vuelve a pagar con la misma fecha
  const [corrigiendo, setCorrigiendo] = useState(corregirAlAbrir);
  async function corregida(_o, d) {
    setCorrigiendo(false);
    onCambio();
    if (d?.pagar_de_nuevo) {
      if (d.fecha_pago) setFecha(d.fecha_pago);
      await hacer("pagar", { fecha: d.fecha_pago });
    }
  }

  async function hacer(accion, extra = {}) {
    setError(null);
    setHaciendo(accion);
    try {
      const d = await postPagos({ accion, id: orden.id, ...extra });
      if (accion === "mandar" && d.url) mandarWhatsapp(d.orden, d.url, datos);
      const pago = d.unidas
        ? `Pago registrado. ${d.unidas === 1 ? "Se unió con el movimiento que ya estaba en el banco" : `Se unió con ${d.unidas} movimientos que ya estaban en el banco`}: no quedó repetido`
        : "Pago registrado: se generaron las operaciones y los cheques";
      toast.success({ mandar: "Abrimos WhatsApp con el link para el CFO", pagar: pago, marcar_pagada: "Orden marcada pagada. No se registró nada: el movimiento entra con el extracto o la caja", anular: "Orden anulada", comprobante: extra.url ? "Comprobante guardado" : "Comprobante quitado", adjuntos: "Adjuntos guardados" }[accion]);
      setElegir(null);
      onCambio();
    } catch (e) {
      if (accion === "pagar" && Array.isArray(e.datos?.elegir)) {
        setElegir(e.datos.elegir);
        setUnir(Object.fromEntries(e.datos.elegir.map((x) => [String(x.i), String(x.opciones[0]?.id ?? "nueva")])));
      } else {
        setError(e.message);
      }
    } finally {
      setHaciendo(null);
    }
  }

  function pdf() {
    setError(null);
    try { imprimirOrdenPago({ empresa: datos.empresa, orden }); } catch (e) { setError(e.message); }
  }

  return (
    <Modal open onClose={onCerrar} title={`Orden de pago N° ${orden.numero}`} maxWidth={600}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <div>
          <div className="text-[17px] font-bold">{orden.proveedor_nombre}</div>
          <div className="text-[13px] text-gypi-dim">{est.icono} {est.nombre} · {fechaCorta(orden.fecha)}{orden.cargada_por_nombre ? ` · ${orden.cargada_por_nombre}` : ""}</div>
        </div>
        {esperaAlDueno(orden) && (
          <p className="m-0 text-[13px] font-semibold text-gypi-amber-ink">
            {contable ? "⏳ La armaste vos: espera que el Dueño la apruebe y la pague." : `✅ La armó ${orden.cargada_por_nombre || "Administración"} (Administración contable): espera tu aprobación. Registrá el pago para aprobarla.`}
          </p>
        )}
        <p className="m-0 text-[22px] font-bold font-mono">{plata(orden.total, "ARS")}</p>
        <ul className="list-none m-0 p-0 flex flex-col gap-1" aria-label="Formas de pago">
          {(orden.formas || []).map((f, i) => (
            <li key={i} className="flex flex-col text-[13px]">
              <div className="flex items-baseline gap-2">
                <span className="flex-1 min-w-0">{textoForma(f)}</span>
                <span className="font-mono font-semibold">{plata(f.importe, "ARS")}</span>
              </div>
              {f.plazo_fijo && (
                <div className="flex items-baseline gap-2 pl-4 text-gypi-dim">
                  <span className="flex-1 min-w-0">{textoPlazo(f, orden.fecha)}</span>
                  <span className="font-mono">{plata(f.plazo_fijo.importe, "ARS")}</span>
                </div>
              )}
            </li>
          ))}
        </ul>
        {sumasPagos([orden]).plazos > 0 && <RescateFci compacto {...sumasPagos([orden])} />}
        {(orden.facturas || []).length > 0 && (
          <div className="text-[13px] text-gypi-dim">
            Paga: {(orden.facturas || []).map((f) => `${fechaCorta(f.fecha)} ${f.detalle} (${plata(f.importe, "ARS")})`).join(" · ")}
            {/* 22/11: el PDF o la foto de cada factura (los ve también el CFO) */}
            {(orden.facturas || []).flatMap(comprobantesFactura).map((a) => (
              <a key={a.url} href={a.url} target="_blank" rel="noopener noreferrer" className="ml-2 text-gypi-cyan underline">{a.tipo === "pdf" ? "📄" : "🖼"} {a.nombre}</a>
            ))}
          </div>
        )}
        {orden.notas && <p className="m-0 text-[13px]">📝 {orden.notas}</p>}
        {vistaPorCfo(orden) ? (
          <p className="m-0 text-[13px] text-gypi-green">
            👍 {orden.decidida_por_nombre || "El CFO"} la vio el {fechaCorta(String(orden.decidida_at).slice(0, 10))}
          </p>
        ) : mandadaAlCfo(orden) ? (
          <p className="m-0 text-[13px] text-gypi-dim">📲 Mandada al CFO{orden.enviada_at ? ` el ${fechaCorta(String(orden.enviada_at).slice(0, 10))}` : ""}. Todavía no apretó 👍 Visto.</p>
        ) : null}
        {marcada && (
          <p className="m-0 text-[13px] text-gypi-amber-ink">
            ✓ Marcada pagada el {fechaCorta(orden.pagada_fecha)}{orden.pagada_por_nombre ? ` por ${orden.pagada_por_nombre}` : ""}, sin registrar. El movimiento entra con el extracto del banco o la planilla de caja: al subir el extracto, Gypi te ofrece unirlo con esta orden. Si hace falta, registralo ahora con 💸 Registrar pago.
          </p>
        )}
        {orden.estado === "pagada" && !marcada && (
          <p className="m-0 text-[13px] text-gypi-dim">
            💸 Pagada el {fechaCorta(orden.pagada_fecha)}{orden.pagada_por_nombre ? ` por ${orden.pagada_por_nombre}` : ""}. Las operaciones están en Movimientos y los cheques en Cheques.
          </p>
        )}
        {orden.estado !== "anulada" && url && (
          <p className="m-0 text-[12px] text-gypi-dim break-all">Link para el CFO: {url}</p>
        )}
        {resumen && <p className="m-0 text-[13px] text-gypi-dim">📋 Está en el resumen N° {resumen.numero}</p>}
        {/* 19/11 (198): facturas o presupuestos; se pueden sumar o quitar mientras no esté anulada */}
        {(orden.estado !== "anulada" || adjuntosDe(orden).length > 0) && (
          <Comprobantes titulo="Facturas o presupuestos" lista={adjuntosDe(orden)} disabled={!!haciendo || orden.estado === "anulada"}
            onCambio={(lista) => hacer("adjuntos", { lista })} />
        )}
        {orden.estado !== "anulada" && !datos.falta_186 && (
          <div className="flex flex-wrap items-center gap-2">
            {orden.comprobante_url && <a className="text-[13px] font-semibold text-gypi-amber-ink" href={orden.comprobante_url} target="_blank" rel="noopener noreferrer">📎 Ver comprobante</a>}
            <BotonComprobante url={orden.comprobante_url} etiqueta="📎 Cargar comprobante (opcional)" disabled={!!haciendo} onSubido={(u) => hacer("comprobante", { url: u })} />
            {orden.comprobante_url && <button type="button" className="g-btn g-btn-secondary text-[13px]" disabled={!!haciendo} onClick={() => hacer("comprobante", { url: null })}>Quitar</button>}
          </div>
        )}

        {acciones.includes("pagar") && (
          <div className="flex flex-wrap items-end gap-2 p-2 rounded-lg border border-gypi-border">
            {campo("Fecha del pago", <input type="date" className="g-input" aria-label="Fecha del pago" value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} />)}
            <button type="button" className="g-btn g-btn-primary flex-1" disabled={!!haciendo} onClick={() => hacer("pagar", { fecha, ...(elegir ? { unir } : {}) })}>
              {haciendo === "pagar" ? "Registrando…" : "💸 Registrar pago"}
            </button>
            {/* 23/11: pagada sin registrar; el movimiento llega con el extracto o la caja */}
            {acciones.includes("marcar_pagada") && (
              <button type="button" className="g-btn g-btn-secondary flex-1" disabled={!!haciendo} onClick={() => hacer("marcar_pagada", { fecha })}>
                {haciendo === "marcar_pagada" ? "Marcando…" : "✓ Marcar pagada (sin registrar)"}
              </button>
            )}
            {acciones.includes("marcar_pagada") && (
              <p className="basis-full m-0 text-[12px] text-gypi-dim">&quot;Marcar pagada&quot; no crea movimientos, ni e-cheq, ni entrega cheques de terceros: el pago se registra cuando subís el extracto del banco o la planilla de caja.</p>
            )}
            {elegir && (
              <div role="group" aria-label="Qué movimiento del banco es este pago" className="basis-full flex flex-col gap-2 p-2 rounded-lg bg-gypi-amber/10 border border-gypi-amber/40 text-[13px]">
                <p className="m-0">Este pago ya puede estar en el banco (por ejemplo, del extracto). Elegí cuál es, así no queda repetido, y apretá de nuevo 💸 Registrar pago.</p>
                {elegir.map((x) => (
                  <fieldset key={x.i} className="m-0 p-0 border-0 flex flex-col gap-1">
                    <legend className="font-semibold">{textoForma(orden.formas?.[x.i] || {})} · {plata(x.importe, "ARS")}</legend>
                    {x.opciones.map((o) => (
                      <label key={o.id} className="flex items-start gap-2">
                        <input type="radio" name={`unir-${x.i}`} checked={unir[String(x.i)] === String(o.id)} onChange={() => setUnir((u) => ({ ...u, [String(x.i)]: String(o.id) }))} />
                        <span>{fechaCorta(o.fecha)} · {[o.tipo, o.entidad || o.descripcion].filter(Boolean).join(" · ")}</span>
                      </label>
                    ))}
                    <label className="flex items-start gap-2">
                      <input type="radio" name={`unir-${x.i}`} checked={unir[String(x.i)] === "nueva"} onChange={() => setUnir((u) => ({ ...u, [String(x.i)]: "nueva" }))} />
                      <span>Ninguno: es otro pago, cargarlo nuevo</span>
                    </label>
                  </fieldset>
                ))}
              </div>
            )}
          </div>
        )}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        {confirmarAnular ? (
          <div className="flex flex-col gap-2 p-2 rounded-lg border border-gypi-red">
            <p className="m-0 text-[13px]">
              {orden.estado === "pagada" && marcada
                ? "¿Anular la orden? Estaba marcada pagada sin registrar, así que no hay movimientos para deshacer."
                : orden.estado === "pagada"
                ? "¿Anular la orden pagada? Se anulan sus operaciones, los e-cheq que emitió y los cheques de terceros vuelven a la cartera. Lo que se unió con el extracto del banco queda como estaba antes."
                : "¿Anular la orden? El link del CFO deja de servir."}
            </p>
            <div className="flex gap-2">
              <button type="button" className="g-btn g-btn-secondary flex-1" onClick={() => setConfirmarAnular(false)}>No</button>
              <button type="button" className="g-btn g-btn-danger flex-1" disabled={!!haciendo} onClick={() => hacer("anular")}>{haciendo === "anular" ? "Anulando…" : "Sí, anular"}</button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="g-btn g-btn-secondary flex-1" onClick={pdf}>📄 PDF</button>
            {acciones.includes("mandar") && (
              <button type="button" className="g-btn g-btn-secondary flex-1" disabled={!!haciendo} onClick={() => hacer("mandar")}>
                {url ? "📲 Mandar el link de nuevo" : "📲 Mandar al CFO"}
              </button>
            )}
            {acciones.includes("anular") && <button type="button" className="g-btn g-btn-secondary flex-1" disabled={!!haciendo} onClick={() => setCorrigiendo(true)}>✏ Corregir</button>}
            {acciones.includes("anular") && <button type="button" className="g-btn g-btn-secondary flex-1" onClick={() => setConfirmarAnular(true)}>🚫 Anular</button>}
          </div>
        )}
      </div>
      {corrigiendo && <NuevaOrden datos={datos} corregir={orden} onCerrar={() => setCorrigiendo(false)} onGuardada={corregida} />}
    </Modal>
  );
}

/* ─── Resumen de órdenes de pago (186) ───────────────────────────────── */

export function Totales({ ordenes }) {
  const t = totalesResumen(ordenes);
  return (
    <div className="flex flex-col gap-1 p-3 rounded-lg border border-gypi-border bg-gypi-surface text-[14px]" aria-label="Totales del resumen">
      <div className="flex items-baseline gap-2"><span className="flex-1">⚡ Transferencia, efectivo o inmediato</span><b className="font-mono">{plata(t.inmediato, "ARS")}</b></div>
      <div className="flex items-baseline gap-2"><span className="flex-1">🧾 Cheques (e-cheq y de terceros)</span><b className="font-mono">{plata(t.cheques, "ARS")}</b></div>
      {t.cliente > 0 && <div className="flex items-baseline gap-2"><span className="flex-1">🤝 Lo pagan clientes directo al proveedor</span><b className="font-mono">{plata(t.cliente, "ARS")}</b></div>}
      <div className="flex items-baseline gap-2 border-t border-gypi-border pt-1 text-[16px]"><span className="flex-1 font-bold">Total · {t.ordenes} {t.ordenes === 1 ? "orden" : "órdenes"}</span><b className="font-mono">{plata(t.total, "ARS")}</b></div>
      <RescateFci compacto transferencia={t.porForma.transferencia} plazos={t.plazos} cantidadPlazos={t.cantidadPlazos} rescatar={t.rescatar} />
    </div>
  );
}

/** Tabla del resumen: fecha, proveedor, medio de pago, importe y comprobante. */
export function TablaResumen({ ordenes }) {
  const filas = renglonesResumen(ordenes);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px] border-collapse" aria-label="Pagos del resumen">
        <thead>
          <tr className="text-gypi-dim text-left">
            <th className="font-semibold py-1 px-1.5">Fecha</th>
            <th className="font-semibold py-1 px-1.5">Proveedor</th>
            <th className="font-semibold py-1 px-1.5">Medio de pago</th>
            <th className="font-semibold py-1 px-1.5 text-right">Importe</th>
            <th className="font-semibold py-1 px-1.5">Comprobante</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((r, i) => (
            <tr key={`${r.orden_id}-${i}`} className="border-t border-gypi-border align-top">
              <td className="py-1 px-1.5 font-mono whitespace-nowrap">{fechaCorta(r.fecha)}</td>
              <td className="py-1 px-1.5">{r.proveedor} <span className="block text-[12px] text-gypi-dim">OP N° {r.numero}</span></td>
              <td className="py-1 px-1.5">{iconoClase(r.clase)} {r.medio}{r.plazo && <span className="block text-[12px] text-gypi-dim">{r.plazo.texto} · {plata(r.plazo.importe, "ARS")}</span>}</td>
              <td className="py-1 px-1.5 text-right font-mono whitespace-nowrap">{plata(r.importe, "ARS")}</td>
              <td className="py-1 px-1.5">{r.comprobante ? <a className="font-semibold text-gypi-amber-ink" href={r.comprobante} target="_blank" rel="noopener noreferrer">📎 Ver</a> : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function NuevoResumen({ datos, onCerrar, onGuardado }) {
  const toast = useToast();
  const libres = useMemo(() => (datos.ordenes || []).filter(puedeEntrar), [datos.ordenes]);
  const [elegidas, setElegidas] = useState(() => new Set());
  const [comprobantes, setComprobantes] = useState({});
  const [fecha, setFecha] = useState(hoyAr());
  const [notas, setNotas] = useState("");
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);

  const elegir = (id) => setElegidas((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const seleccion = libres.filter((o) => elegidas.has(o.id)).map((o) => ({ ...o, comprobante_url: comprobantes[o.id] || o.comprobante_url || null }));

  async function guardar(mandar) {
    setError(null);
    setGuardando(true);
    try {
      const d = await postPagos({
        accion: "resumen_crear", mandar,
        resumen: { ordenes: [...elegidas], fecha, notas },
        comprobantes: Object.fromEntries(Object.entries(comprobantes).filter(([id]) => elegidas.has(Number(id)))),
      });
      if (mandar && d.url) mandarWhatsappResumen(d.resumen, seleccion, d.url, datos);
      toast.success(mandar ? `Resumen N° ${d.resumen.numero} listo: mandáselo al CFO por WhatsApp` : `Resumen N° ${d.resumen.numero} guardado`);
      if (d.afuera) toast.error(`${d.afuera} ${d.afuera === 1 ? "orden quedó" : "órdenes quedaron"} afuera: ya estaban en otro resumen`);
      onGuardado(d.resumen);
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }

  return (
    <Modal open onClose={onCerrar} title="Resumen de órdenes de pago" maxWidth={720}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0 text-[13px] text-gypi-dim">Elegí las órdenes sin pagar que van juntas. A cada una le podés cargar la foto del comprobante (no es obligatorio).</p>
        {libres.length ? (
          <fieldset className="border border-gypi-border rounded-lg p-2 m-0">
            <legend className="text-[13px] font-semibold px-1">Órdenes de pago</legend>
            <SeleccionarTodos etiqueta="las órdenes de pago" total={libres.length} elegidos={libres.filter((o) => elegidas.has(o.id)).length}
              onTodos={() => setElegidas(new Set(libres.map((o) => o.id)))} onNinguno={() => setElegidas(new Set())} />
            <ul className="list-none m-0 p-0 flex flex-col gap-1 max-h-[38vh] overflow-y-auto">
              {libres.map((o) => {
                const est = ESTADOS_ORDEN[o.estado] || { nombre: o.estado, icono: "" };
                const comp = comprobantes[o.id] || o.comprobante_url;
                return (
                  <li key={o.id} className="flex flex-wrap items-center gap-2 border-t border-gypi-border pt-1">
                    <label className="flex items-baseline gap-2 text-[13px] min-h-[44px] cursor-pointer flex-1 min-w-[220px]">
                      <input type="checkbox" checked={elegidas.has(o.id)} onChange={() => elegir(o.id)} aria-label={`Sumar la orden N° ${o.numero}`} />
                      <span className="font-mono text-[12px] text-gypi-dim">N° {o.numero} · {fechaCorta(o.fecha)}</span>
                      <span className="flex-1 min-w-0 truncate font-semibold">{o.proveedor_nombre}</span>
                      <span className="font-mono font-semibold">{plata(o.total, "ARS")}</span>
                      <span className="text-[12px] text-gypi-dim">{est.icono}</span>
                    </label>
                    {elegidas.has(o.id) && (
                      <span className="flex items-center gap-2">
                        {comp && <a className="text-[13px] font-semibold text-gypi-green" href={comp} target="_blank" rel="noopener noreferrer">✓ Comprobante</a>}
                        <BotonComprobante url={comp} onSubido={(u) => setComprobantes((c) => ({ ...c, [o.id]: u }))} />
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </fieldset>
        ) : (
          <p className="m-0 text-[13px] text-gypi-dim">No hay órdenes para juntar: solo entran las que todavía no están pagadas, y las que hay ya están en otro resumen. Armá órdenes con &quot;+ Orden de pago&quot;.</p>
        )}
        {seleccion.length > 0 && <Totales ordenes={seleccion} />}
        <div className="flex flex-wrap gap-2">
          {campo("Fecha del resumen", <input type="date" className="g-input" aria-label="Fecha del resumen" value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} />)}
          <div className="flex-1 min-w-[220px]">{campo("Nota para el CFO (opcional)", <input className="g-input w-full" aria-label="Nota del resumen" value={notas} maxLength={500} onChange={(e) => setNotas(e.target.value)} />)}</div>
        </div>
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="g-btn g-btn-secondary" disabled={guardando || !elegidas.size} onClick={() => guardar(false)}>Guardar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={guardando || !elegidas.size} onClick={() => guardar(true)}>
            {guardando ? "Guardando…" : "Guardar e invitar al CFO"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function DetalleResumen({ resumen, datos, url, onCerrar, onCambio, onAbrirOrden }) {
  const toast = useToast();
  const [haciendo, setHaciendo] = useState(null);
  const [confirmarAnular, setConfirmarAnular] = useState(false);
  const [error, setError] = useState(null);
  const ordenes = (datos.ordenes || []).filter((o) => o.resumen_id === resumen.id);
  const est = ESTADOS_RESUMEN[resumen.estado] || { nombre: resumen.estado, icono: "" };
  const t = totalesResumen(ordenes);

  async function hacer(accion) {
    setError(null);
    setHaciendo(accion);
    try {
      const d = await postPagos({ accion, id: resumen.id });
      if (accion === "resumen_mandar" && d.url) mandarWhatsappResumen(d.resumen, ordenes, d.url, datos);
      toast.success(accion === "resumen_mandar" ? "Abrimos WhatsApp con el link para el CFO" : "Resumen anulado: las órdenes siguen como estaban");
      onCambio();
      if (accion === "resumen_anular") onCerrar();
    } catch (e) {
      setError(e.message);
    } finally {
      setHaciendo(null);
    }
  }

  function pdf() {
    setError(null);
    try { imprimirResumenPago({ empresa: datos.empresa, resumen, ordenes }); } catch (e) { setError(e.message); }
  }

  return (
    <Modal open onClose={onCerrar} title={`Resumen de órdenes de pago N° ${resumen.numero}`} maxWidth={760}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <div className="text-[13px] text-gypi-dim">
          {est.icono} {est.nombre} · {fechaCorta(resumen.fecha)}{resumen.cargado_por_nombre ? ` · ${resumen.cargado_por_nombre}` : ""} · {t.pagadas} de {t.ordenes} pagadas · 👍 {t.vistas} vistas
        </div>
        <TablaResumen ordenes={ordenes} />
        <Totales ordenes={ordenes} />
        {resumen.notas && <p className="m-0 text-[13px]">📝 {resumen.notas}</p>}
        {url && <p className="m-0 text-[12px] text-gypi-dim break-all">Link para el CFO: {url}</p>}
        <div className="flex flex-wrap gap-1">
          {ordenes.filter((o) => o.estado !== "anulada").map((o) => (
            <button key={o.id} type="button" className="g-btn g-btn-secondary text-[12px]" onClick={() => onAbrirOrden(o.id)}>OP N° {o.numero} {o.comprobante_url ? "📎" : ""}</button>
          ))}
        </div>
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        {confirmarAnular ? (
          <div className="flex flex-col gap-2 p-2 rounded-lg border border-gypi-red">
            <p className="m-0 text-[13px]">¿Anular el resumen? Las órdenes no cambian y quedan libres para otro resumen. El link del resumen deja de servir.</p>
            <div className="flex gap-2">
              <button type="button" className="g-btn g-btn-secondary flex-1" onClick={() => setConfirmarAnular(false)}>No</button>
              <button type="button" className="g-btn g-btn-danger flex-1" disabled={!!haciendo} onClick={() => hacer("resumen_anular")}>{haciendo === "resumen_anular" ? "Anulando…" : "Sí, anular"}</button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="g-btn g-btn-secondary flex-1" onClick={pdf}>📄 PDF</button>
            <button type="button" className="g-btn g-btn-primary flex-1" disabled={!!haciendo || !t.ordenes} onClick={() => hacer("resumen_mandar")}>
              {haciendo === "resumen_mandar" ? "Abriendo…" : resumen.estado === "enviado" ? "📲 Mandar el link de nuevo" : "📲 Invitar al CFO"}
            </button>
            <button type="button" className="g-btn g-btn-secondary flex-1" onClick={() => setConfirmarAnular(true)}>🚫 Anular</button>
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ─── A quién se le manda ────────────────────────────────────────────── */

export function DatosCfo({ cfo, onCerrar, onGuardado }) {
  const [nombre, setNombre] = useState(cfo?.nombre || "");
  const [telefono, setTelefono] = useState(cfo?.telefono || "");
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  async function guardar() {
    setGuardando(true);
    try {
      await postPagos({ accion: "cfo", nombre, telefono });
      onGuardado();
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }
  return (
    <Modal open onClose={onCerrar} title="¿Quién aprueba los pagos?" maxWidth={440}>
      <div className="flex flex-col gap-3">
        <p className="m-0 text-[13px] text-gypi-dim">El link de cada orden se le manda por WhatsApp a esta persona. No necesita usuario en Gypi.</p>
        {campo("Nombre", <input className="g-input w-full" aria-label="Nombre del CFO" value={nombre} maxLength={80} onChange={(e) => setNombre(e.target.value)} />)}
        {campo("WhatsApp", <input className="g-input w-full" aria-label="WhatsApp del CFO" inputMode="tel" placeholder="351 555 1234" value={telefono} maxLength={30} onChange={(e) => setTelefono(e.target.value)} />)}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={guardando} onClick={guardar}>{guardando ? "Guardando…" : "Guardar"}</button>
        </div>
      </div>
    </Modal>
  );
}

/* ─── Pantalla ───────────────────────────────────────────────────────── */
