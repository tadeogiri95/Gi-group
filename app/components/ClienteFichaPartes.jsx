'use client';
// app/components/ClienteFichaPartes.jsx — Lo que comparte la ficha única del
// cliente (N13, auditoría 25/12): los datos de contacto, sus OT y sus
// presupuestos. Las usan ClienteFicha.jsx (quien no ve la plata) y la ficha
// de Cuentas corrientes (FinanzasClientes.jsx). Datos de /api/clientes/ficha.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { ESTADOS, fechaTexto, pesos } from "../lib/presupuestos";
import { textoOts } from "../lib/clienteFicha";
import { Badge } from "./ui";

/** { datos, error, recargar } de un cliente; datos es null hasta que llegan. */
export function useDatosCliente(clienteId) {
  const [estado, setEstado] = useState({ datos: null, error: null });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!clienteId) return undefined;
    let vivo = true;
    (async () => {
      try {
        const res = await apiFetch(`/api/clientes/ficha?id=${clienteId}`);
        const d = await res.json().catch(() => ({}));
        if (!res.ok || !d.cliente) throw new Error(d.error || "No se pudo leer la ficha del cliente");
        if (vivo) setEstado({ datos: d, error: null });
      } catch (e) {
        if (vivo) setEstado({ datos: null, error: e.message });
      }
    })();
    return () => { vivo = false; };
  }, [clienteId, version]);
  const recargar = useCallback(() => setVersion((v) => v + 1), []);
  return { ...estado, recargar };
}

/** CUIT, teléfono, mail, dirección y contacto, listos para tocar. */
export function ContactoCliente({ cliente }) {
  const { cuit, telefono, email, direccion, contacto, notas } = cliente || {};
  if (!cuit && !telefono && !email && !direccion && !contacto && !notas) {
    return <p className="m-0 text-[13px] text-gypi-dim">Sin teléfono, mail ni CUIT cargados.</p>;
  }
  return (
    <div role="group" aria-label="Datos de contacto" className="flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-gypi-dim">
      {cuit && <span>CUIT {cuit}</span>}
      {telefono && <a className="text-gypi-text underline" href={`tel:${String(telefono).replace(/[^\d+]/g, "")}`}>📞 {telefono}</a>}
      {email && <a className="text-gypi-text underline break-all" href={`mailto:${email}`}>✉️ {email}</a>}
      {direccion && <span>📍 {direccion}</span>}
      {contacto && <span>👤 {contacto}</span>}
      {notas && <span className="w-full">📝 {notas}</span>}
    </div>
  );
}

/** Sus OT, sin precios: primero las que están en curso. */
export function OtsCliente({ ots = [] }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="m-0 text-[13px] text-gypi-dim">{textoOts(ots)}</p>
      {ots.length > 0 && (
        <ul aria-label="OT del cliente" className="list-none p-0 m-0 flex flex-col">
          {ots.map((o) => (
            <li key={o.id} className="flex items-center gap-2 py-2 border-t border-gypi-border text-[14px]">
              <span className="flex-1 min-w-0 break-words"><b>OT {o.ot}</b>{o.detalle ? ` · ${o.detalle}` : ""}{o.fecha && <span className="block text-[12px] text-gypi-dim">Para el {fechaTexto(o.fecha)}</span>}</span>
              <Badge variant={o.terminada ? "success" : "info"}>{o.terminada ? "Terminada" : "En curso"}</Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Sus presupuestos, con un toque para abrirlos en el Presupuestero (si se puede). */
export function PresupuestosCliente({ presupuestos = [], onVer = null }) {
  if (!presupuestos.length) return <p className="m-0 text-[13px] text-gypi-dim">Todavía no tiene presupuestos.</p>;
  return (
    <div className="flex flex-col gap-2">
      <ul aria-label="Presupuestos del cliente" className="list-none p-0 m-0 flex flex-col">
        {presupuestos.map((p) => {
          const estado = ESTADOS[p.estado] || ESTADOS.borrador;
          return (
            <li key={p.id} className="flex flex-wrap items-center gap-2 py-2 border-t border-gypi-border text-[14px]">
              <span className="flex-1 min-w-[140px]"><b>{p.codigo}</b> <span className="text-gypi-dim">{fechaTexto(p.fecha)}</span></span>
              <span className="font-mono">{pesos(p.total)}</span>
              <Badge variant={estado.variante}>{estado.texto}</Badge>
            </li>
          );
        })}
      </ul>
      {onVer && <button type="button" className="g-btn g-btn-secondary self-start" onClick={onVer}>🧮 Abrir en Presupuestos</button>}
    </div>
  );
}
