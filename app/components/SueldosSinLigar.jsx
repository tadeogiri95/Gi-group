'use client';
// app/components/SueldosSinLigar.jsx — Finanzas → Sueldos → "🔗 Pagos a
// empleados sin ligar" (27/12, cambio 3 del plan de integración; migración
// 264; reglas en app/lib/sueldosLigar.js).
//
// Los sueldos pagados por otro lado (Mi caja → "Pago de sueldos", una
// transferencia del extracto, un asiento) bajan Sueldos A Pagar pero no dicen
// de quién son, y la liquidación los seguía mostrando "a pagar". Acá se ve
// cada uno con la sugerencia de a quién va (por el nombre en el texto o por el
// importe justo) y se confirma con un toque. Un movimiento se puede repartir
// entre varios empleados ("＋ Otro empleado"). No se carga nada de nuevo: el
// movimiento queda como estaba y solo dice a quién pagó.
import { useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { plata } from "../lib/finanzasOperaciones";
import { fechaCorta } from "../lib/finanzasPagos";
import { numeroSueldo } from "../lib/finanzasSueldos";
import { faltantes } from "../lib/sueldosLigar";
import { SelectBuscable } from "./ui";
import { useToast } from "./ui/Toast";

async function postLigar(body) {
  const res = await apiFetch("/api/finanzas/sueldos", { method: "POST", body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || "No se pudo guardar");
  return d;
}

const importeDe = (o) => Math.round((Number(o.total_ars ?? o.total) || 0) * 100) / 100;
const textoNumero = (n) => (n == null || n === "" ? "" : String(n).replace(".", ","));
const claveDe = (liq, emp) => `${liq}:${emp}`;

function Movimiento({ op, opciones, onHecho }) {
  const toast = useToast();
  const s = op.sugerencia;
  const [abierto, setAbierto] = useState(false);
  const [partes, setPartes] = useState(() => [{ clave: s ? claveDe(s.liq, s.emp) : "", importe: textoNumero(s ? s.importe : importeDe(op)) }]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const total = importeDe(op);
  const repartido = Math.round(partes.reduce((a, p) => a + (numeroSueldo(p.importe) || 0), 0) * 100) / 100;
  const queda = Math.round((total - repartido) * 100) / 100;

  async function ligar(lista) {
    setGuardando(true);
    setError(null);
    try {
      await postLigar({
        accion: "ligar", op_id: op.id,
        partes: lista.map((p) => { const [liq, emp] = p.clave.split(":"); return { liq: Number(liq), empleado_id: emp, importe: p.importe }; }),
      });
      toast.success("Pago ligado al sueldo");
      onHecho();
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }
  const cambiar = (i, campo, valor) => setPartes((xs) => xs.map((p, j) => (j === i ? { ...p, [campo]: valor } : p)));

  return (
    <li className="flex flex-col gap-1 p-2 rounded-lg border border-gypi-border bg-gypi-surface">
      <div className="flex flex-wrap items-baseline gap-2 text-[13px]">
        <span className="font-mono text-[12px] text-gypi-dim">{fechaCorta(op.fecha)}</span>
        <span className="flex-1 min-w-0 truncate">{op.entidad || "Sin nombre"}{op.descripcion ? ` · ${op.descripcion}` : ""}</span>
        <span className="font-mono font-semibold">{plata(total)}</span>
      </div>
      {!abierto && (
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          {s ? (
            <span className="flex-1 min-w-0">
              ¿Es de <b>{s.nombre}</b> ({s.periodo}){s.importe < total ? ` por ${plata(s.importe)}` : ""}?
              <span className="text-gypi-dim"> {s.por === "nombre" ? "Lo dice el texto." : "Es justo lo que le faltaba cobrar."}</span>
            </span>
          ) : <span className="flex-1 min-w-0 text-gypi-dim">No encontré de quién es: elegilo vos.</span>}
          {s && s.importe >= total - 0.01 && (
            <button type="button" className="g-btn g-btn-primary min-h-[44px]" disabled={guardando} onClick={() => ligar([{ clave: claveDe(s.liq, s.emp), importe: s.importe }])}>✓ Sí, ligar</button>
          )}
          <button type="button" className="g-btn g-btn-secondary min-h-[44px]" disabled={guardando} onClick={() => setAbierto(true)}>{s ? "Elegir otro" : "Elegir"}</button>
        </div>
      )}
      {abierto && (
        <div className="flex flex-col gap-2">
          {partes.map((p, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-[220px]">
                <SelectBuscable className="g-input w-full" aria-label={`Empleado ${i + 1}`} value={p.clave} onChange={(e) => cambiar(i, "clave", e.target.value)}>
                  <option value="">Elegí empleado y liquidación…</option>
                  {opciones.map((f) => <option key={claveDe(f.liq, f.emp)} value={claveDe(f.liq, f.emp)}>{f.nombre} · {f.periodo} · le falta {plata(f.falta)}</option>)}
                </SelectBuscable>
              </div>
              <input className="g-input w-[130px] text-right font-mono" inputMode="decimal" aria-label={`Importe ${i + 1}`} value={p.importe} onChange={(e) => cambiar(i, "importe", e.target.value)} />
              {partes.length > 1 && (
                <button type="button" className="g-btn g-btn-secondary min-h-[44px]" aria-label={`Sacar el empleado ${i + 1}`} onClick={() => setPartes((xs) => xs.filter((_, j) => j !== i))}>✕</button>
              )}
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <button type="button" className="g-btn g-btn-secondary min-h-[44px]" onClick={() => setPartes((xs) => [...xs, { clave: "", importe: queda > 0 ? textoNumero(queda) : "" }])}>＋ Otro empleado</button>
            <span className={`flex-1 ${Math.abs(queda) < 0.01 ? "text-gypi-green" : "text-gypi-amber-ink"}`}>
              {Math.abs(queda) < 0.01 ? "✓ Repartido completo" : queda > 0 ? `Falta repartir ${plata(queda)}` : `Te pasaste ${plata(-queda)}`}
            </span>
            <button type="button" className="g-btn g-btn-secondary min-h-[44px]" disabled={guardando} onClick={() => setAbierto(false)}>Cancelar</button>
            <button type="button" className="g-btn g-btn-primary min-h-[44px]" disabled={guardando || partes.some((p) => !p.clave) || Math.abs(queda) >= 0.01} onClick={() => ligar(partes)}>
              {guardando ? "Guardando…" : "Ligar"}
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
    </li>
  );
}

/**
 * @param {{ datos: object, onHecho: Function }} props
 */
export default function SueldosSinLigar({ datos, onHecho }) {
  const lista = datos.sin_ligar || [];
  const [abierta, setAbierta] = useState(false);
  const opciones = useMemo(
    () => faltantes({ liquidaciones: datos.liquidaciones || [], conceptos: datos.conceptos || [], ops: datos.pagos || [] })
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || (a.fecha < b.fecha ? 1 : -1)),
    [datos.liquidaciones, datos.conceptos, datos.pagos],
  );
  if (!lista.length) return null;
  return (
    <section className="mb-3 p-3 rounded-lg border border-gypi-amber bg-gypi-surface" data-testid="sueldos-sin-ligar">
      <button type="button" className="w-full flex items-center gap-2 text-left text-[14px] font-semibold text-gypi-text bg-transparent border-0 p-0 min-h-[44px] cursor-pointer" aria-expanded={abierta} onClick={() => setAbierta((x) => !x)}>
        <span className="flex-1">🔗 Pagos a empleados sin ligar ({lista.length})</span>
        <span aria-hidden="true">{abierta ? "▲" : "▼"}</span>
      </button>
      {!abierta && <p className="m-0 text-[13px] text-gypi-dim">Sueldos pagados desde Mi caja, el banco o un asiento que todavía no dicen de qué empleado son. Ligalos y la liquidación deja de mostrarlos “a pagar”.</p>}
      {abierta && datos.falta_264 && <p role="alert" className="m-0 mb-2 text-[13px] text-gypi-amber-ink">⚠ Para ligarlos falta correr la migración 264 en Supabase.</p>}
      {abierta && (
        <ul className="list-none m-0 mt-2 p-0 flex flex-col gap-2" aria-label="Pagos sin ligar">
          {lista.map((op) => <Movimiento key={op.id} op={op} opciones={opciones} onHecho={onHecho} />)}
        </ul>
      )}
    </section>
  );
}
