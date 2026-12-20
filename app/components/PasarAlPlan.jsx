'use client';
// app/components/PasarAlPlan.jsx — 📋 Pasar al Plan de trabajo (manual de
// gerencia, A1, 20/12). En el presupuesto aprobado: arma el renglón de la
// planilla con lo que ya tiene el presupuesto (OT, cliente, descripción,
// precio sin IVA, código), en las columnas de la hoja y de a tramos de
// columnas seguidas para no pisar fórmulas, y deja el presupuesto ligado a su
// OT. La OT sigue naciendo en la planilla; Gypi la lee sola como siempre.
import { useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { Modal, Spinner } from "./ui";
import { OT_RE, renglonPlan, tramosPlan } from "../lib/pasarAlPlan";
import { pesos } from "../lib/presupuestos";

async function pedir(body) {
  const r = await apiFetch("/api/presupuestos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "No se pudo completar");
  return d;
}

async function copiar(texto) {
  try { await navigator.clipboard.writeText(texto); return true; } catch { return false; }
}

/** Estado del vínculo, para la caja del presupuesto. */
export function textoVinculo(ot, enPlan) {
  if (!ot) return "Todavía no pasó al Plan de trabajo.";
  if (enPlan) return `Ligado a la OT ${ot}: ya está en el Plan de trabajo ✓`;
  return `Ligado a la OT ${ot}. Todavía no aparece en las OT: cuando pegues el renglón en la planilla, Gypi la lee sola.`;
}

export default function PasarAlPlan({ id, ot = null, enPlan = null, aprobado = false, sucio = false, onLigado }) {
  const [abierto, setAbierto] = useState(false);
  const [hoja, setHoja] = useState(null);
  const [numero, setNumero] = useState("");
  const [error, setError] = useState(null);
  const [copiado, setCopiado] = useState(null);
  const [ligando, setLigando] = useState(false);

  const abrir = async () => {
    setAbierto(true);
    setError(null);
    setCopiado(null);
    setHoja(null);
    try {
      const d = await pedir({ accion: "plan_renglon", id });
      setHoja(d);
      setNumero(ot || d.siguiente || "");
    } catch (e) {
      setError(e.message);
    }
  };

  const valida = OT_RE.test(numero.trim());
  const tramos = useMemo(() => (hoja?.titulos?.length && valida ? tramosPlan(renglonPlan(hoja.titulos, { ...hoja.datos, ot: numero.trim() })) : []), [hoja, numero, valida]);
  const sueltos = hoja && !hoja.titulos?.length ? [
    ["OT", numero.trim()], ["Cliente", hoja.datos.cliente], ["Descripción", hoja.datos.descripcion],
    ["Precio sin IVA", hoja.datos.precio ? String(hoja.datos.precio).replace(".", ",") : ""], ["Presupuesto", hoja.datos.codigo],
  ].filter(([, v]) => v) : [];

  const copiarTexto = async (clave, texto) => {
    setCopiado((await copiar(texto)) ? clave : `error:${clave}`);
  };

  const ligar = async () => {
    setLigando(true);
    setError(null);
    try {
      const d = await pedir({ accion: "ligar_ot", id, ot: numero.trim() });
      onLigado?.(d);
      setAbierto(false);
    } catch (e) {
      setError(e.message);
    } finally {
      setLigando(false);
    }
  };

  if (!aprobado) return <p className="m-0 text-[12px] text-gypi-dim">Cuando el cliente lo apruebe (estado Aprobado y guardado), acá lo pasás al Plan de trabajo.</p>;

  return (
    <>
      <p className="m-0 mb-2 text-[13px]">{textoVinculo(ot, enPlan)}</p>
      <button type="button" className={`g-btn ${ot ? "g-btn-secondary" : "g-btn-primary"} w-full`} disabled={sucio} onClick={abrir}>
        {ot ? "📋 Ver el renglón de nuevo" : "📋 Pasar al Plan de trabajo"}
      </button>
      {sucio && <p className="m-0 mt-1 text-[12px] text-gypi-dim">Guardá los cambios primero.</p>}

      <Modal open={abierto} onClose={() => setAbierto(false)} title="Pasar al Plan de trabajo">
        {!hoja && !error && <div className="py-6 flex justify-center"><Spinner /></div>}
        {error && <div role="alert" className="p-3 mb-3 rounded-[10px] bg-gypi-red/10 text-gypi-red text-[14px]">{error}</div>}
        {hoja && (
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-[13px] text-gypi-dim">Número de OT{hoja.siguiente ? ` (la planilla dice que sigue la ${hoja.siguiente})` : ""}
              <input className="g-input" value={numero} maxLength={20} onChange={(e) => { setNumero(e.target.value); setCopiado(null); }} placeholder="7932" aria-invalid={!valida} />
            </label>
            {hoja.aviso && <div role="status" className="p-3 rounded-[10px] bg-gypi-amber/10 text-gypi-amber-ink text-[13px]">{hoja.aviso}</div>}
            {tramos.length > 0 && (
              <>
                <p className="m-0 text-[13px]">En la planilla, en el primer renglón vacío: hacé clic en la celda de la columna que dice cada tramo y pegá (Ctrl+V). Van por tramos para no borrar las columnas con fórmulas.</p>
                <ol aria-label="Tramos para pegar" className="m-0 p-0 list-none flex flex-col gap-2">
                  {tramos.map((t) => (
                    <li key={t.desde} className="p-3 rounded-[10px] border border-gypi-border">
                      <div className="text-[13px] font-bold mb-1">{t.nombre}</div>
                      <ul className="m-0 mb-2 pl-0 list-none text-[13px]">
                        {t.celdas.map((c) => <li key={c.letra}><span className="text-gypi-dim">{c.letra} · {c.titulo}:</span> {c.valor}</li>)}
                      </ul>
                      <button type="button" className="g-btn g-btn-secondary w-full" onClick={() => copiarTexto(t.desde, t.texto)}>
                        {copiado === t.desde ? "Copiado ✓" : copiado === `error:${t.desde}` ? "No pude copiar: seleccioná y copiá a mano" : `Copiar ${t.nombre.toLowerCase()}`}
                      </button>
                    </li>
                  ))}
                </ol>
              </>
            )}
            {sueltos.length > 0 && (
              <ul aria-label="Datos para la planilla" className="m-0 p-0 list-none flex flex-col gap-1.5">
                {sueltos.map(([k, v]) => (
                  <li key={k} className="flex items-center gap-2 text-[13px]">
                    <span className="flex-1 min-w-0"><span className="text-gypi-dim">{k}:</span> {v}</span>
                    <button type="button" className="g-btn g-btn-secondary min-h-[44px]" onClick={() => copiarTexto(k, v)}>{copiado === k ? "✓" : "Copiar"}</button>
                  </li>
                ))}
              </ul>
            )}
            <p className="m-0 text-[12px] text-gypi-dim">Precio sin IVA: {pesos(hoja.datos.precio || 0)}. Después, la OT nace en la planilla como siempre y Gypi la lee sola.</p>
            <button type="button" className="g-btn g-btn-primary" disabled={!valida || ligando} onClick={ligar}>
              {ligando ? "Guardando…" : valida ? `Listo: ligar el presupuesto a la OT ${numero.trim()}` : "Escribí el número de OT"}
            </button>
          </div>
        )}
      </Modal>
    </>
  );
}
