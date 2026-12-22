'use client';
// app/components/FinanzasSaldoDiario.jsx — T5 (22/12): el saldo de Gypi contra
// el del banco día por día (reglas en app/lib/finanzasSaldoDiario.js).
//   SaldoDiaPorDia: en 📥 Subir extracto, qué día se cortó y por qué
//     movimientos, con "Ver" para corregirlos o anularlos.
//   ControlSaldoBanco: en 💰 Tesorería, con un banco elegido, si lo que hoy
//     dice Gypi sigue igual a los extractos que se subieron.
import { useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { plata } from "../lib/finanzasOperaciones";

const fechaCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");
const igual = (n) => Math.abs(n) < 0.01;
const MAX_DIAS = 60;

/** "Gypi tiene $ 500 de más" / "de menos". */
const deMas = (dif, moneda) => `Gypi tiene ${plata(Math.abs(dif), moneda)} de ${dif > 0 ? "más" : "menos"}`;

function TablaDias({ dias, dice, moneda }) {
  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-gypi-dim">Ver los {dias.length} días</summary>
      <div className="overflow-x-auto max-h-[45vh] overflow-y-auto mt-1">
        <table className="w-full text-[13px] border-collapse" aria-label="Saldo día por día">
          <thead>
            <tr className="text-gypi-dim text-right">
              <th className="font-semibold py-0.5 text-left">Día</th>
              <th className="font-semibold py-0.5 pl-3">Según {dice}</th>
              <th className="font-semibold py-0.5 pl-3">Según Gypi</th>
              <th className="font-semibold py-0.5 pl-3">Diferencia</th>
            </tr>
          </thead>
          <tbody>
            {[...dias].reverse().map((d) => (
              <tr key={d.fecha} className="border-t border-gypi-border text-right font-mono whitespace-nowrap">
                <td className="py-0.5 text-left">{fechaCorta(d.fecha)}</td>
                <td className="py-0.5 pl-3">{plata(d.banco, moneda)}</td>
                <td className="py-0.5 pl-3">{plata(d.gypi, moneda)}</td>
                <td className={`py-0.5 pl-3 ${igual(d.dif) ? "text-gypi-green" : "text-gypi-red"}`}>{igual(d.dif) ? "✓" : plata(d.dif, moneda)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function textoCausa(c, dice) {
  if (c.motivo === "sobra") return `Está en Gypi y no en ${dice}`;
  return `El importe no es el mismo que en ${dice}`;
}

export function SaldoDiaPorDia({ diario, dice = "el banco", moneda = "ARS", onVer }) {
  if (!diario) return null;
  const { anterior, dias, primero } = diario;
  const deAntes = !igual(anterior.dif);
  const mal = deAntes || Boolean(primero);
  const conProblema = dias.map((d) => ({ ...d, causas: d.causas.filter((c) => c.clase === "revisar") })).filter((d) => d.causas.length);
  return (
    <section aria-label="Control del saldo día por día" className={`rounded-lg border p-2 text-[13px] ${mal ? "border-gypi-amber/40 bg-gypi-amber/10" : "border-gypi-border"}`}>
      <p className="m-0 font-semibold">
        📅 Saldo día por día:{" "}
        {!mal && <span className="text-gypi-green">✓ no hay nada para revisar.</span>}
        {deAntes && <span>antes del {fechaCorta(dias[0].fecha)} ya no coincidía: {deMas(anterior.dif, moneda)}.</span>}
        {!deAntes && primero && <span>coincide hasta que llega el {fechaCorta(primero)}.</span>}
      </p>
      {deAntes && <p className="m-0 mt-1">Esa diferencia no nació en estos días. Para encontrar el día, subí un extracto que empiece antes.</p>}
      {conProblema.length > 0 && (
        <>
          <p className="m-0 mt-1">{deAntes ? "Además, en estos días hay" : "Hay"} {diario.revisar === 1 ? "1 movimiento" : `${diario.revisar} movimientos`} para revisar:</p>
          <ul className="list-none m-0 mt-1 p-0 flex flex-col gap-1.5" aria-label="Días que no coinciden">
            {conProblema.slice(0, MAX_DIAS).map((d) => (
              <li key={d.fecha}>
                <b>{fechaCorta(d.fecha)}</b>
                <ul className="list-none m-0 p-0 flex flex-col gap-1">
                  {d.causas.map((c, i) => (
                    <li key={`${c.op?.id}-${i}`} className="flex flex-wrap items-start gap-x-2 gap-y-1">
                      <span className="flex-1 min-w-[200px]">
                        {textoCausa(c, dice)}: {[c.op?.tipo, c.op?.entidad, c.descripcion].filter(Boolean).join(" · ")} (<span className="font-mono">{deMas(c.importe, moneda)}</span>)
                      </span>
                      {c.op && onVer && <button type="button" className="g-btn g-btn-secondary !py-0.5 !px-2 text-[12px]" onClick={() => onVer(c.op)}>✏ Corregir o anular</button>}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          {conProblema.length > MAX_DIAS && <p className="m-0 mt-1 text-gypi-dim">Y {conProblema.length - MAX_DIAS} días más.</p>}
        </>
      )}
      {diario.cargar > 0 && <p className="m-0 mt-1 text-gypi-dim">{diario.cargar === 1 ? "1 movimiento se arregla" : `${diario.cargar} movimientos se arreglan`} al cargar este extracto.</p>}
      {diario.fecha > 0 && <p className="m-0 mt-1 text-gypi-dim">{diario.fecha === 1 ? "1 movimiento tiene" : `${diario.fecha} movimientos tienen`} otro día en Gypi que en {dice}: el saldo no da igual entre un día y el otro, y después se acomoda solo.</p>}
      <TablaDias dias={dias} dice={dice} moneda={moneda} />
    </section>
  );
}

export function ControlSaldoBanco({ cuenta, moneda = "ARS", version = null }) {
  const [control, setControl] = useState(null);
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const res = await apiFetch(`/api/finanzas/banco?saldos=${encodeURIComponent(cuenta)}`);
        const d = await res.json().catch(() => ({}));
        if (vivo && res.ok) setControl(d.control || null);
      } catch {
        // Es un control: si no llega, la pantalla sigue igual
      }
    })();
    return () => { vivo = false; };
  }, [cuenta, version]);
  if (!control) return null;
  const bien = igual(control.dif);
  return (
    <section aria-label="Control con el banco" className={`mb-3 rounded-lg border p-2 text-[13px] text-gypi-text ${bien ? "border-gypi-border" : "border-gypi-red/40 bg-gypi-red/5"}`}>
      {bien
        ? <p className="m-0"><b className="text-gypi-green">✓ El saldo coincide con el banco</b> al {fechaCorta(control.hasta)} ({plata(control.banco, moneda)}).</p>
        : (
          <>
            <p className="m-0"><b className="text-gypi-red">⚠ El saldo no coincide con el banco</b> al {fechaCorta(control.hasta)}: {deMas(control.dif, moneda)}.</p>
            <p className="m-0 mt-1">
              {control.igual_hasta
                ? <>El último día que daba igual fue el <b>{fechaCorta(control.igual_hasta)}</b>. Subí un extracto que incluya los días siguientes y Gypi te muestra qué movimiento es.</>
                : <>Ya no coincidía el {fechaCorta(control.dias[0].fecha)}, el primer día que tengo del banco. Subí un extracto que empiece antes.</>}
            </p>
          </>
        )}
      <TablaDias dias={control.dias} dice="el banco" moneda={moneda} />
    </section>
  );
}
