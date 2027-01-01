'use client';
// app/components/PuestaEnMarcha.jsx — 🚀 "Puesta en marcha" en el Inicio del
// titular (auditoría 01/01/2027, cambio 3): lo que ya está hecho en Gypi pero
// falta prender o hacer, cada cosa con su botón. Cuando todo está listo no se
// ve más. Reglas en app/lib/puestaEnMarcha.js.
import { useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { esTitular } from "../lib/accesos";
import { resumenPuestaEnMarcha } from "../lib/puestaEnMarcha";
import { pedirFiltro } from "../lib/filtroPendiente";

const DIAS_OCULTA = 7;
const claveOculta = (empresaId) => `gypi_marcha_oculta_${empresaId || ""}`;

function ocultaHasta(empresaId) {
  try { return Number(localStorage.getItem(claveOculta(empresaId))) || 0; } catch { return 0; }
}

export default function PuestaEnMarcha({ empresa, usuario, goto, vuelta = 0 }) {
  const ve = usuario?.rol === "gerencial" && esTitular(empresa);
  const [renglones, setRenglones] = useState([]);
  const [oculta, setOculta] = useState(() => ocultaHasta(empresa?.id) > Date.now());

  useEffect(() => {
    if (!ve || oculta) return undefined;
    let vivo = true;
    apiFetch("/api/gerencia/puesta-en-marcha")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((j) => { if (vivo) setRenglones(j?.renglones || []); });
    return () => { vivo = false; };
  }, [ve, oculta, vuelta]);

  const { listos, total } = resumenPuestaEnMarcha(renglones);
  if (!ve || oculta || !total || listos === total) return null;
  const faltan = renglones.filter((r) => !r.listo);
  const hechos = renglones.filter((r) => r.listo);
  const ocultar = () => {
    try { localStorage.setItem(claveOculta(empresa?.id), String(Date.now() + DIAS_OCULTA * 86400000)); } catch { /* sin localStorage: solo por ahora */ }
    setOculta(true);
  };
  const ir = (r) => { if (r.filtro) pedirFiltro(r.filtro); goto?.(r.ir); };

  return (
    <section aria-label="Puesta en marcha" className="card-hover g-card mb-4">
      <h3 className="m-0 font-heading text-[15px] font-bold text-gypi-text">🚀 Puesta en marcha · {listos} de {total} listos</h3>
      <p className="m-0 mt-0.5 mb-2.5 text-[12px] text-gypi-dim">Esto ya está hecho en Gypi: falta prenderlo o hacerlo. Cada renglón se tilda solo cuando queda listo.</p>
      <ul className="m-0 p-0 list-none flex flex-col gap-2">
        {faltan.map((r) => (
          <li key={r.id} className="flex items-start gap-2.5 px-3 py-2.5 rounded-xl border border-gypi-border bg-gypi-surface">
            <span aria-hidden="true" className="text-[18px] leading-none mt-0.5">{r.icono}</span>
            <div className="flex-1 min-w-0">
              <div className="text-[13px] font-bold text-gypi-text">{r.titulo}</div>
              <div className="text-[12px] text-gypi-dim leading-snug">{r.texto}</div>
            </div>
            <button type="button" className="g-btn g-btn-secondary min-h-11 shrink-0" aria-label={`Ir a: ${r.titulo}`} onClick={() => ir(r)}>Ir</button>
          </li>
        ))}
      </ul>
      {hechos.length > 0 && (
        <p className="m-0 mt-2.5 text-[12px] text-gypi-green-ink">✓ Listo: {hechos.map((r) => r.titulo).join(" · ")}</p>
      )}
      <button type="button" onClick={ocultar} className="g-btn g-btn-secondary w-full mt-2.5">Ocultar por {DIAS_OCULTA} días</button>
    </section>
  );
}
