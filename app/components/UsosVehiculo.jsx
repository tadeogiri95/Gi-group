'use client';
// app/components/UsosVehiculo.jsx — Reparto del día, parte 2 (pedido de
// Tadeo, 27/12): en la ficha del vehículo, quién lo usó cada día según el
// reparto de la reunión de Buenos Días (quién manejaba, quiénes iban y a qué
// obra). Sirve ante una multa, un golpe o para saber dónde anduvo.
import { useEffect, useMemo, useState } from "react";
import { sb, sbGetAll } from "../lib/supabase";
import { hoyArg } from "../lib/dates";
import { usosDelVehiculo } from "../lib/repartoDia";

const DIAS = 90;
const VISIBLES = 8;
const fechaCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : "");
const lista = (l) => l.map((v) => `"${encodeURIComponent(String(v).replace(/"/g, ""))}"`).join(",");

export default function UsosVehiculo({ vehiculoId, empleados = [] }) {
  const [filas, setFilas] = useState(null);
  const [proyectos, setProyectos] = useState([]);
  const [todos, setTodos] = useState(false);

  useEffect(() => {
    if (vehiculoId == null) return undefined;
    let vivo = true;
    const d = new Date(`${hoyArg()}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - DIAS);
    sbGetAll(`reparto_cuadrillas?vehiculo_id=eq.${vehiculoId}&fecha=gte.${d.toISOString().slice(0, 10)}&select=fecha,vehiculo_id,chofer_id,personas,ots&order=fecha.desc`, { maxFilas: 500 })
      .then(async ({ data }) => {
        if (!vivo) return;
        setFilas(data || []);
        const ots = [...new Set((data || []).flatMap((c) => c.ots || []))].slice(0, 300);
        if (ots.length) {
          const p = await sb.get(`proyectos?ot=in.(${lista(ots)})&select=ot,cliente,obra`).catch(() => []);
          if (vivo) setProyectos(p || []);
        }
      })
      .catch(() => { if (vivo) setFilas([]); }); // sin la migración 263: no aparece
    return () => { vivo = false; };
  }, [vehiculoId]);

  const usos = useMemo(() => usosDelVehiculo(filas || [], vehiculoId, {
    gente: new Map((empleados || []).map((e) => [e.id, e])),
    proyectos: new Map(proyectos.map((p) => [String(p.ot), p])),
  }), [filas, vehiculoId, empleados, proyectos]);

  if (!usos.length) return null;
  const visibles = todos ? usos : usos.slice(0, VISIBLES);
  return (
    <section aria-label="Quién lo usó" className="mb-3">
      <div className="text-[13px] font-bold uppercase tracking-wide text-gypi-dim mb-1.5">Quién lo usó (reparto del día)</div>
      <ul className="list-none m-0 p-0 flex flex-col gap-1">
        {visibles.map((u) => (
          <li key={u.fecha} className="text-[14px]">
            <b>{fechaCorta(u.fecha)}</b> · {u.maneja ? `manejó ${u.maneja}` : "sin chofer anotado"}
            {u.personas.length > 0 && <span className="text-gypi-dim"> · iban {u.personas.join(", ")}</span>}
            {u.obras.length > 0 && <span className="text-gypi-dim"> · {u.obras.join(", ")}</span>}
          </li>
        ))}
      </ul>
      {usos.length > VISIBLES && (
        <button type="button" className="g-btn g-btn-secondary mt-1.5" onClick={() => setTodos(!todos)}>
          {todos ? "Ver menos" : `Ver los ${usos.length} días`}
        </button>
      )}
    </section>
  );
}
