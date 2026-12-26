'use client';
// app/components/CorregirNegativos.jsx — Stock a revisar → "Corregir varios
// juntos" (I3, auditoría 25/12): la lista de los artículos en negativo con un
// casillero para poner cuántos hay. Lo que queda en blanco no se toca. Se
// guarda como un conteo (/api/stock/conteo): Gypi carga el ajuste de cada uno.
// La hoja impresa sirve para contar con lápiz y pasarlo después.
// Reglas en app/lib/corregirNegativos.js.
import { useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { conOpId, olvidarOp } from "../lib/operacionUnica";
import { textoAlStock } from "../lib/unidadesCompra";
import { conteosAnotados, enTandas, guardarAnotado, imprimirHojaConteo, leerAnotado, porFamilia } from "../lib/corregirNegativos";
import { useUnidadesCompra } from "../hooks/useUnidadesCompra";
import { enfocarLuego } from "../hooks/useTecladoLista";
import { confirmar } from "./ui/Confirmador";

const num = (n) => Number(n).toLocaleString("es-AR", { maximumFractionDigits: 3 });
const articulos = (n) => (n === 1 ? "1 artículo" : `${n} artículos`);

/**
 * @param {{ lista: object[], onGuardado: () => Promise<void>, onVolver: () => void }} p
 *   lista: los negativos de /api/stock/a-revisar; onGuardado los vuelve a leer
 */
export default function CorregirNegativos({ lista, onGuardado, onVolver }) {
  const [{ anotado, enBase }, setHoja] = useState(leerAnotado);
  const [van, setVan] = useState(null);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const { equivalencia } = useUnidadesCompra();

  useEffect(() => { guardarAnotado({ anotado, enBase }); }, [anotado, enBase]);

  // Los perfiles se cuentan en tiras (o en metros, si la persona lo elige)
  const eqDe = (r) => (enBase[r.sku] ? null : equivalencia(r));
  const { renglones, malos } = conteosAnotados(lista, anotado, eqDe);
  const anotar = (sku, v) => setHoja((h) => ({ ...h, anotado: { ...h.anotado, [sku]: v } }));
  const cambiarUnidad = (sku) => setHoja((h) => ({ anotado: { ...h.anotado, [sku]: "" }, enBase: { ...h.enBase, [sku]: !h.enBase[sku] } }));

  const guardar = async () => {
    setError(null);
    setAviso(null);
    if (malos.length) {
      setError(`Revisá la cantidad de ${lista.find((r) => r.sku === malos[0])?.nombre}: tiene que ser un número (0 si no queda ninguno).`);
      enfocarLuego(`[data-contado="${malos[0]}"]`);
      return;
    }
    if (!renglones.length) { setError("Poné cuántos hay de al menos un artículo."); return; }
    const ceros = renglones.filter((r) => r.contado === 0).length;
    const ok = await confirmar(`Gypi va a dejar el stock de ${articulos(renglones.length)} como lo contaste${ceros ? ` (${ceros} en cero)` : ""}. Los que dejaste en blanco no se tocan.`, { titulo: "Corregir el stock", boton: "Corregir" });
    if (!ok) return;
    let hechos = 0;
    try {
      for (const tanda of enTandas(renglones)) {
        setVan(hechos);
        const res = await apiFetch("/api/stock/conteo", { method: "POST", body: JSON.stringify(conOpId("corregir-negativos", { renglones: tanda, notas: "Corrección de negativos" })) });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || !d.ok) throw new Error(d.error || "No se pudo guardar");
        olvidarOp("corregir-negativos");
        hechos += tanda.length;
        const listos = new Set(tanda.map((r) => r.sku));
        setHoja((h) => ({ ...h, anotado: Object.fromEntries(Object.entries(h.anotado).filter(([sku]) => !listos.has(sku))) }));
      }
    } catch (e) {
      setError(hechos ? `${e.message}. Se corrigieron ${hechos} de ${renglones.length}; los demás siguen anotados acá: tocá Guardar de nuevo.` : e.message);
    }
    if (hechos) {
      setAviso(`✅ ${hechos === 1 ? "Se corrigió 1 artículo" : `Se corrigieron ${hechos} artículos`}. Quedó anotado en Movimientos.`);
      await onGuardado();
    }
    setVan(null);
  };

  const imprimir = () => {
    setError(null);
    try {
      imprimirHojaConteo(lista, (r) => { const eq = eqDe(r); return eq ? `${eq.unidad} de ${num(eq.factor)} ${r.unidad}` : r.unidad; });
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <section aria-label="Corregir varios juntos">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <h3 className="m-0 flex-1 min-w-[180px] text-[15px] font-bold">Corregir varios juntos</h3>
        {lista.length > 0 && <button type="button" onClick={imprimir} className="g-btn g-btn-secondary min-h-[44px] text-[13px]">🖨 Imprimir hoja para contar</button>}
        <button type="button" onClick={onVolver} disabled={van !== null} className="g-btn g-btn-secondary min-h-[44px] text-[13px]">Volver</button>
      </div>
      <p className="mt-0 mb-3 text-[13px] text-gypi-dim">Poné cuántos hay de cada uno en el depósito, o 0 si no queda ninguno. Lo que dejes en blanco no se toca.</p>
      {aviso && <div role="status" className="p-3 rounded-xl bg-gypi-green/10 text-gypi-green font-semibold mb-3 text-[14px]">{aviso}</div>}
      {porFamilia(lista).map(({ familia, articulos: suyos }) => (
        <div key={familia} className="mb-3">
          <div className="text-[13px] font-bold text-gypi-dim mb-1">{familia} ({suyos.length})</div>
          <ul aria-label={familia} className="list-none p-0 m-0 flex flex-col gap-1.5">
            {suyos.map((r) => {
              const base = equivalencia(r);
              const eq = eqDe(r);
              const mal = malos.includes(r.sku);
              return (
                <li key={r.sku} className="flex flex-wrap items-center gap-2 p-2 rounded-xl bg-gypi-surface border border-gypi-border">
                  <span className="flex-1 min-w-[170px]">
                    <span className="block text-[14px] font-semibold">{r.nombre}</span>
                    <span className="block text-[12px] text-gypi-dim">Gypi dice <b className="text-gypi-red">{num(r.hay)}{r.unidad ? ` ${r.unidad}` : ""}</b></span>
                  </span>
                  <span className="flex flex-col gap-0.5">
                    <span className="flex items-center gap-1.5">
                      <input aria-label={`Cuántos hay de ${r.nombre}`} data-contado={r.sku} aria-invalid={mal || undefined} className="g-input w-[96px]" inputMode="decimal"
                        disabled={van !== null} value={anotado[r.sku] ?? ""} onChange={(e) => anotar(r.sku, e.target.value)} />
                      <span className="text-[13px] text-gypi-dim">{eq ? `${eq.unidad}s` : r.unidad || ""}</span>
                    </span>
                    {eq && <span className="text-[12px] text-gypi-cyan">{textoAlStock(anotado[r.sku], eq, r.unidad)}</span>}
                    {base && <button type="button" disabled={van !== null} onClick={() => cambiarUnidad(r.sku)} aria-label={`Contar ${r.nombre} en ${eq ? r.unidad : `${base.unidad}s`}`} className="min-h-[44px] p-0 bg-transparent border-none text-left text-[12px] underline text-gypi-amber-ink cursor-pointer">Contar en {eq ? r.unidad : `${base.unidad}s`}</button>}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {!lista.length && <p className="text-[14px]">No quedan artículos en negativo en esta lista.</p>}
      {lista.length > 0 && (
        <div className="sticky bottom-0 py-2 bg-gypi-bg">
          {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
          <button type="button" onClick={guardar} disabled={van !== null} className="g-btn g-btn-primary w-full min-h-[52px]">
            {van !== null ? `Guardando… van ${van} de ${van + renglones.length}` : renglones.length ? `Corregir ${articulos(renglones.length)}` : "Corregir"}
          </button>
        </div>
      )}
    </section>
  );
}
