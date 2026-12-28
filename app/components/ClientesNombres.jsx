'use client';
// app/components/ClientesNombres.jsx — Finanzas → Clientes → "🔎 ¿Quién es
// este nombre?" (27/12, cambio 7 del plan de integración; reglas en
// app/lib/clientesNombres.js). Sin migración.
//
// Nombres que Gypi no junta solo: una sigla ("CEVT"), un nombre cortado o con
// una palabra de menos, el mismo CUIT. Cada uno con la propuesta de quién es:
//   - un nombre escrito suelto → "Es X": queda como otro nombre (alias) de X
//     y su saldo pasa a la cuenta de X;
//   - dos clientes de la lista → "Unir": queda el de nombre más completo (o
//     el otro, con "Que quede…"), con todas sus operaciones.
// "No son el mismo" no se vuelve a preguntar.
// 28/12 (cambio 8, app/lib/clientesCuit.js): arriba, los clientes sin CUIT
// cuyo CUIT aparece en las facturas del S.O.S o en el texto del banco de sus
// cobros → "✓ Guardar CUIT".
import { useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { plata } from "../lib/finanzasOperaciones";
import { POR_QUE, elQueQueda, nombresParaRevisar } from "../lib/clientesNombres";
import { conGuiones, cuitsParaCompletar } from "../lib/clientesCuit";
import { useToast } from "./ui/Toast";

async function postClientes(body) {
  const res = await apiFetch("/api/finanzas/clientes", { method: "POST", body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || "No se pudo guardar");
  return d;
}

/** @param {{ datos: object, saldos: object[], onCambio: Function }} props */
export default function ClientesNombres({ datos, saldos, onCambio }) {
  const toast = useToast();
  const [abierta, setAbierta] = useState(false);
  const [haciendo, setHaciendo] = useState(null);
  const [error, setError] = useState(null);
  const items = useMemo(() => [
    ...cuitsParaCompletar({ clientes: datos.clientes || [], operaciones: datos.operaciones || [], facturas: datos.cuits_facturas || [], noEs: datos.no_es || [] }),
    ...nombresParaRevisar({ saldos, clientes: datos.clientes || [], noEs: datos.no_es || [] }),
  ], [saldos, datos.clientes, datos.operaciones, datos.cuits_facturas, datos.no_es]);
  if (!items.length) return null;

  async function hacer(clave, body, ok) {
    setHaciendo(clave);
    setError(null);
    try {
      await postClientes(body);
      toast.success(ok);
      onCambio();
    } catch (e) {
      setError(e.message);
    }
    setHaciendo(null);
  }
  const esDe = (it, c) => hacer(it.clave, {
    accion: "editar", id: c.id,
    cliente: { nombre: c.nombre, cuit: c.cuit || "", telefono: c.telefono || "", email: c.email || "", notas: c.notas || "", alias: [...(c.alias || []), it.nombre] },
  }, `Listo: "${it.nombre}" es ${c.nombre}`);
  const unir = (it, queda, otro) => hacer(it.clave, { accion: "unir", a: queda.id, b: otro.id }, `Listo: ${otro.nombre} quedó unido a ${queda.nombre}`);
  const guardarCuit = (it) => {
    const c = it.cliente;
    return hacer(it.clave, {
      accion: "editar", id: c.id,
      cliente: { nombre: c.nombre, cuit: conGuiones(it.cuit), telefono: c.telefono || "", email: c.email || "", notas: c.notas || "", alias: c.alias || [] },
    }, `Listo: CUIT de ${c.nombre} guardado`);
  };
  const cuitNoEs = (it) => hacer(it.clave, { accion: "no_es", a: `c${it.cliente.id}`, b: `e${it.cuit}` }, "Listo: no se vuelve a preguntar");
  const noEs = (it, c) => hacer(it.clave, { accion: "no_es", a: it.clave, b: `c${c.id}` }, "Listo: no se vuelve a preguntar");

  return (
    <section className="mb-3 p-3 rounded-lg border border-gypi-amber bg-gypi-surface" data-testid="clientes-nombres">
      <button type="button" className="w-full flex items-center gap-2 text-left text-[14px] font-semibold text-gypi-text bg-transparent border-0 p-0 min-h-[44px] cursor-pointer" aria-expanded={abierta} onClick={() => setAbierta((x) => !x)}>
        <span className="flex-1">🔎 ¿Quién es este nombre? ({items.length})</span>
        <span aria-hidden="true">{abierta ? "▲" : "▼"}</span>
      </button>
      {!abierta && <p className="m-0 text-[13px] text-gypi-dim">Nombres que parecen el mismo cliente escrito distinto (una sigla, un nombre cortado, el mismo CUIT) y CUIT que faltan cargar. Juntalos y su cuenta corriente queda en un solo lugar.</p>}
      {abierta && (
        <ul className="list-none m-0 mt-2 p-0 flex flex-col gap-2" aria-label="Nombres para revisar">
          {items.map((it) => (it.tipo === "cuit" ? (
            <li key={it.clave} className="flex flex-col gap-1 p-2 rounded-lg border border-gypi-border text-[13px]">
              <span className="flex flex-wrap items-baseline gap-2">
                <b className="flex-1 min-w-0">{it.nombre}</b>
                <span className="text-gypi-dim">no tiene CUIT cargado</span>
              </span>
              <span className="flex flex-wrap items-center gap-2 pl-2">
                <span className="flex-1 min-w-[180px]">¿Su CUIT es <b className="font-mono">{conGuiones(it.cuit)}</b>? <span className="text-gypi-dim">({[it.facturas && `${it.facturas} factura${it.facturas === 1 ? "" : "s"} del S.O.S`, it.banco && `${it.banco} cobro${it.banco === 1 ? "" : "s"} del banco`].filter(Boolean).join(" y ")})</span></span>
                <button type="button" className="g-btn g-btn-secondary min-h-[44px]" disabled={haciendo === it.clave} onClick={() => cuitNoEs(it)}>No es</button>
                <button type="button" className="g-btn g-btn-primary min-h-[44px]" disabled={haciendo === it.clave} aria-label={`Guardar CUIT de ${it.nombre}`} onClick={() => guardarCuit(it)}>✓ Guardar CUIT</button>
              </span>
            </li>
          ) : (
            <li key={it.clave} className="flex flex-col gap-1 p-2 rounded-lg border border-gypi-border text-[13px]">
              <span className="flex flex-wrap items-baseline gap-2">
                <b className="flex-1 min-w-0">{it.nombre}</b>
                <span className="text-gypi-dim">{it.tipo === "suelto" ? "nombre escrito, no está en la lista" : "cliente de la lista"}</span>
                {Math.abs(it.saldo) >= 0.01 && <span className="font-mono">{plata(it.saldo, "ARS")}</span>}
              </span>
              {it.candidatos.map(({ cliente: c, por }) => {
                const queda = it.tipo === "repetido" ? elQueQueda(it.a, c) : c;
                const otro = it.tipo === "repetido" ? (queda.id === c.id ? it.a : c) : null;
                return (
                  <span key={c.id} className="flex flex-wrap items-center gap-2 pl-2">
                    <span className="flex-1 min-w-[180px]">¿Es <b>{c.nombre}</b>? <span className="text-gypi-dim">({POR_QUE[por]})</span></span>
                    <button type="button" className="g-btn g-btn-secondary min-h-[44px]" disabled={haciendo === it.clave} onClick={() => noEs(it, c)}>No es</button>
                    {it.tipo === "repetido" && (
                      <button type="button" className="g-btn g-btn-secondary min-h-[44px]" disabled={haciendo === it.clave} onClick={() => unir(it, otro, queda)}>Que quede {otro.nombre}</button>
                    )}
                    <button type="button" className="g-btn g-btn-primary min-h-[44px]" disabled={haciendo === it.clave}
                      aria-label={it.tipo === "suelto" ? `${it.nombre} es ${c.nombre}` : `Unir ${it.nombre} y ${c.nombre}`}
                      onClick={() => (it.tipo === "suelto" ? esDe(it, c) : unir(it, queda, otro))}>
                      {it.tipo === "suelto" ? "✓ Sí, es este" : `✓ Unir (queda ${queda.nombre})`}
                    </button>
                  </span>
                );
              })}
            </li>
          )))}
        </ul>
      )}
      {error && <p role="alert" className="m-0 mt-1 text-[13px] text-gypi-red">⚠ {error}</p>}
    </section>
  );
}
