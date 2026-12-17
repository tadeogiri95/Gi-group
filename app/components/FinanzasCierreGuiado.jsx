'use client';
// app/components/FinanzasCierreGuiado.jsx — A7 de la auditoría del 17/12:
// cerrar el mes guiado, desde Finanzas → 📆 Devengamiento → "🔒 Cerrar <mes>".
// Antes de cerrar se ven los pasos (extractos, para revisar, lo de todos los
// meses, asientos para ordenar, sueldos) con ✅ o ⚠ y un botón a donde se
// arregla cada uno. Ninguno frena: con pasos pendientes el botón dice "Cerrar
// igual". Reglas en app/lib/finanzasCierrePasos.js; datos de
// /api/finanzas/cierre-pasos. Cerrar sigue siendo POST /api/finanzas/meses.
//
// AvisoMesAnterior: en el mes de hoy, si el anterior no está cerrado (desde el
// día 5), una línea con "Ir a cerrar <mes anterior>".
import { useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { mesAnterior, pasosCierre, resumenPasos } from "../lib/finanzasCierrePasos";
import { nombreMes } from "../lib/finanzasMeses";
import { Modal, Spinner } from "./ui";
import { useToast } from "./ui/Toast";

export const DIA_AVISO = 5;

/** Los pasos y el botón de cerrar. falta = cuántos renglones tiene "Falta este mes". */
export function CierreGuiado({ cierre, falta = null, onIr = null, onCerrar, onListo }) {
  const toast = useToast();
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const res = await apiFetch(`/api/finanzas/cierre-pasos?mes=${cierre.mes}`);
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "No se pudieron revisar los pasos");
        if (vivo) setDatos(d);
      } catch (e) {
        if (vivo) setError(e.message);
      }
    })();
    return () => { vivo = false; };
  }, [cierre.mes]);

  const pasos = datos ? pasosCierre({
    mes: cierre.mes, hoy: datos.hoy, bancos: datos.bancos, paraRevisar: datos.para_revisar, falta,
    paraOrdenar: datos.para_ordenar, directos: datos.directos, repetidosLibro: datos.repetidos_libro, liquidaciones: datos.liquidaciones,
  }) : [];
  const { faltan, total, listo } = resumenPasos(pasos);

  async function cerrar() {
    setGuardando(true);
    setError(null);
    try {
      const res = await apiFetch("/api/finanzas/meses", { method: "POST", body: JSON.stringify({ accion: "cerrar", mes: cierre.mes }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudo cerrar");
      toast.success(`🔒 Cerraste ${cierre.nombre}`);
      onListo();
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }

  return (
    <Modal open onClose={onCerrar} title={`🔒 Cerrar ${cierre.nombre}`} maxWidth={600}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0">Antes de cerrar, Gypi revisa que el mes esté completo. Con {cierre.nombre} cerrado nadie puede cargar, corregir ni anular nada con fecha de ese mes; se puede reabrir después, con un motivo.</p>
        {!datos && !error && <Spinner />}
        {datos && (
          <ol className="list-none m-0 p-0 flex flex-col gap-2" aria-label="Pasos del cierre">
            {pasos.map((p, i) => (
              <li key={p.id} className={`rounded-lg border p-2 flex flex-wrap items-start gap-2 ${p.ok ? "border-gypi-green/30 bg-gypi-green/10" : "border-gypi-amber/40 bg-gypi-amber/10"}`}>
                <span className="flex-1 min-w-[220px]">
                  <b>{p.ok ? "✅" : "⚠"} {i + 1}. {p.icono} {p.titulo}</b>
                  <span className="block text-[13px] text-gypi-dim">{p.texto}</span>
                </span>
                {!p.ok && (p.ir
                  ? onIr && <button type="button" className="g-btn g-btn-secondary min-h-[44px]" onClick={() => { onCerrar(); onIr(p.ir); }}>Ir a arreglarlo</button>
                  : <button type="button" className="g-btn g-btn-secondary min-h-[44px]" onClick={onCerrar}>Verlo acá</button>)}
              </li>
            ))}
          </ol>
        )}
        {datos && (
          <p className="m-0 text-[13px] font-semibold">
            {listo ? `✅ Los ${total} pasos están listos: el mes se puede cerrar.` : `Faltan ${faltan} de ${total} pasos. Podés arreglarlos primero o cerrar igual.`}
          </p>
        )}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary min-h-[44px]" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="g-btn g-btn-primary min-h-[44px]" disabled={guardando || !datos} onClick={cerrar}>
            {guardando ? "Cerrando…" : listo ? "🔒 Cerrar el mes" : `🔒 Cerrar igual (faltan ${faltan})`}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** En el mes de hoy: si el anterior sigue abierto, una línea para ir a cerrarlo. */
export function AvisoMesAnterior({ mes, hoy, onIrAlMes }) {
  const [abierto, setAbierto] = useState(false);
  const ant = mesAnterior(mes);
  const toca = mes === String(hoy).slice(0, 7) && Number(String(hoy).slice(8, 10)) >= DIA_AVISO;
  useEffect(() => {
    if (!toca) { setAbierto(false); return undefined; }
    let vivo = true;
    (async () => {
      try {
        const res = await apiFetch(`/api/finanzas/meses?mes=${ant}`);
        const d = await res.json().catch(() => ({}));
        if (vivo) setAbierto(res.ok && d.mes && !d.mes.cerrado);
      } catch {
        if (vivo) setAbierto(false);
      }
    })();
    return () => { vivo = false; };
  }, [toca, ant]);
  if (!abierto) return null;
  return (
    <section aria-label="Mes anterior sin cerrar" className="rounded-lg border border-gypi-amber/40 bg-gypi-amber/10 p-2 flex flex-wrap items-center gap-2 text-[13px]">
      <span className="flex-1 min-w-[200px]">🔒 {nombreMes(ant).replace(/^./, (c) => c.toUpperCase())} todavía no está cerrado. Cerrarlo evita que se cambie sin querer lo que ya se presentó.</span>
      <button type="button" className="g-btn g-btn-secondary min-h-[44px]" onClick={() => onIrAlMes(ant)}>Ir a cerrar {nombreMes(ant)}</button>
    </section>
  );
}
