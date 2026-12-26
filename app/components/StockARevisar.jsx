'use client';
// app/components/StockARevisar.jsx — Materiales → 🧯 Stock a revisar (plan de
// control de inventario del 15/12, parte 3). Los artículos en negativo, cada
// uno con su causa más probable y el arreglo al lado:
//   👯 repetido   → "Pasar N desde el otro" (dos ajustes)
//   📏 unidad     → cargar el ingreso en metros, o contar
//   ✂️ canto      → cargar el ingreso de canto
//   📭 sin ingreso→ cargar el ingreso, o contar
//   📉 consumo    → contar
// "Corregir varios juntos" (I3, 25/12) pone la lista con un casillero en cada uno.
// 📜 Historial abre el kardex del artículo (parte 4). Contar abre 🔢 Contar stock con el artículo; cargar el ingreso abre la carga
// por tanda con el artículo puesto. Reglas en app/lib/stockARevisar.js; datos
// de /api/stock/a-revisar.
import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { apiFetch } from "../lib/supabase";
import Modal from "./ui/Modal";
import { Chip } from "./ui";
import { confirmar } from "./ui/Confirmador";
import { conOpId, olvidarOp } from "../lib/operacionUnica";
import { CAUSAS, ORDEN_CAUSAS } from "../lib/stockARevisar";
import { tomarFiltro } from "../lib/filtroPendiente";
import { textoUltimoIngreso } from "../lib/avisoSinStock";

const ConteoStock = dynamic(() => import("./ConteoStock"), { ssr: false });
const CorregirNegativos = dynamic(() => import("./CorregirNegativos"), { ssr: false });
const MovimientosStock = dynamic(() => import("./MovimientosStock"), { ssr: false });
const HistorialArticulo = dynamic(() => import("./HistorialArticulo"), { ssr: false });
// 16/12 (parte 6): arriba, la salud del inventario
const SaludInventario = dynamic(() => import("./SaludInventario"), { ssr: false });
// 16/12 (parte 7): ingresos solo en Gypi
const IngresosSoloGypi = dynamic(() => import("./IngresosSoloGypi"), { ssr: false });

const num = (n) => Number(n).toLocaleString("es-AR", { maximumFractionDigits: 3 });

function Renglon({ r, onContar, onIngreso, onPasar, onHistorial, pasando }) {
  const c = CAUSAS[r.causa];
  const u = r.unidad ? ` ${r.unidad}` : "";
  return (
    <li className="p-3 rounded-xl bg-gypi-surface border border-gypi-border">
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <div className="text-[14px] font-bold">{r.nombre}</div>
          <div className="text-[12px] text-gypi-dim">{r.sku}</div>
        </div>
        <div className="text-[15px] font-bold text-gypi-red whitespace-nowrap">{num(r.hay)}{u}</div>
      </div>
      <div className="text-[13px] mt-1"><span aria-hidden="true">{c.icono}</span> <b>{c.nombre}.</b> {r.causa === "repetido" && r.repetido
        ? <>Puede ser el mismo que <b>{r.repetido.nombre}</b> ({r.repetido.sku}), que tiene {num(r.repetido.hay)}{u}.</>
        : r.causa === "unidad" && r.metros
          ? <>Viene en tiras de {num(r.metros)} m: cada tira que entra son {num(r.metros)} MT. Ahora el ingreso se carga en tiras y Gypi lo pasa a metros; si ya se cargó en tiras, contalo.</>
          : c.explica}</div>
      <div className="text-[12px] text-gypi-dim mt-0.5">{textoUltimoIngreso(r)}</div>
      <div className="flex flex-wrap gap-2 mt-2">
        {r.causa === "repetido" && r.repetido && (
          <button onClick={() => onPasar(r)} disabled={pasando} className="g-btn g-btn-primary min-h-[44px] text-[13px]">
            👯 Pasar {num(Math.min(Math.abs(r.hay), r.repetido.hay))}{u} desde el otro
          </button>
        )}
        {r.causa !== "consumo" && r.causa !== "repetido" && (
          <button onClick={() => onIngreso(r)} className="g-btn g-btn-primary min-h-[44px] text-[13px]">📥 Cargar ingreso</button>
        )}
        <button onClick={() => onContar(r)} className="g-btn g-btn-secondary min-h-[44px] text-[13px]">🔢 Contar</button>
        {onHistorial && <button onClick={() => onHistorial(r)} className="g-btn g-btn-secondary min-h-[44px] text-[13px]">📜 Historial</button>}
      </div>
    </li>
  );
}

export default function StockARevisar({ usuario }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [filtro, setFiltro] = useState("");
  const [contar, setContar] = useState(null);
  const [ingreso, setIngreso] = useState(null);
  const [pasando, setPasando] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [historial, setHistorial] = useState(null);
  // 26/12: el renglón de "Para decidir hoy" que trajo hasta acá (negativos,
  // salud, sin-ot o ingresos): esa parte queda a la vista y abierta
  const [foco, setFoco] = useState(null);
  useEffect(() => { const f = tomarFiltro("revisar"); if (f) setFoco(f); }, []);
  const [juntos, setJuntos] = useState(false);

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const res = await apiFetch("/api/stock/a-revisar");
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) throw new Error(d.error || "No se pudo leer el stock a revisar");
      setDatos(d);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  // Las partes de arriba cargan solas: se baja recién con la lista ya leída
  useEffect(() => {
    if (!foco || !datos) return;
    const id = foco === "sin-ot" ? "salud" : foco;
    const t = setTimeout(() => document.getElementById(`revisar-${id}`)?.scrollIntoView?.({ behavior: "smooth", block: "start" }), 300);
    return () => clearTimeout(t);
  }, [foco, datos]);

  const lista = useMemo(() => (datos?.negativos || []).filter((r) => !filtro || r.causa === filtro), [datos, filtro]);

  const pasar = async (r) => {
    const cant = Math.min(Math.abs(r.hay), r.repetido.hay);
    const u = r.unidad ? ` ${r.unidad}` : "";
    const ok = await confirmar(`Se pasan ${num(cant)}${u} de "${r.repetido.nombre}" (${r.repetido.sku}) a "${r.nombre}" (${r.sku}).\n\nHacelo solo si son el mismo artículo. Quedan dos ajustes en Movimientos.`, { titulo: "Pasar stock del repetido", boton: "Pasar" });
    if (!ok) return;
    setPasando(true);
    setAviso(null);
    try {
      const res = await apiFetch("/api/stock/a-revisar", { method: "POST", body: JSON.stringify(conOpId("pasar-repetido", { accion: "pasar", sku: r.sku, desde: r.repetido.sku })) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) throw new Error(d.error || "No se pudo pasar el stock");
      olvidarOp("pasar-repetido");
      setAviso(`✅ Se pasaron ${num(d.cantidad)}${u} a ${r.nombre}.`);
      await cargar();
    } catch (e) {
      setAviso(e.message);
    }
    setPasando(false);
  };

  if (juntos) return <div className="text-gypi-text"><CorregirNegativos lista={lista} onGuardado={cargar} onVolver={() => setJuntos(false)} /></div>;

  const total = datos?.negativos?.length || 0;

  return (
    <div className="text-gypi-text">
      <div id="revisar-salud" className="scroll-mt-3"><SaludInventario abrirSinOt={foco === "sin-ot"} /></div>
      <div id="revisar-ingresos" className="scroll-mt-3"><IngresosSoloGypi usuario={usuario} onCargarIngreso={() => setIngreso({})} /></div>
      <div id="revisar-negativos" className="scroll-mt-3 text-[13px] text-gypi-dim mb-3">
        Un stock en negativo no existe en el estante: siempre es algo mal cargado o que falta cargar. Acá está cada uno con su causa más probable y cómo arreglarlo.
      </div>
      {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
      {aviso && <div role="status" className="p-3 rounded-xl bg-gypi-surface border border-gypi-border mb-3 text-[13px]">{aviso}</div>}
      {!datos && !error && <div className="text-[14px] text-gypi-dim" role="status">Buscando artículos en negativo…</div>}
      {datos && !total && <div role="status" className="p-3 rounded-xl bg-gypi-green/10 text-gypi-green font-semibold text-[14px]">✅ No hay artículos en negativo.</div>}
      {total > 0 && (
        <>
          <div className="text-[15px] font-bold mb-2">{total} {total === 1 ? "artículo en negativo" : "artículos en negativo"}</div>
          <div className="flex flex-wrap gap-1.5 mb-3" role="group" aria-label="Causa">
            <Chip active={!filtro} onClick={() => setFiltro("")}>Todos ({total})</Chip>
            {ORDEN_CAUSAS.filter((c) => datos.causas?.[c]).map((c) => (
              <Chip key={c} active={filtro === c} onClick={() => setFiltro(c)}>{CAUSAS[c].icono} {CAUSAS[c].nombre} ({datos.causas[c]})</Chip>
            ))}
          </div>
          {lista.length > 1 && (
            <button type="button" onClick={() => { setAviso(null); setJuntos(true); }} className="g-btn g-btn-primary w-full min-h-[52px] mb-3">🔢 Corregir varios juntos ({lista.length})</button>
          )}
          <ul aria-label="Artículos en negativo" className="list-none p-0 m-0 flex flex-col gap-2">
            {lista.map((r) => (
              <Renglon key={r.sku} r={r} pasando={pasando} onPasar={pasar}
                onContar={(x) => setContar(x)} onIngreso={(x) => setIngreso(x)} onHistorial={(x) => setHistorial(x)} />
            ))}
          </ul>
        </>
      )}

      {historial && <HistorialArticulo sku={historial.sku} nombre={historial.nombre} onClose={() => setHistorial(null)} />}
      {contar && <ConteoStock usuario={usuario} skuInicial={contar.sku} onClose={() => { setContar(null); cargar(); }} />}
      {ingreso && (
        <Modal open onClose={() => { setIngreso(null); cargar(); }} title="📥 Cargar ingreso" grande>
          <MovimientosStock usuario={usuario} tipoInicial="ingreso" articuloInicial={ingreso.sku ? { sku: ingreso.sku, nombre: ingreso.nombre, unidad: ingreso.unidad } : null} />
        </Modal>
      )}
    </div>
  );
}
