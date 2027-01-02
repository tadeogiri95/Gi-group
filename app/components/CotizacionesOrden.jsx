'use client';
// app/components/CotizacionesOrden.jsx — Orden "A cotizar" (125): pedir precio
// a varios proveedores, anotar lo que contestó cada uno y elegir al ganador.
// Salió de OrdenesCompra.jsx (auditoría 01/01/2027, cambio 9: estaba en 991
// líneas con el tope en 1000). Es el mismo código, sin cambios.
import { useCallback, useEffect, useState } from "react";
import { sb, sbGetAll } from "../lib/supabase";
import { faltaTabla, numeroWhatsapp } from "../lib/compras";
import { importeTexto, leerImporte, imprimirOrdenCompra, cotizacionMasBarata, textoCotizacion } from "../lib/ordenesCompra";
import { OPCION_NUEVA, VentanaAltaPersona } from "./AltaPersona";
import { numTexto, fechaCorta, postCompras } from "./ordenesCompraComun";

const AVISO_MIGRACION_125 = "Para pedir cotizaciones falta correr la migración 125 en Supabase.";
const formCotizacion = (c) => ({ total: numTexto(c.total), plazo: c.plazo_dias === null || c.plazo_dias === undefined ? "" : String(c.plazo_dias), nota: c.nota || "" });

/**
 * Orden "A cotizar" (125): se elige a qué proveedores pedirle precio, a cada
 * uno se le manda el pedido de cotización (PDF, WhatsApp o email, sin
 * precios), se anota lo que contestó (total sin IVA, plazo y nota) y al
 * elegir al ganador la orden pasa a ser suya.
 */
export default function CotizacionesOrden({ oc, ocVista, items, empresa, onCambio }) {
  const [cotizaciones, setCotizaciones] = useState(null);
  const [proveedores, setProveedores] = useState([]);
  const [forms, setForms] = useState({});
  const [elegido, setElegido] = useState("");
  const [alta, setAlta] = useState(false);
  const [faltaMigracion, setFaltaMigracion] = useState(false);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const nombreEmpresa = empresa?.nombre || empresa?.nombre_corto || "";

  const cargar = useCallback(async () => {
    try {
      const [cots, provs] = await Promise.all([
        sb.get(`ordenes_compra_cotizaciones?orden_id=eq.${oc.id}&order=id.asc`).catch((e) => {
          if (faltaTabla(e, "ordenes_compra_cotizaciones")) { setFaltaMigracion(true); return []; }
          throw e;
        }),
        sbGetAll("proveedores?activo=eq.true&select=id,nombre,contacto,whatsapp,email,cuit,condicion_pago&order=nombre.asc", { maxFilas: 5000 }).then((r) => r.data || []),
      ]);
      setCotizaciones(cots || []);
      setProveedores(provs);
      setForms(Object.fromEntries((cots || []).map((c) => [c.id, formCotizacion(c)])));
    } catch {
      setCotizaciones([]);
      setError("No se pudieron leer las cotizaciones");
    }
  }, [oc.id]);
  useEffect(() => { cargar(); }, [cargar]);

  const hacer = async (body, mensaje, { recargarOrden = false } = {}) => {
    setError(null);
    setAviso(null);
    setEnviando(true);
    try {
      await postCompras(body);
      setAviso(mensaje);
      if (recargarOrden) await onCambio();
      else await cargar();
    } catch (e) {
      setError(e.message);
    }
    setEnviando(false);
  };

  const agregar = () => {
    if (!elegido) { setError("Elegí el proveedor al que le querés pedir cotización"); return; }
    setElegido("");
    hacer({ accion: "oc_cotizacion_pedir", id: oc.id, proveedores: [Number(elegido)] }, "Proveedor agregado. Mandale el pedido por WhatsApp, email o PDF.");
  };

  const guardar = (c) => {
    const f = forms[c.id];
    const total = f.total.trim() ? leerImporte(f.total) : null;
    if (f.total.trim() && total === null) { setError(`Revisá el total de ${c.proveedor_nombre}`); return; }
    const plazo = f.plazo.trim() ? Number(f.plazo.trim()) : null;
    if (f.plazo.trim() && !(Number.isInteger(plazo) && plazo >= 0 && plazo <= 3650)) { setError(`El plazo de ${c.proveedor_nombre} va en días`); return; }
    hacer({ accion: "oc_cotizacion_guardar", id: c.id, total, plazo_dias: plazo, nota: f.nota.trim() || null }, `Cotización de ${c.proveedor_nombre} guardada.`);
  };

  const pdf = (prov) => {
    setError(null);
    try {
      imprimirOrdenCompra({ empresa, oc: ocVista, items, proveedor: prov, cotizacion: true });
    } catch (e) {
      setError(e.message);
    }
  };

  const cambiar = (id, campo, valor) => setForms((f) => ({ ...f, [id]: { ...f[id], [campo]: valor } }));
  const pedidos = new Set((cotizaciones || []).map((c) => c.proveedor_id));
  const masBarata = cotizacionMasBarata(cotizaciones);

  return (
    <div className="p-3 mb-3 rounded-[10px] border border-gypi-border bg-gypi-surface">
      <div className="text-[14px] font-bold mb-1">📨 Pedir cotización</div>
      <div className="text-[13px] text-gypi-dim mb-2">
        Agregá los proveedores a los que les vas a pedir precio y mandale a cada uno el pedido (sale sin precios).
        Cuando contesten, anotá el total y el plazo, y elegí con quién comprás.
      </div>
      {faltaMigracion ? (
        <div role="alert" className="text-[13px] text-gypi-red">{AVISO_MIGRACION_125}</div>
      ) : cotizaciones === null ? (
        <div className="text-[14px] text-gypi-dim" role="status">Cargando…</div>
      ) : (
        <>
          <div className="flex gap-2 mb-2">
            <select aria-label="Proveedor para pedir cotización" className="g-input flex-1 min-w-0" value={elegido} onChange={(e) => (e.target.value === OPCION_NUEVA ? setAlta(true) : setElegido(e.target.value))}>
              <option value="">Elegí proveedor…</option>
              {proveedores.filter((p) => !pedidos.has(p.id)).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              <option value={OPCION_NUEVA}>➕ Nuevo proveedor…</option>
            </select>
            <VentanaAltaPersona abierta={alta} onCerrar={() => setAlta(false)} rol="proveedor"
              onCreada={(p) => {
                setProveedores((x) => (x.some((q) => q.id === p.proveedor_id) ? x : [...x, { id: p.proveedor_id, nombre: p.nombre }]));
                setElegido(String(p.proveedor_id));
              }} />
            <button onClick={agregar} disabled={enviando} className="g-btn g-btn-secondary">Agregar</button>
          </div>
          {!cotizaciones.length ? (
            <div className="text-[13px] text-gypi-dim">Todavía no le pediste cotización a nadie.</div>
          ) : (
            <ul aria-label="Cotizaciones" className="list-none m-0 p-0 flex flex-col gap-2">
              {cotizaciones.map((c) => {
                const prov = proveedores.find((p) => p.id === c.proveedor_id) || { id: c.proveedor_id, nombre: c.proveedor_nombre };
                const texto = textoCotizacion({ empresa: nombreEmpresa, oc: ocVista, items, proveedor: prov });
                const wa = numeroWhatsapp(prov.whatsapp);
                const f = forms[c.id] || formCotizacion(c);
                return (
                  <li key={c.id} className={`p-2 rounded-[10px] border ${c.id === masBarata ? "border-gypi-amber" : "border-gypi-border"}`}>
                    <div className="text-[14px] font-semibold">
                      {c.proveedor_nombre}
                      {c.id === masBarata && <span className="font-normal"> · 💲 Más barato</span>}
                    </div>
                    <div className="text-[12px] text-gypi-dim mb-1">
                      Pedida el {fechaCorta(c.created_at)}{c.pedida_por_nombre ? ` por ${c.pedida_por_nombre}` : ""}
                      {c.total !== null && c.total !== undefined ? ` · ${importeTexto(c.total, oc.moneda)} sin IVA` : " · Sin respuesta"}
                      {c.plazo_dias !== null && c.plazo_dias !== undefined ? ` · ${c.plazo_dias} días` : ""}
                    </div>
                    <div className="flex gap-2 flex-wrap mb-2">
                      <button onClick={() => pdf(prov)} className="g-btn g-btn-secondary flex-1">📄 PDF</button>
                      <a href={wa ? `https://wa.me/${wa}?text=${encodeURIComponent(texto)}` : `https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noopener noreferrer"
                        aria-label={`WhatsApp a ${c.proveedor_nombre}`} className="g-btn g-btn-secondary flex-1 no-underline text-center">💬 WhatsApp</a>
                      {prov.email && (
                        <a href={`mailto:${prov.email}?subject=${encodeURIComponent(`Pedido de cotización N° ${oc.numero}${nombreEmpresa ? ` · ${nombreEmpresa}` : ""}`)}&body=${encodeURIComponent(texto)}`}
                          aria-label={`Email a ${c.proveedor_nombre}`} className="g-btn g-btn-secondary flex-1 no-underline text-center">✉️ Email</a>
                      )}
                    </div>
                    <div className="flex gap-2 mb-1">
                      <input aria-label={`Total sin IVA de ${c.proveedor_nombre}`} className="g-input flex-1 min-w-0" inputMode="decimal" placeholder="Total s/IVA"
                        value={f.total} onChange={(e) => cambiar(c.id, "total", e.target.value)} />
                      <input aria-label={`Plazo en días de ${c.proveedor_nombre}`} className="g-input w-[90px]" inputMode="numeric" placeholder="Días"
                        value={f.plazo} onChange={(e) => cambiar(c.id, "plazo", e.target.value)} />
                    </div>
                    <input aria-label={`Nota de ${c.proveedor_nombre}`} className="g-input w-full mb-2" maxLength={300} placeholder="Nota (ej: pago a 30 días, sin flete)"
                      value={f.nota} onChange={(e) => cambiar(c.id, "nota", e.target.value)} />
                    <div className="flex gap-2 flex-wrap">
                      <button onClick={() => guardar(c)} disabled={enviando} className="g-btn g-btn-secondary flex-1">Guardar respuesta</button>
                      <button onClick={() => hacer({ accion: "oc_adjudicar", id: c.id }, `La orden ahora es de ${c.proveedor_nombre}.`, { recargarOrden: true })} disabled={enviando}
                        className="g-btn g-btn-primary flex-1">✅ Elegir este proveedor</button>
                    </div>
                    <button onClick={() => hacer({ accion: "oc_cotizacion_quitar", id: c.id }, `${c.proveedor_nombre} quitado.`)} disabled={enviando} aria-label={`Quitar a ${c.proveedor_nombre}`}
                      className="min-h-[44px] w-full bg-transparent border-none text-[13px] font-semibold text-gypi-red cursor-pointer">Quitar</button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      {aviso && <div role="status" className="text-[13px] mt-2">✅ {aviso}</div>}
      {error && <div role="alert" className="text-[13px] text-gypi-red mt-2">{error}</div>}
    </div>
  );
}
