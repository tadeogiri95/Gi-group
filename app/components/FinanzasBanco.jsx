'use client';
// app/components/FinanzasBanco.jsx — T7 (22/12): Finanzas → Tesorería → Banco.
// Antes había que ir a tres pantallas para tener el banco al día: Cajas y
// bancos (extracto), Cheques e Inversiones (plazos fijos). Acá está todo: el
// saldo de cada banco contra su extracto, 📥 Subir extracto, lo que hay para
// arreglar y, en Cheques y Plazos fijos, las mismas pantallas de siempre.
// Reglas en app/lib/finanzasBancoResumen.js. Solo el Dueño.
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { hoyAr, plata } from "../lib/finanzasOperaciones";
import { avisosDelBanco } from "../lib/finanzasBancoResumen";
import FinanzasCheques from "./FinanzasCheques";
import FinanzasPlazosFijos from "./FinanzasPlazosFijos";
import SubirExtracto from "./FinanzasExtracto";
import { Chip, Spinner } from "./ui";
import { useToast } from "./ui/Toast";

const fechaCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");
const TONO = {
  rojo: "border-gypi-red/40 bg-gypi-red/10 text-gypi-red",
  ambar: "border-gypi-amber/40 bg-gypi-amber/10 text-gypi-amber-ink",
};
const BOTON = { extracto: "📥 Subir extracto", movimientos: "Ver el banco", cheques: "Ir a Cheques", plazos: "Ir a Plazos fijos" };

async function leer(url) {
  const res = await apiFetch(url);
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || "No se pudo cargar");
  return d;
}

function TarjetaBanco({ banco: b, abriendo, onExtracto, onMovimientos }) {
  const mal = b.control && Math.abs(b.control.dif) >= 0.01;
  return (
    <li className="p-3 rounded-lg border border-gypi-border bg-gypi-surface text-[14px] text-gypi-text">
      <p className="m-0 flex flex-wrap items-baseline gap-2">
        <b className="flex-1 min-w-0">{b.nombre}</b>
        <span className={`font-mono font-semibold ${b.saldo < 0 ? "text-gypi-red" : ""}`}>{plata(b.saldo, b.moneda)}</span>
      </p>
      <p className="m-0 mt-0.5 text-[13px] text-gypi-dim">
        {b.hasta ? `Extracto subido hasta el ${fechaCorta(b.hasta)}` : "Sin extracto subido"}
        {b.control && (mal
          ? <span className="text-gypi-red"> · ⚠ no coincide con el banco al {fechaCorta(b.control.hasta)}</span>
          : <span className="text-gypi-green"> · ✓ coincide con el banco al {fechaCorta(b.control.hasta)}</span>)}
      </p>
      <div className="flex flex-wrap gap-2 mt-2">
        {b.moneda !== "USD" && <button type="button" className="g-btn g-btn-primary" disabled={abriendo} onClick={() => onExtracto(b)}>{abriendo ? "Abriendo…" : "📥 Subir extracto"}</button>}
        {onMovimientos && <button type="button" className="g-btn g-btn-secondary" onClick={onMovimientos}>Ver movimientos</button>}
      </div>
    </li>
  );
}

export default function FinanzasBanco({ onIr = null, vistaInicial = "resumen" }) {
  const toast = useToast();
  // N10 (24/12): los avisos y enlaces de cheques ("fin-cheques") abren acá en 🏦 Cheques
  const [vista, setVista] = useState(["resumen", "cheques", "plazos"].includes(vistaInicial) ? vistaInicial : "resumen");
  const [bancos, setBancos] = useState(null);
  const [cheques, setCheques] = useState(null);
  const [plazos, setPlazos] = useState(null);
  const [error, setError] = useState(null);
  // Si cheques o plazos fijos no cargan, se dice: "todo en orden" sería mentira
  const [faltan, setFaltan] = useState([]);
  const [listo, setListo] = useState(false);
  const [extracto, setExtracto] = useState(null);
  const [abriendo, setAbriendo] = useState(null);

  const cargar = useCallback(async () => {
    const [b, c, p] = await Promise.allSettled([leer("/api/finanzas/banco?resumen=1"), leer("/api/finanzas/cheques"), leer("/api/finanzas/plazos-fijos")]);
    if (b.status === "fulfilled") { setBancos(b.value.bancos || []); setError(null); } else setError(b.reason.message);
    setCheques(c.status === "fulfilled" ? c.value : null);
    setPlazos(p.status === "fulfilled" ? p.value : null);
    setFaltan([c.status === "rejected" && "los cheques", p.status === "rejected" && "los plazos fijos"].filter(Boolean));
    setListo(true);
  }, []);
  useEffect(() => { if (vista === "resumen") cargar(); }, [cargar, vista]);

  const avisos = useMemo(() => avisosDelBanco({ bancos: bancos || [], cheques, plazos, hoy: hoyAr() }), [bancos, cheques, plazos]);
  const cuantos = (ir) => avisos.filter((a) => a.ir === ir).length;

  // El extracto usa las mismas listas que Cajas y bancos (cuentas, tipos, cajas)
  async function abrirExtracto(b) {
    setAbriendo(b.cuenta);
    try {
      setExtracto({ caja: b, datos: await leer("/api/finanzas/tesoreria") });
    } catch (e) {
      toast.error(e.message);
    }
    setAbriendo(null);
  }
  const movimientos = onIr ? () => onIr("fin-tesoreria") : null;
  function resolver(a) {
    if (a.ir === "extracto") return abrirExtracto(bancos.find((b) => b.cuenta === a.cuenta));
    if (a.ir === "movimientos") return movimientos?.();
    return setVista(a.ir);
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      <div role="group" aria-label="Qué ver del banco" className="shrink-0 flex flex-wrap gap-2 px-[18px] py-2">
        <Chip type="button" active={vista === "resumen"} onClick={() => setVista("resumen")}>🏛 Resumen</Chip>
        <Chip type="button" active={vista === "cheques"} onClick={() => setVista("cheques")}>🏦 Cheques{cuantos("cheques") ? ` (${cuantos("cheques")})` : ""}</Chip>
        <Chip type="button" active={vista === "plazos"} onClick={() => setVista("plazos")}>📈 Plazos fijos{cuantos("plazos") ? ` (${cuantos("plazos")})` : ""}</Chip>
      </div>
      {vista === "cheques" && <FinanzasCheques />}
      {vista === "plazos" && <div className="flex-1 overflow-y-auto px-[18px] pb-6"><FinanzasPlazosFijos /></div>}
      {vista === "resumen" && (
        <div className="flex-1 overflow-y-auto px-[18px] pb-6">
          {error && <p role="alert" className="m-0 mb-2 text-[14px] text-gypi-red">⚠ {error}</p>}
          {!listo && <div className="flex justify-center py-10"><Spinner /></div>}
          {listo && (
            <>
              <section aria-label="Para arreglar" className="mb-4">
                <h2 className="m-0 mb-1.5 text-[15px] font-bold text-gypi-text">Para arreglar{avisos.length ? ` (${avisos.length})` : ""}</h2>
                {faltan.length > 0 && <p role="alert" className="m-0 mb-1.5 text-[13px] text-gypi-red">⚠ No pude revisar {faltan.join(" ni ")}. Cerrá y volvé a entrar.</p>}
                {!avisos.length && !faltan.length && !error && <p className="m-0 p-3 rounded-lg bg-gypi-green/10 text-[14px] text-gypi-text">✅ No hay nada para arreglar en el banco.</p>}
                {avisos.length > 1 && <p className="m-0 mb-1.5 text-[13px] text-gypi-dim">Conviene hacerlo en este orden, de arriba para abajo.</p>}
                <ol className="list-none m-0 p-0 flex flex-col gap-1.5">
                  {avisos.map((a) => (
                    <li key={a.id} className={`flex flex-wrap items-center gap-2 p-2.5 rounded-lg border text-[14px] ${TONO[a.tono]}`}>
                      <span className="flex-1 min-w-[200px] font-semibold">{a.texto}</span>
                      {(a.ir !== "movimientos" || movimientos) && <button type="button" className="g-btn g-btn-secondary" disabled={a.ir === "extracto" && abriendo === a.cuenta} onClick={() => resolver(a)}>{BOTON[a.ir]}</button>}
                    </li>
                  ))}
                </ol>
              </section>
              {bancos && (
                <section aria-label="Bancos">
                  <h2 className="m-0 mb-1.5 text-[15px] font-bold text-gypi-text">Bancos</h2>
                  {!bancos.length && <p className="m-0 text-[14px] text-gypi-dim">No hay bancos con movimientos.</p>}
                  <ul className="list-none m-0 p-0 grid grid-cols-1 lg:grid-cols-2 gap-2">
                    {bancos.map((b) => <TarjetaBanco key={b.cuenta} banco={b} abriendo={abriendo === b.cuenta} onExtracto={abrirExtracto} onMovimientos={movimientos} />)}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      )}
      {extracto && <SubirExtracto caja={extracto.caja} datos={extracto.datos} onCerrar={() => { setExtracto(null); cargar(); }} onCargado={() => { setExtracto(null); cargar(); }} />}
    </div>
  );
}
