'use client';
// app/components/FinanzasPresupuesto.jsx — Finanzas → 📊 Estado de Resultados
// → 📥 Presupuesto (pedido de Tadeo, 13/12; migración 242;
// /api/finanzas/presupuesto; reglas en app/lib/finanzasPresupuesto.js).
//
// El Dueño pega el link del libro publicado en la Web (documento completo):
// Gypi la vuelve a leer sola cada vez que se abre el Estado de Resultados
// (actualizarPresupuesto), así los cambios del libro llegan sin subir nada.
// Si no, sube el libro del presupuesto (Budget Gi 2027, descargado de
// Google Sheets en Excel). Gypi lee la hoja BUDGET_EERR, muestra lo que trae
// mes por mes (entregas y resultado, y si cuadra con el resultado neto del
// libro) y, al confirmar, lo guarda reemplazando esos meses. Lo cargado se
// compara con el real en el Estado de Resultados (PR siguientes).
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { nombreMes } from "../lib/finanzasResultados";
import { Modal, Spinner } from "./ui";
import { useToast } from "./ui/Toast";
import { confirmar } from "./ui/Confirmador";

const ESPERA_ACTUALIZAR_MS = 5 * 60 * 1000;

/**
 * Al abrir el Estado de Resultados: si hay link publicado, se relee (como
 * mucho cada 5 minutos por pestaña). Sin avisos: si falla, el error queda
 * guardado y se ve al abrir 📥 Presupuesto.
 */
export async function actualizarPresupuesto({ ahora = Date.now(), almacen = typeof sessionStorage !== "undefined" ? sessionStorage : null } = {}) {
  try {
    const ultima = Number(almacen?.getItem("gypi_presupuesto_actualizado") || 0);
    if (ahora - ultima < ESPERA_ACTUALIZAR_MS) return null;
    almacen?.setItem("gypi_presupuesto_actualizado", String(ahora));
    const res = await apiFetch("/api/finanzas/presupuesto", { method: "POST", body: JSON.stringify({ accion: "actualizar" }) });
    return await res.json().catch(() => null);
  } catch {
    return null;
  }
}

const millones = (n) => `${(Math.round((Number(n) || 0) / 100000) / 10).toLocaleString("es-AR")} M`;
const fecha = (t) => (t ? new Date(t).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "");
const fechaHora = (t) => (t ? new Date(t).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");

/** Lo que trae el libro, antes de guardarlo. */
function Vista({ vista }) {
  const descuadra = vista.resumen.some((r) => r.resultado_libro != null && Math.abs(r.resultado - r.resultado_libro) > 1);
  return (
    <div className="flex flex-col gap-2">
      <p className="m-0 text-[13px]">
        <span className="font-semibold">{vista.archivo || "El libro"}</span> trae {vista.filas.length} renglones de {nombreMes(vista.meses[0])} a {nombreMes(vista.meses[vista.meses.length - 1])}.
        {!descuadra && <span className="text-gypi-green-ink"> ✓ Cuadra con el resultado neto del libro.</span>}
      </p>
      <div className="overflow-x-auto border border-gypi-border rounded-lg">
        <table className="w-full border-collapse text-[13px]" aria-label="Presupuesto por mes">
          <thead>
            <tr className="bg-gypi-surface">
              <th className="text-left px-2 py-1">Mes</th>
              <th className="text-right px-2 py-1">Entregas netas</th>
              <th className="text-right px-2 py-1">Resultado neto</th>
            </tr>
          </thead>
          <tbody>
            {vista.resumen.map((r) => (
              <tr key={r.mes} className="border-t border-gypi-border">
                <td className="px-2 py-1">{nombreMes(r.mes)}</td>
                <td className="px-2 py-1 text-right font-mono">{millones(r.entregas)}</td>
                <td className={`px-2 py-1 text-right font-mono ${r.resultado < 0 ? "text-gypi-red" : "text-gypi-green-ink"}`}>{millones(r.resultado)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {vista.avisos.length > 0 && (
        <ul className="m-0 pl-4 text-[12px] text-gypi-amber-ink">
          {vista.avisos.map((a) => <li key={a}>⚠ {a}</li>)}
        </ul>
      )}
    </div>
  );
}

export default function FinanzasPresupuesto({ onCerrar }) {
  const toast = useToast();
  const input = useRef(null);
  const [anios, setAnios] = useState(null);
  const [archivo, setArchivo] = useState(null);
  const [vista, setVista] = useState(null);
  const [error, setError] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [link, setLink] = useState({ link: "", actualizado: null, error: null });
  const [linkNuevo, setLinkNuevo] = useState("");

  const cargar = useCallback(async () => {
    try {
      const res = await apiFetch("/api/finanzas/presupuesto");
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudo leer el presupuesto");
      setAnios(d.anios || []);
      setLink({ link: d.link || "", actualizado: d.link_actualizado || null, error: d.link_error || null });
      setLinkNuevo((v) => v || d.link || "");
    } catch (e) {
      setError(e.message);
      setAnios([]);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  async function enviar(file, guardar) {
    setOcupado(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      if (guardar) form.append("guardar", "1");
      const res = await apiFetch("/api/finanzas/presupuesto", { method: "POST", body: form });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudo leer el libro");
      if (guardar) {
        toast.success(`Presupuesto guardado (${d.meses.length} meses)`);
        setVista(null);
        setArchivo(null);
        if (input.current) input.current.value = "";
        await cargar();
      } else {
        setVista(d);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setOcupado(false);
    }
  }

  async function conLink(cuerpo, ok) {
    setOcupado(true);
    setError(null);
    try {
      const res = await apiFetch("/api/finanzas/presupuesto", { method: "POST", body: JSON.stringify(cuerpo) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudo leer el link");
      toast.success(ok(d));
      await cargar();
    } catch (e) {
      setError(e.message);
      await cargar();
    } finally {
      setOcupado(false);
    }
  }
  const guardarLink = () => conLink({ accion: "link", link: linkNuevo }, (d) => (d.link ? `Link guardado: ${d.meses.length} meses leídos` : "Link quitado"));
  const actualizar = () => conLink({ accion: "actualizar" }, (d) => `Presupuesto actualizado (${d.meses?.length || 0} meses)`);

  function elegir(e) {
    const f = e.target.files?.[0];
    setVista(null);
    setArchivo(f || null);
    if (f) enviar(f, false);
  }

  async function borrar(anio) {
    if (!(await confirmar(`Se borra el presupuesto ${anio} de Gypi. El libro en Google Sheets no cambia y lo podés volver a importar. ¿Seguir?`, { titulo: "Borrar presupuesto", boton: "Borrar", peligro: true }))) return;
    setOcupado(true);
    try {
      const res = await apiFetch(`/api/finanzas/presupuesto?anio=${anio}`, { method: "DELETE" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudo borrar");
      toast.success(`Presupuesto ${anio} borrado`);
      await cargar();
    } catch (e) {
      setError(e.message);
    } finally {
      setOcupado(false);
    }
  }

  const yaCargados = vista ? vista.meses.filter((m) => (anios || []).some((a) => a.meses.includes(m))) : [];

  return (
    <Modal open onClose={onCerrar} title="📥 Presupuesto del Estado de Resultados" maxWidth={620}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0 text-[13px] text-gypi-dim">
          Gypi lee la hoja <span className="font-semibold">BUDGET_EERR</span> del libro del presupuesto (por ejemplo, Budget Gi 2027), con los mismos renglones que el Estado de Resultados, y abre cada rubro con su detalle de <span className="font-semibold">BUDGET_CMV</span> y <span className="font-semibold">BUDGET_GASTOS_OP</span> (sueldos, combustibles, seguros…). Las entregas y los materiales van por división. Cada lectura reemplaza los meses que trae el libro.
        </p>

        {anios === null ? <Spinner /> : anios.length === 0 ? (
          <p className="m-0 text-[13px]">Todavía no hay presupuesto cargado.</p>
        ) : (
          <ul className="list-none m-0 p-0 flex flex-col gap-2" aria-label="Presupuestos cargados">
            {anios.map((a) => (
              <li key={a.anio} className="g-card p-3 flex flex-wrap items-center gap-2">
                <div className="flex-1 min-w-[220px]">
                  <p className="m-0 font-bold">Presupuesto {a.anio} · {a.meses.length === 12 ? "12 meses" : `${a.meses.length} ${a.meses.length === 1 ? "mes" : "meses"}`}</p>
                  <p className="m-0 text-[12px] text-gypi-dim">Entregas {millones(a.entregas)} · Resultado neto {millones(a.resultado)}{a.importado ? ` · importado el ${fecha(a.importado)}${a.importado_nombre ? ` por ${a.importado_nombre}` : ""}` : ""}</p>
                </div>
                <button type="button" className="g-btn g-btn-secondary" disabled={ocupado} onClick={() => borrar(a.anio)}>Borrar</button>
              </li>
            ))}
          </ul>
        )}

        <section className="g-card p-3 flex flex-col gap-2" aria-label="Link publicado">
          <p className="m-0 font-bold">🔗 Link publicado (se actualiza solo)</p>
          <p className="m-0 text-[12px] text-gypi-dim">En el libro: Archivo → Compartir → Publicar en la Web → <span className="font-semibold">Documento completo</span> → Publicar, y pegá acá el link. Gypi lo vuelve a leer cada vez que abrís el Estado de Resultados. Ojo: quien tenga ese link puede ver el libro.</p>
          <div className="flex flex-wrap gap-2">
            <input className="g-input flex-1 min-w-[220px]" aria-label="Link publicado de la hoja" placeholder="https://docs.google.com/spreadsheets/d/e/…/pubhtml" value={linkNuevo} disabled={ocupado} onChange={(e) => setLinkNuevo(e.target.value)} />
            <button type="button" className="g-btn g-btn-primary" disabled={ocupado || linkNuevo.trim() === link.link} onClick={guardarLink}>{linkNuevo.trim() || !link.link ? "Guardar link" : "Quitar link"}</button>
          </div>
          {link.link && (
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <span className={`flex-1 min-w-[200px] ${link.error ? "text-gypi-red" : "text-gypi-dim"}`}>{link.error ? `⚠ La última lectura falló: ${link.error}` : link.actualizado ? `✓ Leído el ${fechaHora(link.actualizado)}` : "Todavía no se leyó"}</span>
              <button type="button" className="g-btn g-btn-secondary" disabled={ocupado} onClick={actualizar}>🔄 Actualizar ahora</button>
            </div>
          )}
        </section>

        <label className="flex flex-col gap-1 text-[13px] font-semibold">
          O subí el libro descargado (.xlsx)
          <input ref={input} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="g-input" aria-label="Libro del presupuesto" disabled={ocupado} onChange={elegir} />
        </label>

        {ocupado && !vista && archivo && <div className="flex items-center gap-2 text-[13px] text-gypi-dim"><Spinner size={16} /> Leyendo el libro…</div>}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        {vista && <Vista vista={vista} />}
        {vista && yaCargados.length > 0 && <p className="m-0 text-[13px] text-gypi-amber-ink">⚠ Ya hay presupuesto de {yaCargados.length === 1 ? nombreMes(yaCargados[0]) : `${yaCargados.length} de estos meses`}: se reemplaza por lo del libro.</p>}

        <div className="flex justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>Cerrar</button>
          {vista && <button type="button" className="g-btn g-btn-primary" disabled={ocupado || !archivo} onClick={() => enviar(archivo, true)}>{ocupado ? "Guardando…" : "Guardar presupuesto"}</button>}
        </div>
      </div>
    </Modal>
  );
}
