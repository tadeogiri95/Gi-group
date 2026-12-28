'use client';
// app/components/InicioFinanzas.jsx — 💰 Finanzas en el Inicio de gerencia
// (28/12, cambio 10 del plan de integración). Solo el Dueño con Finanzas.
// Lee lo mismo que Finanzas → Inicio (/api/finanzas/inicio): la plata en
// cajas y bancos y lo que entró y salió en el mes. El pedido es compartido
// con "Para decidir hoy" (una sola lectura).
import { useEffect, useState } from "react";
import { plata } from "../lib/finanzasOperaciones";

/** @param {{ pedido: Promise<object|null>|null, goto?: Function }} props */
export default function InicioFinanzas({ pedido, goto }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    if (!pedido) return undefined;
    let vivo = true;
    pedido.then((j) => { if (vivo) setD(j?.saldo ? j : null); }).catch(() => {});
    return () => { vivo = false; };
  }, [pedido]);
  if (!pedido || !d) return null;
  const dif = (d.mes?.entro || 0) - (d.mes?.salio || 0);
  const tiles = [
    { id: "caja", texto: "En cajas y bancos", valor: plata(d.saldo.ARS), extra: Math.abs(d.saldo.USD || 0) >= 0.01 ? plata(d.saldo.USD, "USD") : null, rojo: d.saldo.ARS < 0, ir: "finanzas:fin-tesoreria" },
    { id: "entro", texto: "Entró este mes", valor: plata(d.mes?.entro || 0), ir: "finanzas:fin-flujo" },
    { id: "salio", texto: "Salió este mes", valor: plata(d.mes?.salio || 0), ir: "finanzas:fin-flujo" },
    { id: "dif", texto: "Diferencia del mes", valor: plata(dif), rojo: dif < 0, ir: "finanzas:fin-flujo" },
  ];
  return (
    <section aria-label="Finanzas" className="card-hover g-card mb-4">
      <h3 className="m-0 mb-2.5 font-heading text-[15px] font-bold text-gypi-text">💰 Finanzas · hoy</h3>
      <ul className="m-0 p-0 list-none grid grid-cols-2 sm:grid-cols-4 gap-2">
        {tiles.map((t) => (
          <li key={t.id}>
            <button type="button" onClick={() => goto?.(t.ir)} className="w-full h-full flex flex-col gap-0.5 px-3 py-2.5 rounded-xl border border-gypi-border bg-gypi-surface text-left cursor-pointer">
              <span className="text-[12px] font-bold text-gypi-dim leading-tight">{t.texto}</span>
              <span className={`mt-1 font-mono text-[18px] font-extrabold leading-tight tabular-nums ${t.rojo ? "text-gypi-red" : "text-gypi-text"}`}>{t.valor}</span>
              {t.extra && <span className="font-mono text-[13px] font-semibold text-gypi-text">{t.extra}</span>}
            </button>
          </li>
        ))}
      </ul>
      <p className="m-0 mt-2 text-[12px] text-gypi-dim">Sin plazos fijos ni FCI, y sin los pases entre cajas propias. Tocá un número para ver el detalle.</p>
    </section>
  );
}
