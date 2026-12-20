'use client';
// app/components/MatrizPolivalencia.jsx — 🧩 Matriz de polivalencia en
// Gestión de personal (sugerencia H4 del manual de gerencia, 20/12). Reglas
// en app/lib/polivalencia.js. Plegada: se abre cuando se quiere mirar.
import { useState } from "react";
import { matrizPolivalencia, puestosEnRiesgo } from "../lib/polivalencia";

const MARCA = { 1: "1°", 2: "2°", 3: "3°" };
const COLOR = { 1: "bg-gypi-green/15 text-gypi-green", 2: "bg-gypi-cyan/15 text-gypi-cyan", 3: "bg-gypi-amber/15 text-gypi-amber-ink" };

export default function MatrizPolivalencia({ empleados = [], puestos = [] }) {
  // Plegada de verdad: el detalle se dibuja recién al abrirla (así los nombres
  // no aparecen repetidos en la pantalla mientras está cerrada).
  const [abierta, setAbierta] = useState(false);
  const m = matrizPolivalencia(empleados, puestos);
  if (!m.filas.length) return null;
  const riesgo = puestosEnRiesgo(m);
  return (
    <details className="g-card mb-4" aria-label="Matriz de polivalencia" open={abierta}>
      <summary onClick={(e) => { e.preventDefault(); setAbierta((a) => !a); }} className="cursor-pointer min-h-[44px] flex items-center gap-2 text-[15px] font-bold flex-wrap">
        🧩 Matriz de polivalencia
        {riesgo.length > 0 && <span className="text-[12px] font-semibold text-gypi-red">{riesgo.length === 1 ? "1 puesto depende" : `${riesgo.length} puestos dependen`} de una persona o menos</span>}
        {m.sinPuesto.length > 0 && <span className="text-[12px] font-semibold text-gypi-amber-ink">{m.sinPuesto.length} sin puesto</span>}
      </summary>
      {abierta && (<>
      <p className="text-[12px] text-gypi-dim m-0 mb-2">
        Quién sabe hacer cada puesto: 1° es su puesto, 2° y 3° adonde pasa si en el suyo sobra gente. Se cargan en la ficha de cada operario (✏ Editar).
      </p>
      {riesgo.length > 0 && (
        <div role="alert" className="text-[13px] mb-2 p-2 rounded-lg bg-gypi-red/10 text-gypi-red">
          ⚠ {riesgo.map((c) => `${c.nombre} (${c.riesgo === "nadie" ? "nadie" : "1 persona"})`).join(" · ")}: capacitá a alguien más como 2° o 3° puesto.
        </div>
      )}
      {m.sinPuesto.length > 0 && (
        <div className="text-[13px] mb-2 p-2 rounded-lg bg-gypi-amber/10 text-gypi-amber-ink">
          Sin puesto cargado (la planificación los cuenta en Armado): {m.sinPuesto.map((s) => s.nombre).join(", ")}.
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[12px]">
          <thead>
            <tr className="text-left text-gypi-dim">
              <th scope="col" className="p-1.5 font-semibold sticky left-0 bg-gypi-surface">Operario</th>
              {m.columnas.map((c) => <th key={c.id} scope="col" className="p-1.5 font-semibold text-center whitespace-nowrap">{c.nombre}{c.fuera ? " *" : ""}</th>)}
            </tr>
          </thead>
          <tbody>
            {m.filas.map((f) => (
              <tr key={f.id} className="border-t border-gypi-border">
                <th scope="row" className="p-1.5 text-left font-normal whitespace-nowrap sticky left-0 bg-gypi-surface">{f.nombre}</th>
                {m.columnas.map((c) => {
                  const n = f.niveles[c.id];
                  return <td key={c.id} className="p-1 text-center">{n ? <span className={`inline-block min-w-[30px] rounded-md px-1.5 py-0.5 font-bold ${COLOR[n]}`}>{MARCA[n]}</span> : <span className="text-gypi-mute">·</span>}</td>;
                })}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-gypi-border font-semibold">
              <th scope="row" className="p-1.5 text-left sticky left-0 bg-gypi-surface">Personas que lo hacen</th>
              {m.columnas.map((c) => <td key={c.id} className={`p-1.5 text-center ${c.riesgo && !c.fuera ? "text-gypi-red" : ""}`}>{c.personas}</td>)}
            </tr>
          </tfoot>
        </table>
      </div>
      {m.columnas.some((c) => c.fuera) && <p className="text-[12px] text-gypi-dim m-0 mt-1">* Etapa que no se planifica.</p>}
      {m.otraLinea > 0 && <p className="text-[12px] text-gypi-dim m-0 mt-1">{m.otraLinea === 1 ? "1 operario es" : `${m.otraLinea} operarios son`} de otra línea y no aparece{m.otraLinea === 1 ? "" : "n"}.</p>}
      </>)}
    </details>
  );
}
