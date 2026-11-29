'use client';
// app/components/CargarFactura.jsx — D2 de la auditoría del 28/11: el único
// "🧾 Cargar factura" para toda factura de compra (reglas en
// app/lib/cargarFactura.js). Pregunta de qué proveedor es; si tiene una orden
// de compra esperando la factura, la muestra primero; si no, ofrece los demás
// caminos que puede usar la persona: materiales sin orden (a mano o subiendo
// el PDF o la foto), un gasto o servicio (Finanzas) o la caja que tiene a
// cargo. Lo usan Compras y Finanzas → ➕ Cargar → 🧾 Factura o gasto.
import { useEffect, useMemo, useRef, useState } from "react";
import { sb } from "../lib/supabase";
import { ESTADOS_OC } from "../lib/ordenesCompra";
import { caminoSugerido, ordenesSinFactura, proveedoresConOrden } from "../lib/cargarFactura";
import Modal from "./ui/Modal";

const fechaCorta = (f) => (f ? String(f).slice(0, 10).split("-").reverse().join("/") : "");
const TARJETA = "w-full min-h-[60px] text-left px-3 py-2 rounded-xl border cursor-pointer font-body";

/**
 * La ventana de 🧾 Cargar factura.
 * @param {object} p
 * @param {{ id: string, icono: string, nombre: string, detalle: string }[]} p.caminos  De caminosFactura().
 * @param {(e: { camino: string, ocId?: number|null, proveedor?: string, archivo?: File|null, modo?: "mano"|"archivo" }) => void} p.onElegir
 * @param {() => void} p.onCerrar
 * @param {object[]} [p.ordenes]  Las OC (para pruebas); si no viene y hay camino "oc", las busca.
 */
export function VentanaCargarFactura({ caminos, onElegir, onCerrar, ordenes: ordenesDe = null }) {
  const conOc = caminos.some((c) => c.id === "oc");
  const [ordenes, setOrdenes] = useState(ordenesDe);
  const [proveedor, setProveedor] = useState("");
  const archivo = useRef(null);

  useEffect(() => {
    if (!conOc || ordenesDe) return;
    let vivo = true;
    sb.get("ordenes_compra?estado=in.(enviada,recibida_parcial,recibida,cerrada_faltantes)&select=id,numero,proveedor_nombre,estado,factura_numero,factura_fecha,created_at&order=numero.desc&limit=500")
      .then((rows) => { if (vivo) setOrdenes(rows || []); })
      .catch(() => { if (vivo) setOrdenes([]); });
    return () => { vivo = false; };
  }, [conOc, ordenesDe]);

  const ocs = useMemo(() => ordenesSinFactura(ordenes, proveedor), [ordenes, proveedor]);
  const sugeridos = useMemo(() => proveedoresConOrden(ordenes), [ordenes]);
  const otros = caminos.filter((c) => c.id !== "oc");
  const sugerido = caminoSugerido(caminos, ocs);
  const elegir = (e) => onElegir({ proveedor: proveedor.trim(), ...e });

  const subir = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) elegir({ camino: "suelta", modo: "archivo", archivo: file });
  };

  return (
    <Modal open onClose={onCerrar} title="🧾 Cargar factura" maxWidth={560}>
      <div className="flex flex-col gap-3">
        {conOc && (
          <label className="flex flex-col gap-1 text-[14px] font-semibold text-gypi-text">
            ¿De qué proveedor es?
            <input className="g-input w-full" value={proveedor} onChange={(e) => setProveedor(e.target.value)} list="cargar-factura-proveedores"
              autoComplete="off" maxLength={120} placeholder="Nombre del proveedor" autoFocus />
            <datalist id="cargar-factura-proveedores">{sugeridos.map((p) => <option key={p} value={p} />)}</datalist>
            <span className="text-[12px] font-normal text-gypi-dim">Si tiene una orden de compra esperando la factura, Gypi te la muestra.</span>
          </label>
        )}

        {ocs.length > 0 && (
          <section aria-label="Órdenes de compra esperando la factura" className="flex flex-col gap-1.5">
            <div role="status" className="text-[14px] font-semibold text-gypi-text">
              ✅ {ocs.length === 1 ? "Encontré una orden de compra" : `Encontré ${ocs.length} órdenes de compra`} de este proveedor esperando la factura. Cargala ahí:
            </div>
            {ocs.slice(0, 6).map((o) => (
              <button key={o.id} type="button" onClick={() => elegir({ camino: "oc", ocId: o.id })}
                className={`${TARJETA} border-gypi-amber bg-gypi-amber/10 text-gypi-text`}>
                <span className="block text-[15px] font-bold">📄 OC N° {o.numero} · {o.proveedor_nombre}</span>
                <span className="block text-[12px] text-gypi-dim">{ESTADOS_OC[o.estado]?.icono} {ESTADOS_OC[o.estado]?.nombre || o.estado} · {fechaCorta(o.created_at)}</span>
              </button>
            ))}
          </section>
        )}

        {conOc && !ocs.length && proveedor.trim().length >= 3 && ordenes && (
          <p role="status" className="m-0 text-[13px] text-gypi-dim">
            Este proveedor no tiene órdenes de compra esperando factura.{" "}
            <button type="button" onClick={() => elegir({ camino: "oc", ocId: null })}
              className="min-h-[44px] p-0 bg-transparent border-none text-[13px] font-semibold text-gypi-amber-ink underline cursor-pointer font-body">
              Ver todas las órdenes sin factura
            </button>
          </p>
        )}

        {otros.length > 0 && (
          <section aria-label="Otros caminos" className="flex flex-col gap-1.5">
            {conOc && <div className="text-[13px] font-semibold text-gypi-dim">{ocs.length ? "¿No es de esa orden?" : "Si no es de una orden de compra:"}</div>}
            {otros.map((c) => (c.id === "suelta" ? (
              <div key={c.id} className={`${TARJETA} cursor-default ${sugerido === c.id ? "border-gypi-amber" : "border-gypi-border"} bg-gypi-surface`}>
                <span className="block text-[15px] font-bold text-gypi-text">{c.icono} {c.nombre}</span>
                <span className="block text-[12px] text-gypi-dim mb-2">{c.detalle}</span>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="g-btn g-btn-secondary" onClick={() => archivo.current?.click()}>📎 Subir el PDF o una foto</button>
                  <button type="button" className="g-btn g-btn-secondary" onClick={() => elegir({ camino: "suelta", modo: "mano" })}>✍️ Cargarla a mano</button>
                </div>
                <input ref={archivo} type="file" accept="application/pdf,image/*" className="hidden" aria-label="Archivo de la factura" onChange={subir} />
              </div>
            ) : (
              <button key={c.id} type="button" onClick={() => elegir({ camino: c.id })}
                className={`${TARJETA} ${sugerido === c.id ? "border-gypi-amber" : "border-gypi-border"} bg-gypi-surface text-gypi-text`}>
                <span className="block text-[15px] font-bold">{c.icono} {c.nombre}</span>
                <span className="block text-[12px] text-gypi-dim">{c.detalle}</span>
              </button>
            )))}
          </section>
        )}
      </div>
    </Modal>
  );
}

/**
 * El botón 🧾 Cargar factura con su ventana.
 * @param {{ caminos: object[], onElegir: Function, className?: string }} props
 */
export default function BotonCargarFactura({ caminos, onElegir, className = "g-btn g-btn-primary" }) {
  const [abierta, setAbierta] = useState(false);
  if (!caminos.length) return null;
  return (
    <>
      <button type="button" className={className} onClick={() => setAbierta(true)}>🧾 Cargar factura</button>
      {abierta && <VentanaCargarFactura caminos={caminos} onCerrar={() => setAbierta(false)} onElegir={(e) => { setAbierta(false); onElegir(e); }} />}
    </>
  );
}
