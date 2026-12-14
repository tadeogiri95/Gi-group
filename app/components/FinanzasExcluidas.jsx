'use client';
// app/components/FinanzasExcluidas.jsx — 14/12 (pedido de Tadeo): el cuadro
// "🚫 Excluir cuentas" del Estado de Resultados. Se tildan las cuentas (y
// renglones calculados) que no tienen que entrar; salen del estado y de todo
// lo que sale de él. Al sacar una cuenta se sacan solos los renglones del
// presupuesto de su línea (si no queda otra cuenta de esa línea); se pueden
// destildar a mano. Reglas en app/lib/finanzasExcluidas.js; se guarda en
// /api/finanzas/resultados (accion "config", excluidas).
import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { SECCIONES_NIIF } from "../lib/finanzasResultados";
import { alternarFila, clavePresupuesto, mismaLinea } from "../lib/finanzasExcluidas";
import { Modal } from "./ui";
import { useToast } from "./ui/Toast";

const miles = (n) => Math.round(Number(n) || 0).toLocaleString("es-AR");

/** datos = el estado que se ve (filas + excluidas); desde/hasta para leer el presupuesto. */
export default function ConfigExcluidas({ datos, onCerrar, onGuardado }) {
  const toast = useToast();
  const [lista, setLista] = useState(() => datos.config?.excluidas || []);
  const [buscar, setBuscar] = useState("");
  const [ppto, setPpto] = useState([]);
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const desde = datos.meses?.[0];
  const hasta = datos.meses?.[datos.meses.length - 1];

  useEffect(() => {
    if (!desde) return;
    let vivo = true;
    apiFetch(`/api/finanzas/presupuesto?desde=${desde}&hasta=${hasta}`)
      .then((r) => r.json().catch(() => ({})))
      .then((d) => { if (vivo) setPpto(d.renglones || []); })
      .catch(() => {});
    return () => { vivo = false; };
  }, [desde, hasta]);

  // Las filas reales: las que se ven (sumadas por clave) y las ya excluidas
  const filas = useMemo(() => {
    const m = new Map();
    for (const f of datos.filas || []) {
      if (f.tipo !== "linea" || !f.clave) continue;
      const nombre = f.division && f.nombre.endsWith(` · ${f.division}`) ? f.nombre.slice(0, -(f.division.length + 3)) : f.nombre;
      const x = m.get(f.clave) || { clave: f.clave, nombre, linea: f.linea, seccion: f.seccion, total: 0 };
      x.total += Number(f.total) || 0;
      m.set(f.clave, x);
    }
    for (const x of datos.excluidas || []) if (!m.has(x.clave)) m.set(x.clave, { ...x });
    return [...m.values()];
  }, [datos]);
  // Los renglones del presupuesto, uno por código y concepto, con el total del lapso
  const renglones = useMemo(() => {
    const m = new Map();
    for (const r of ppto) {
      const k = clavePresupuesto(r);
      const x = m.get(k) || { clave: k, codigo: r.codigo, concepto: String(r.concepto || "").trim() || r.codigo, total: 0 };
      x.total += Number(r.monto) || 0;
      m.set(k, x);
    }
    return [...m.values()].sort((a, b) => a.codigo.localeCompare(b.codigo) || a.concepto.localeCompare(b.concepto));
  }, [ppto]);

  // Cada renglón del presupuesto va en la sección de la primera cuenta de su línea
  const seccionPpto = new Map();
  for (const r of renglones) {
    const f = filas.find((x) => mismaLinea(r.codigo, x.linea));
    if (f) seccionPpto.set(r.clave, f.seccion);
  }
  const sueltos = renglones.filter((r) => !seccionPpto.has(r.clave));
  const fuera = new Set(lista);
  const q = buscar.trim().toLowerCase();
  const pasa = (t) => !q || String(t).toLowerCase().includes(q);
  const cantReal = filas.filter((f) => fuera.has(f.clave)).length;
  const cantPpto = renglones.filter((r) => fuera.has(r.clave)).length;

  async function guardar() {
    setGuardando(true);
    setError(null);
    try {
      const res = await apiFetch("/api/finanzas/resultados", { method: "POST", body: JSON.stringify({ accion: "config", excluidas: lista }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudo guardar");
      toast.success("Guardado");
      onGuardado();
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }

  const alternarPpto = (k) => setLista((l) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k].sort()));

  return (
    <Modal open onClose={onCerrar} title="Excluir cuentas del Estado de Resultados" maxWidth={640}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0 text-[13px] text-gypi-dim">
          Tildá lo que <b>no</b> tiene que entrar. Sale del Estado de Resultados y de todo lo que se arma con él: Real vs Presupuesto, Equilibrio y márgenes, el simulador, el PDF y el Excel. Al sacar una cuenta, también sale el renglón del presupuesto de su misma línea si no queda otra cuenta de esa línea; lo podés volver a tildar a mano. Vale para todos los meses.
        </p>
        <input className="g-input" aria-label="Buscar cuenta" placeholder="Buscar cuenta o renglón…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        <p className="m-0 text-[13px] font-semibold">{cantReal} {cantReal === 1 ? "cuenta excluida" : "cuentas excluidas"} · {cantPpto} {cantPpto === 1 ? "renglón" : "renglones"} del presupuesto</p>
        <div className="max-h-[50vh] overflow-y-auto flex flex-col gap-3 pr-1">
          {SECCIONES_NIIF.map((sec) => {
            const deSec = filas.filter((f) => f.seccion === sec.id && pasa(f.nombre)).sort((a, b) => a.nombre.localeCompare(b.nombre));
            const pptoSec = renglones.filter((r) => seccionPpto.get(r.clave) === sec.id);
            const pptoVer = pptoSec.filter((r) => pasa(r.concepto) || pasa(r.codigo));
            if (!deSec.length && !pptoVer.length) return null;
            return (
              <section key={sec.id} aria-label={sec.nombre} className="flex flex-col gap-1">
                <h3 className="m-0 text-[13px] font-bold">{sec.nombre}</h3>
                {deSec.map((f) => (
                  <label key={f.clave} className="flex items-center gap-2 text-[13px]">
                    <input type="checkbox" checked={fuera.has(f.clave)} onChange={() => setLista((l) => alternarFila(l, f.clave, filas, ppto))} aria-label={`Excluir ${f.nombre}`} />
                    <span className={`flex-1 ${fuera.has(f.clave) ? "line-through text-gypi-dim" : ""}`}>{f.nombre}{f.clave.startsWith("c:") && <span className="ml-1 text-[12px] text-gypi-dim">{f.clave.slice(2)}</span>}</span>
                    <span className="font-mono text-[12px] text-gypi-dim">{miles(f.total)}</span>
                  </label>
                ))}
                {pptoVer.length > 0 && <span className="mt-1 text-[12px] font-semibold text-gypi-dim">Presupuesto</span>}
                {pptoVer.map((r) => (
                  <label key={r.clave} className="flex items-center gap-2 text-[13px] pl-3">
                    <input type="checkbox" checked={fuera.has(r.clave)} onChange={() => alternarPpto(r.clave)} aria-label={`Excluir del presupuesto ${r.concepto}`} />
                    <span className={`flex-1 ${fuera.has(r.clave) ? "line-through text-gypi-dim" : ""}`}>{r.concepto}<span className="ml-1 text-[12px] text-gypi-dim">{r.codigo}</span></span>
                    <span className="font-mono text-[12px] text-gypi-dim">{miles(r.total)}</span>
                  </label>
                ))}
              </section>
            );
          })}
          {sueltos.length > 0 && (
            <section aria-label="Presupuesto sin cuenta a la vista" className="flex flex-col gap-1">
              <h3 className="m-0 text-[13px] font-bold">Presupuesto sin cuenta a la vista</h3>
              {sueltos.filter((r) => pasa(r.concepto) || pasa(r.codigo)).map((r) => (
                <label key={r.clave} className="flex items-center gap-2 text-[13px] pl-3">
                  <input type="checkbox" checked={fuera.has(r.clave)} onChange={() => alternarPpto(r.clave)} aria-label={`Excluir del presupuesto ${r.concepto}`} />
                  <span className={`flex-1 ${fuera.has(r.clave) ? "line-through text-gypi-dim" : ""}`}>{r.concepto}<span className="ml-1 text-[12px] text-gypi-dim">{r.codigo}</span></span>
                  <span className="font-mono text-[12px] text-gypi-dim">{miles(r.total)}</span>
                </label>
              ))}
            </section>
          )}
        </div>
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {lista.length > 0 && <button type="button" className="g-btn g-btn-secondary" disabled={guardando} onClick={() => setLista([])}>Incluir todo</button>}
          <button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={guardando} onClick={guardar}>{guardando ? "Guardando…" : "Guardar"}</button>
        </div>
      </div>
    </Modal>
  );
}
