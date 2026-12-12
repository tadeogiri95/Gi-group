"use client";
// 🤝 Comercial → Clientes (N2, auditoría 12/12): la casa del cliente fuera de
// Finanzas. Cada cliente de la agenda con sus datos de contacto y sus
// presupuestos (cuántos, abiertos, aprobados y el último). Desde acá se ven
// sus presupuestos; el Dueño también abre su cuenta corriente.
// Usa lo mismo que el Presupuestero (/api/presupuestos), así que lo ve quien
// puede presupuestar: Dueño, Administración y el área Diseño.
import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { Spinner, Badge } from "./ui";
import { ESTADOS, pesos, fechaTexto } from "../lib/presupuestos";
import { resumirClientes, buscarClientes, detallePresupuestos } from "../lib/clientesComercial";

async function pedir(url) {
  const r = await apiFetch(url);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "No se pudo cargar");
  return d;
}

export default function ClientesComercial({ onVerPresupuestos = null, onCuentaCorriente = null }) {
  const [clientes, setClientes] = useState(null);
  const [presupuestos, setPresupuestos] = useState([]);
  const [error, setError] = useState(null);
  const [buscar, setBuscar] = useState("");

  useEffect(() => {
    let vivo = true;
    Promise.all([pedir("/api/presupuestos?clientes=1"), pedir("/api/presupuestos").catch(() => ({ presupuestos: [] }))])
      .then(([c, p]) => {
        if (!vivo) return;
        setClientes(c.clientes || []);
        setPresupuestos(p.presupuestos || []);
      })
      .catch((e) => vivo && setError(e.message));
    return () => { vivo = false; };
  }, []);

  const lista = useMemo(() => resumirClientes(clientes || [], presupuestos), [clientes, presupuestos]);
  const visibles = useMemo(() => buscarClientes(lista, buscar), [lista, buscar]);

  return (
    <div className="flex-1 overflow-y-auto px-[18px] pt-3 pb-28 text-gypi-text w-full max-w-[1200px] mx-auto">
      <p className="m-0 mb-3 text-[13px] text-gypi-dim">Los clientes de la agenda con sus datos y sus presupuestos. Un cliente nuevo se carga al hacerle un presupuesto.</p>
      {error && <div role="alert" className="p-3 mb-3 rounded-[10px] bg-gypi-red/10 text-gypi-red text-[14px]">{error}</div>}
      {clientes === null && !error && <div className="flex justify-center py-10"><Spinner /></div>}
      {lista.length > 0 && (
        <input className="g-input w-full md:max-w-[360px] mb-3" aria-label="Buscar cliente" placeholder="Buscar por nombre, CUIT, teléfono o mail" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
      )}
      {clientes !== null && lista.length === 0 && <p className="text-[14px] text-gypi-dim">Todavía no hay clientes. Se suman solos al hacer el primer presupuesto.</p>}
      <ul aria-label="Clientes" className="list-none p-0 m-0 grid gap-2 md:grid-cols-2">
        {visibles.map((c) => {
          const estado = c.ultimo ? (ESTADOS[c.ultimo.estado] || ESTADOS.borrador) : null;
          return (
            <li key={c.clave || c.nombre} className="rounded-[12px] border border-gypi-border bg-gypi-surface p-3 flex flex-col gap-1.5">
              <div className="flex items-start gap-2">
                <span className="flex-1 min-w-0 font-bold text-[15px] break-words">{c.nombre}</span>
                {c.totalAprobado > 0 && <span className="text-[13px] font-bold whitespace-nowrap" title="Suma de los presupuestos aprobados">{pesos(c.totalAprobado)}</span>}
              </div>
              {(c.cuit || c.telefono || c.email) && (
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-gypi-dim">
                  {c.cuit && <span>CUIT {c.cuit}</span>}
                  {c.telefono && <a className="text-gypi-text underline" href={`tel:${String(c.telefono).replace(/[^\d+]/g, "")}`}>📞 {c.telefono}</a>}
                  {c.email && <a className="text-gypi-text underline break-all" href={`mailto:${c.email}`}>✉️ {c.email}</a>}
                </div>
              )}
              <div className="text-[13px]">{detallePresupuestos(c)}</div>
              {c.ultimo && (
                <div className="flex flex-wrap items-center gap-2 text-[12px] text-gypi-dim">
                  <span>Último: {c.ultimo.codigo} · {fechaTexto(c.ultimo.fecha)}</span>
                  {estado && <Badge variant={estado.variante}>{estado.texto}</Badge>}
                </div>
              )}
              {(onVerPresupuestos && c.cantidad > 0) || (onCuentaCorriente && c.cliente_id) ? (
                <div className="flex flex-wrap gap-2 pt-1">
                  {onVerPresupuestos && c.cantidad > 0 && <button type="button" className="g-btn g-btn-secondary text-[13px]" onClick={() => onVerPresupuestos(c.nombre)}>🧮 Ver sus presupuestos</button>}
                  {onCuentaCorriente && c.cliente_id && <button type="button" className="g-btn g-btn-secondary text-[13px]" onClick={() => onCuentaCorriente(c)}>💰 Cuenta corriente</button>}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {lista.length > 0 && !visibles.length && <p className="text-[14px] text-gypi-dim">Ninguno coincide con «{buscar}».</p>}
    </div>
  );
}
