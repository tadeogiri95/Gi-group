'use client';
// app/components/FinanzasArqueo.jsx — K4 (22/12): 🧮 Contar la caja (reglas en
// app/lib/finanzasArqueo.js). En 💰 Tesorería, con una caja elegida: cuándo se
// contó por última vez y el botón para contar los billetes y comparar.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { conOpId, olvidarOp } from "../lib/operacionUnica";
import { numero, plata } from "../lib/finanzasOperaciones";
import { BILLETES, diferenciaArqueo, sumarConteo } from "../lib/finanzasArqueo";
import { Modal } from "./ui";

const fechaCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");

/** "✓ Coincide", "Sobran $ 500" o "Faltan $ 500". */
export function textoDiferencia(dif, moneda) {
  if (!dif) return "✓ Coincide";
  return `${dif > 0 ? "Sobran" : "Faltan"} ${plata(Math.abs(dif), moneda)}`;
}

function ContarCaja({ caja, datos, onCerrar, onGuardado, onSaldo }) {
  const moneda = caja.moneda === "USD" ? "USD" : "ARS";
  const [cantidades, setCantidades] = useState({});
  const [otros, setOtros] = useState("");
  const [ajustar, setAjustar] = useState(false);
  const [tc, setTc] = useState("");
  const [nota, setNota] = useState("");
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const billetes = Object.fromEntries(Object.entries(cantidades).filter(([, n]) => n !== "").map(([v, n]) => [v, Number(n)]));
  const conteo = sumarConteo({ billetes, otros: numero(otros) }, moneda);
  // Una caja vacía también se cuenta: alcanza con poner un 0
  const empezo = Object.values(cantidades).some((n) => n !== "") || otros.trim() !== "";
  const dif = diferenciaArqueo(conteo.total, datos.saldo);
  const conAjuste = ajustar && dif !== 0;

  async function guardar() {
    setError(null);
    setGuardando(true);
    try {
      const pedido = conOpId("arqueo", {
        cuenta: caja.cuenta, billetes: conteo.billetes, otros: conteo.otros, saldo_visto: datos.saldo, nota,
        ajustar: conAjuste, tipo_cambio: conAjuste && moneda === "USD" ? numero(tc) : null,
      });
      const res = await apiFetch("/api/finanzas/arqueo", { method: "POST", body: JSON.stringify(pedido) });
      const d = await res.json().catch(() => ({}));
      if (res.status === 409 && Number.isFinite(d.saldo)) onSaldo(d.saldo);
      if (!res.ok) throw new Error(d.error || "No se pudo guardar");
      olvidarOp("arqueo");
      onGuardado(conAjuste);
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }

  return (
    <Modal open onClose={onCerrar} title={`Contar ${caja.nombre}`} maxWidth={480}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0">Poné cuántos billetes hay de cada uno. Gypi suma y compara.</p>
        <ul className="list-none m-0 p-0 flex flex-col gap-1.5" aria-label="Billetes">
          {BILLETES[moneda].map((v) => (
            <li key={v} className="flex items-center gap-2">
              <span className="w-[90px] font-mono font-semibold">{moneda === "USD" ? "USD" : "$"} {v.toLocaleString("es-AR")}</span>
              <input className="g-input w-[90px] text-right font-mono" inputMode="numeric" placeholder="0" aria-label={`Billetes de ${v}`} value={cantidades[v] ?? ""}
                onChange={(e) => { const n = e.target.value.replace(/\D/g, "").slice(0, 6); setCantidades((x) => ({ ...x, [v]: n })); }} />
              <span className="flex-1 text-right font-mono text-gypi-dim">{plata((billetes[v] || 0) * v, moneda)}</span>
            </li>
          ))}
          <li className="flex items-center gap-2">
            <span className="flex-1">Monedas y otros</span>
            <input className="g-input w-[140px] text-right font-mono" inputMode="decimal" placeholder="0" aria-label="Monedas y otros" value={otros} onChange={(e) => setOtros(e.target.value)} />
          </li>
        </ul>
        <dl className="m-0 p-2.5 rounded-lg border border-gypi-border flex flex-col gap-1" aria-label="Comparación">
          <div className="flex justify-between"><dt>Contaste</dt><dd className="m-0 font-mono font-semibold">{plata(conteo.total, moneda)}</dd></div>
          <div className="flex justify-between"><dt>Gypi dice</dt><dd className="m-0 font-mono font-semibold">{plata(datos.saldo, moneda)}</dd></div>
          {empezo && (
            <div className="flex justify-between border-t border-gypi-border pt-1 text-[16px] font-bold">
              <dt>Diferencia</dt><dd className={`m-0 ${dif ? "text-gypi-red" : "text-gypi-green-ink"}`}>{textoDiferencia(dif, moneda)}</dd>
            </div>
          )}
        </dl>
        {empezo && dif !== 0 && (
          <>
            {datos.pases.length > 0 && (
              <div className="p-2.5 rounded-lg border border-gypi-amber/40 bg-gypi-amber/10 text-[13px]">
                <p className="m-0 font-semibold">Hay pases sin confirmar que pueden explicarla:</p>
                <ul className="m-0 pl-4">
                  {datos.pases.map((p) => <li key={p.id}>{fechaCorta(p.fecha)}: {p.entra ? "entran" : "salen"} {plata(p.importe, moneda)}</li>)}
                </ul>
              </div>
            )}
            <fieldset className="m-0 p-2.5 rounded-lg border border-gypi-border flex flex-col gap-2">
              <legend className="px-1 font-semibold">¿Qué hago con la diferencia?</legend>
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="radio" name="arqueo-ajuste" className="mt-1" checked={!ajustar} onChange={() => setAjustar(false)} />
                <span><b>Solo anotarla</b><span className="block text-[12px] text-gypi-dim">El saldo no cambia, así buscás qué falta cargar.</span></span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="radio" name="arqueo-ajuste" className="mt-1" checked={ajustar} disabled={!datos.puede_ajustar} onChange={() => setAjustar(true)} />
                <span>
                  <b>Ajustar el saldo a lo que conté</b>
                  <span className="block text-[12px] text-gypi-dim">
                    {datos.puede_ajustar
                      ? `Queda como una ${dif > 0 ? "ganancia" : "pérdida"} en los resultados. Usalo para diferencias chicas que no se pueden explicar.`
                      : "Para esto falta la cuenta \"Faltantes y Sobrantes de Caja\" en el plan de cuentas."}
                  </span>
                </span>
              </label>
              {conAjuste && moneda === "USD" && (
                <label className="flex items-center gap-2">Tipo de cambio
                  <input className="g-input w-[120px]" inputMode="decimal" aria-label="Tipo de cambio" value={tc} onChange={(e) => setTc(e.target.value)} />
                </label>
              )}
            </fieldset>
          </>
        )}
        <label className="flex flex-col gap-1 font-semibold">Nota (opcional)
          <input className="g-input w-full" aria-label="Nota" maxLength={300} value={nota} onChange={(e) => setNota(e.target.value)} />
        </label>
        {(error || (empezo && conteo.errores[0])) && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error || conteo.errores[0]}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={guardando || !empezo || conteo.errores.length > 0} onClick={guardar}>
            {guardando ? "Guardando…" : conAjuste ? "Guardar y ajustar" : "Guardar"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Con una caja elegida: el último arqueo, los anteriores y 🧮 Contar la caja. */
export default function ArqueoCaja({ caja, version = null, onAjuste }) {
  const [datos, setDatos] = useState(null);
  const [contando, setContando] = useState(false);
  const pedir = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/finanzas/arqueo?cuenta=${encodeURIComponent(caja.cuenta)}`);
      const d = await res.json().catch(() => ({}));
      return res.ok && Array.isArray(d.arqueos) ? d : null;
    } catch {
      return null; // Es un control: si no llega, la pantalla sigue igual
    }
  }, [caja.cuenta]);
  useEffect(() => {
    let vivo = true;
    pedir().then((d) => { if (vivo && d) setDatos(d); });
    return () => { vivo = false; };
  }, [pedir, version]);
  if (!datos) return null;
  const [ultimo, ...anteriores] = datos.arqueos;
  const renglon = (a) => `${fechaCorta(a.fecha)}: contaste ${plata(a.contado, a.moneda)}. ${textoDiferencia(a.dif, a.moneda)}${a.ajuste_op ? " (ajustado)" : ""}${a.nota ? ` · ${a.nota}` : ""}`;
  return (
    <section aria-label="Arqueo" className="mb-3 rounded-lg border border-gypi-border p-2 text-[13px] text-gypi-text">
      <div className="flex flex-wrap items-center gap-2">
        <p className="m-0 flex-1 min-w-[200px]">{ultimo ? <><b>Último arqueo</b> {renglon(ultimo)}</> : "Esta caja todavía no se contó nunca."}</p>
        <button type="button" className="g-btn g-btn-primary" onClick={() => setContando(true)}>🧮 Contar la caja</button>
      </div>
      {anteriores.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-gypi-dim">Ver los anteriores ({anteriores.length})</summary>
          <ul className="list-none m-0 mt-1 p-0 flex flex-col gap-0.5">{anteriores.map((a) => <li key={a.id}>{renglon(a)}</li>)}</ul>
        </details>
      )}
      {contando && (
        <ContarCaja caja={caja} datos={datos} onCerrar={() => setContando(false)} onSaldo={(saldo) => setDatos((x) => ({ ...x, saldo }))}
          onGuardado={async (ajusto) => {
            setContando(false);
            const d = await pedir();
            if (d) setDatos(d);
            if (ajusto) onAjuste?.();
          }} />
      )}
    </section>
  );
}
