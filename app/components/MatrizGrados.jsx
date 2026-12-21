'use client';
// app/components/MatrizGrados.jsx — 🧩 Matriz de polivalencia con grados de
// 0 a 3 (parte 3 de puestos de trabajo, 21/12; migración 251;
// /api/polivalencia; reglas en app/lib/polivalencia.js). Por área: filas =
// personas, columnas = puestos. Tocar una celda sube el grado (0 → 1 → 2 →
// 3 → 0) y lo guarda con quién y cuándo. Abajo, cuántas personas con grado 2
// o más tiene cada puesto contra su meta.
import { useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { GRADOS, META_POR_DEFECTO, areasDeMatriz, matrizGrados, puestosBajoMeta, semillaGrados, siguienteGrado } from "../lib/polivalencia";
import { Button, Chip } from "./ui";
import { useToast } from "./ui/Toast";

const COLOR = { 0: "text-gypi-mute", 1: "bg-gypi-amber/15 text-gypi-amber-ink", 2: "bg-gypi-cyan/15 text-gypi-cyan", 3: "bg-gypi-green/15 text-gypi-green" };
const fecha = (ts) => (ts ? String(ts).slice(0, 10).split("-").reverse().join("/") : "");

async function postGrados(body) {
  const res = await apiFetch("/api/polivalencia", { method: "POST", body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || d.error) throw new Error(d.error || "No se pudo guardar");
  return d;
}

export default function MatrizGrados({ empleados = [], catalogo, filas = [], onFilas, procesos = [], puestosPlanta = [], onMeta }) {
  const toast = useToast();
  const [abierta, setAbierta] = useState(false);
  const areas = useMemo(() => areasDeMatriz(catalogo), [catalogo]);
  const [areaId, setAreaId] = useState(() => (areas.find((a) => /producci/i.test(a?.nombre || "")) || areas[0])?.id ?? null);
  const [guardando, setGuardando] = useState(null);
  const m = useMemo(() => matrizGrados({ empleados, catalogo, filas, areaId }), [empleados, catalogo, filas, areaId]);
  const semilla = useMemo(() => (filas.length ? [] : semillaGrados(empleados, catalogo, filas, { procesos, puestosPlanta })), [empleados, catalogo, filas, procesos, puestosPlanta]);
  if (!areas.length) return null;
  const bajoMeta = puestosBajoMeta(m);

  const aplicar = (nuevas) => {
    const clave = (f) => `${f.empleado_id}|${f.puesto_id}`;
    const cambio = new Map(nuevas.map((f) => [clave(f), f]));
    onFilas([...filas.filter((f) => !cambio.has(clave(f))), ...nuevas.filter((f) => f.grado > 0)]);
  };
  const tocar = async (persona, puesto) => {
    const grado = siguienteGrado(persona.celdas[puesto.id].grado);
    setGuardando(`${persona.id}|${puesto.id}`);
    try { aplicar((await postGrados({ filas: [{ empleado_id: persona.id, puesto_id: puesto.id, grado }] })).filas); } catch (e) { toast.error(e.message); }
    setGuardando(null);
  };
  const empezar = async () => {
    setGuardando("semilla");
    try {
      const d = await postGrados({ filas: semilla });
      aplicar(d.filas);
      toast.success(`${d.guardadas} grados cargados con lo que ya estaba`);
    } catch (e) { toast.error(e.message); }
    setGuardando(null);
  };
  const cambiarMeta = async (puesto, valor) => {
    const meta = valor === "" ? null : Number(valor);
    if (meta === (puesto.meta_cargada ? puesto.meta : null)) return;
    try {
      const d = await postGrados({ accion: "meta", puesto_id: puesto.id, meta });
      onMeta?.(d.puesto_id, d.meta);
    } catch (e) { toast.error(e.message); }
  };

  return (
    <details className="g-card mb-4" aria-label="Matriz de polivalencia" open={abierta}>
      <summary onClick={(e) => { e.preventDefault(); setAbierta((a) => !a); }} className="cursor-pointer min-h-[44px] flex items-center gap-2 text-[15px] font-bold flex-wrap">
        🧩 Matriz de polivalencia
        {bajoMeta.length > 0 && <span className="text-[12px] font-semibold text-gypi-red">{bajoMeta.length === 1 ? "1 puesto" : `${bajoMeta.length} puestos`} de {m.area?.nombre || "esta área"} no llega{bajoMeta.length === 1 ? "" : "n"} a su meta</span>}
        {m.vencidas > 0 && <span className="text-[12px] font-semibold text-gypi-amber-ink">{m.vencidas} para volver a evaluar</span>}
      </summary>
      {abierta && (<>
        <p className="text-[12px] text-gypi-dim m-0 mb-2">
          Qué tan bien sabe cada persona cada puesto. Tocá una celda para subir el grado: {GRADOS.map((g) => `${g.grado} ${g.nombre.toLowerCase()}`).join(" · ")}. ★ es su puesto principal.
        </p>
        <div className="flex gap-1.5 flex-wrap mb-2" role="group" aria-label="Área">
          {areas.map((a) => <Chip key={a?.id || "sin-area"} active={(a?.id ?? null) === areaId} onClick={() => setAreaId(a?.id ?? null)}>{a ? `${a.icono ? `${a.icono} ` : ""}${a.nombre}` : "Sin área"}</Chip>)}
        </div>
        {semilla.length > 0 && (
          <div className="text-[13px] mb-2 p-2 rounded-lg bg-gypi-surface border border-gypi-border">
            <p className="m-0 mb-2">Todavía no hay grados cargados. Podés empezar con lo que ya dice Gypi: el puesto principal de cada persona y, en la planta, su 1°, 2° y 3° puesto, todos con grado 2 (lo hace solo). Después los ajustás.</p>
            <Button size="sm" variant="secondary" onClick={empezar} loading={guardando === "semilla"} disabled={!!guardando}>Empezar con lo ya cargado ({semilla.length})</Button>
          </div>
        )}
        {bajoMeta.length > 0 && (
          <div role="alert" className="text-[13px] mb-2 p-2 rounded-lg bg-gypi-red/10 text-gypi-red">
            ⚠ {bajoMeta.map((c) => `${c.nombre} (${c.aptos} de ${c.meta})`).join(" · ")}: capacitá a alguien más hasta grado 2.
          </div>
        )}
        {m.filas.length === 0 ? (
          <p className="text-[13px] text-gypi-dim m-0">Nadie tiene todavía un puesto de esta área. Elegí el puesto de cada persona en su ficha (✏ Editar).</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[12px]">
              <thead>
                <tr className="text-left text-gypi-dim">
                  <th scope="col" className="p-1.5 font-semibold sticky left-0 bg-gypi-surface">Persona</th>
                  {m.columnas.map((c) => <th key={c.id} scope="col" className="p-1.5 font-semibold text-center whitespace-nowrap">{c.nombre}</th>)}
                </tr>
              </thead>
              <tbody>
                {m.filas.map((f) => (
                  <tr key={f.id} className="border-t border-gypi-border">
                    <th scope="row" className="p-1.5 text-left font-normal whitespace-nowrap sticky left-0 bg-gypi-surface">{f.nombre}</th>
                    {m.columnas.map((c) => {
                      const celda = f.celdas[c.id];
                      const g = GRADOS[celda.grado];
                      const titulo = `${f.nombre} en ${c.nombre}: ${celda.grado} ${g.nombre.toLowerCase()}${celda.evaluado_at ? ` (evaluado el ${fecha(celda.evaluado_at)}${celda.evaluado_por ? ` por ${celda.evaluado_por}` : ""})` : ""}${celda.vencida ? ", más de un año" : ""}`;
                      return (
                        <td key={c.id} className="p-0.5 text-center">
                          <button type="button" aria-label={titulo} title={titulo} disabled={!!guardando} onClick={() => tocar(f, c)}
                            className={`min-w-[44px] min-h-[44px] rounded-md px-1.5 font-bold border-none cursor-pointer ${COLOR[celda.grado]} ${celda.vencida ? "outline outline-1 outline-gypi-amber" : ""}`}>
                            {celda.grado ? `${celda.grado}${g.marca}` : g.marca}{celda.principal ? "★" : ""}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-gypi-border font-semibold">
                  <th scope="row" className="p-1.5 text-left sticky left-0 bg-gypi-surface">Con grado 2 o más</th>
                  {m.columnas.map((c) => <td key={c.id} className={`p-1.5 text-center ${c.falta ? "text-gypi-red" : "text-gypi-green"}`}>{c.aptos} de {c.meta}</td>)}
                </tr>
                <tr>
                  <th scope="row" className="p-1.5 text-left font-normal text-gypi-dim sticky left-0 bg-gypi-surface">Meta</th>
                  {m.columnas.map((c) => (
                    <td key={c.id} className="p-0.5 text-center">
                      <input type="number" min={0} max={99} inputMode="numeric" aria-label={`Meta de ${c.nombre}`} defaultValue={c.meta_cargada ? c.meta : ""} placeholder={String(c.meta)}
                        onBlur={(e) => cambiarMeta(c, e.target.value)} className="g-input w-[56px] text-center text-[12px] py-1" />
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <p className="text-[12px] text-gypi-dim m-0 mt-1">La meta es cuántas personas con grado 2 o más debería tener el puesto (sin cargar, {META_POR_DEFECTO}). En la planta, el 2° y 3° puesto de cada operario se eligen en su ficha entre los que tiene grado 2 o más.</p>
      </>)}
    </details>
  );
}
