'use client';
// app/components/ElegirParada.jsx — Buscador para sumar una parada a un viaje
// (Logística): lugares de la libreta y obras de las OT abiertas. Lo usan la
// oficina al armar un viaje y el chofer al cargar el suyo (03/12).
import { useState } from "react";
import { textoUbicacion, tipoLugar } from "../lib/logistica";

/** Buscador para sumar una parada: obras de las OT abiertas y lugares de la libreta. */
export default function ElegirParada({ obras, lugares, yaElegidas, onElegir, onCerrar }) {
  const [texto, setTexto] = useState("");
  const t = texto.trim().toLowerCase();
  const coincide = (...xs) => !t || xs.some((x) => String(x ?? "").toLowerCase().includes(t));
  const obrasF = obras.filter((o) => coincide(o.nombre, o.cliente, o.direccion, ...o.ots)).slice(0, 30);
  const lugaresF = lugares.filter((l) => l.activo && coincide(l.nombre, l.direccion, tipoLugar(l.tipo).label)).slice(0, 30);
  const fila = "w-full flex items-center gap-2.5 p-2.5 min-h-[44px] rounded-[10px] border border-gypi-border bg-gypi-bg text-left cursor-pointer font-body text-gypi-text";
  return (
    <div className="p-3 mb-2 rounded-[10px] border border-gypi-border bg-gypi-surface">
      <div className="flex gap-2 mb-2">
        <input aria-label="Buscar parada" autoFocus className="g-input flex-1 min-w-0" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar obra, cliente, OT o lugar" />
        <button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>Cerrar</button>
      </div>
      {lugaresF.length > 0 && <div className="text-[12px] font-bold uppercase tracking-wide text-gypi-dim mb-1">Lugares</div>}
      <ul aria-label="Lugares para agregar" className="list-none m-0 p-0 flex flex-col gap-1 mb-2">
        {lugaresF.map((l) => (
          <li key={`l${l.id}`}>
            <button type="button" className={fila} onClick={() => onElegir({ lugar_id: l.id, ot_ids: [], nombre: l.nombre, cliente: null, direccion: l.direccion, lat: l.lat, lng: l.lng, ots: [] })}>
              <span aria-hidden="true">{tipoLugar(l.tipo).emoji}</span>
              <span className="flex-1 min-w-0">
                <span className="block text-[14px] font-semibold truncate">{l.nombre}{yaElegidas.has(`l${l.id}`) ? " (ya está)" : ""}</span>
                <span className="block text-[12px] text-gypi-dim truncate">{textoUbicacion(l)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {obrasF.length > 0 && <div className="text-[12px] font-bold uppercase tracking-wide text-gypi-dim mb-1">Obras de las OT</div>}
      <ul aria-label="Obras para agregar" className="list-none m-0 p-0 flex flex-col gap-1">
        {obrasF.map((o) => (
          <li key={o.clave}>
            <button type="button" className={fila} onClick={() => onElegir({ lugar_id: null, ot_ids: o.ids, nombre: o.nombre, cliente: o.cliente || null, direccion: o.direccion, lat: o.lat, lng: o.lng, ots: o.ots })}>
              <span aria-hidden="true">🏗️</span>
              <span className="flex-1 min-w-0">
                <span className="block text-[14px] font-semibold truncate">{o.nombre}{yaElegidas.has(o.clave) ? " (ya está)" : ""}</span>
                <span className="block text-[12px] text-gypi-dim truncate">{[`OT ${o.ots.join(", ")}`, textoUbicacion(o)].join(" · ")}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {!lugaresF.length && !obrasF.length && <div className="text-[14px] text-gypi-dim">No encontré nada con ese nombre. Los lugares fijos se cargan en Lugares y obras.</div>}
    </div>
  );
}
