'use client';
// app/components/FinanzasEquilibrio.jsx — Budget 2027, parte 4 (13/12): el
// tablero "Equilibrio y márgenes" del Estado de Resultados. Margen de
// contribución, costos fijos, punto de equilibrio por mes y por semana,
// margen de seguridad, rentabilidad sobre precio (antes y después de
// ganancias) y el bono por tramos (14/12, configurables), real contra
// presupuesto.
// Cálculos en app/lib/finanzasEquilibrio.js; la marca Variable/Fijo, en
// ⚙ Variable / Fijo.
// 14/12 (rediseño, pedido de Tadeo): arriba, tarjetas con los 5 números que
// importan (entregas, margen, equilibrio, rentabilidad y bono) con el
// presupuesto y la diferencia; la fórmula del equilibrio a la vista; un
// gráfico de entregas contra equilibrio por mes; los tramos del bono; y el
// detalle (todos los indicadores y mes por mes) en secciones que se abren.
// 14/12 (pedido de Tadeo): el bono se decide mes por mes. La tabla "Bono mes
// por mes" muestra cada mes con su rentabilidad, el tramo que alcanzó, su
// bono y cuánto le faltó para el próximo; el bono del lapso es la suma.
// 14/12: simulador del mes (FinanzasSimulador.jsx) debajo del gráfico.
import { equilibrio, partidasPresupuesto, partidasReales } from "../lib/finanzasEquilibrio";
import { tramosBono } from "../lib/finanzasBonos";
import { nombreMes } from "../lib/finanzasResultados";
import { hoyAr } from "../lib/finanzasOperaciones";
import FinanzasSimulador from "./FinanzasSimulador";
import TablaPc from "./TablaPc";

const miles = (n) => (n == null ? "—" : Math.round(Number(n) || 0).toLocaleString("es-AR"));
/** 14/12 (rediseño): en las tarjetas, en millones ("4.120 M") si es grande. */
const corto = (n) => {
  if (n == null) return "—";
  const v = Number(n) || 0;
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toLocaleString("es-AR", { maximumFractionDigits: Math.abs(v) >= 1e8 ? 0 : 1 })} M`;
  return miles(v);
};
const pct = (n) => (n == null ? "—" : `${String(n).replace(".", ",")} %`);

/** Verde si el real es mejor que el presupuesto; mas = true si "más" es mejor. */
function colorComparado(real, ppto, mas) {
  if (real == null || ppto == null || Math.abs(real - ppto) < 0.005) return "";
  return (real > ppto) === mas ? "text-gypi-green-ink" : "text-gypi-red";
}

const FILAS = [
  { k: "entregas", nombre: "Entregas netas", f: miles, mas: true },
  { k: "variables", nombre: "Costos variables", f: miles, mas: false },
  { k: "variables_pct", nombre: "  % sobre entregas", f: pct, mas: false, sub: true },
  { k: "mc", nombre: "Margen de contribución", f: miles, mas: true, fuerte: true },
  { k: "mc_pct", nombre: "  % sobre entregas", f: pct, mas: true, sub: true },
  { k: "fijos", nombre: "Costos fijos (netos de otros ingresos)", f: miles, mas: false },
  { k: "pe", nombre: "Punto de equilibrio del lapso", f: miles, mas: false, fuerte: true },
  { k: "pe_mes", nombre: "  por mes", f: miles, mas: false, sub: true },
  { k: "pe_semana", nombre: "  por semana", f: miles, mas: false, sub: true },
  { k: "margen_seguridad", nombre: "Margen de seguridad", f: pct, mas: true },
  { k: "rai", nombre: "Resultado antes de ganancias", f: miles, mas: true },
  { k: "rentabilidad", nombre: "Rentabilidad sobre precio (antes de ganancias)", f: pct, mas: true, fuerte: true },
  { k: "ganancias", nombre: "Impuesto a las ganancias", f: miles, mas: false },
  { k: "rentabilidad_neta", nombre: "Rentabilidad sobre precio (neta)", f: pct, mas: true, fuerte: true },
];

export default function FinanzasEquilibrio({ datos, renglonesPpto = null, errorPpto = null, onConfigBonos = null }) {
  const n = datos.meses.length;
  const marcas = datos.config?.comportamiento || {};
  const tramos = tramosBono(datos.config?.bonos);
  const real = equilibrio(partidasReales(datos), n, marcas, tramos);
  // renglonesPpto ya viene con lo de la división (presupuestoDeDivision)
  const ppto = renglonesPpto ? equilibrio(partidasPresupuesto(datos.meses, renglonesPpto), n, marcas, tramos) : null;
  const conPpto = !!ppto?.hay;
  const entregasMes = n ? real.total.entregas / n : 0;
  const t = real.total;
  const tp = conPpto ? ppto.total : null;

  return (
    <section aria-label="Equilibrio y márgenes" className="mb-4 flex flex-col gap-4 text-[13px] text-gypi-text">
      {errorPpto && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {errorPpto}</p>}
      {renglonesPpto && !conPpto && <p className="m-0 text-[13px] text-gypi-amber-ink">⚠ No hay presupuesto cargado para estos meses: se ve solo el real. Cargalo en 📥 Presupuesto.</p>}

      <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(190px,1fr))]" role="list" aria-label="Resumen del lapso">
        <Tarjeta titulo="Entregas netas" valor={corto(t.entregas)} sub={`${corto(entregasMes)} por mes`} ppto={tp && corto(tp.entregas)} delta={tp && deltaPct(t.entregas, tp.entregas)} mas />
        <Tarjeta titulo="Margen de contribución" valor={pct(t.mc_pct)} sub={`${corto(t.mc)} en el lapso`} ppto={tp && pct(tp.mc_pct)} delta={tp && deltaPuntos(t.mc_pct, tp.mc_pct)} mas />
        <Tarjeta titulo="Punto de equilibrio" valor={`${corto(t.pe_mes)} / mes`} sub={t.pe_semana == null ? "sin margen positivo" : `${corto(t.pe_semana)} por semana`} ppto={tp && `${corto(tp.pe_mes)} / mes`} delta={tp && deltaPct(t.pe_mes, tp.pe_mes)} mas={false} />
        <Tarjeta titulo="Rentabilidad sobre precio" valor={pct(t.rentabilidad)} sub={`neta ${pct(t.rentabilidad_neta)} (después de ganancias)`} ppto={tp && pct(tp.rentabilidad)} delta={tp && deltaPuntos(t.rentabilidad, tp.rentabilidad)} mas />
        <Tarjeta titulo="Bono del lapso" valor={t.bono_meses ? corto(t.bono_monto) : "Sin bono"} sub={`${t.bono_meses} de ${n} ${n === 1 ? "mes" : "meses"} con bono (se decide mes por mes)`} ppto={tp && (tp.bono_meses ? `${corto(tp.bono_monto)} (${tp.bono_meses} de ${n})` : "sin bono")} delta={tp && tp.bono_monto > 0 ? deltaPct(t.bono_monto, tp.bono_monto) : null} mas />
      </div>

      <div className="rounded-lg border border-gypi-border bg-gypi-surface px-3 py-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="font-semibold">Cómo sale el equilibrio:</span>
        <span>costos fijos <b className="font-mono">{corto(t.fijos)}</b> ÷ margen de contribución <b className="font-mono">{pct(t.mc_pct)}</b> = <b className="font-mono">{corto(t.pe)}</b> en el lapso.</span>
        <span className="text-gypi-dim">Entregando eso, el margen paga justo los fijos y el resultado da cero. Margen de seguridad: <b>{pct(t.margen_seguridad)}</b> (cuánto pueden bajar las entregas antes de perder).</span>
      </div>

      <GraficoEquilibrio meses={datos.meses} real={real.meses} ppto={conPpto ? ppto.meses : null} />

      <FinanzasSimulador real={real} meses={datos.meses} enCurso={hoyAr().slice(0, 7)} tramos={tramos} division={datos.division || ""} ponderador={datos.config?.ponderador || {}} marcas={marcas} excluidas={datos.config?.excluidas} />

      <section aria-label="Bono por tramos" data-pdf-bloque="" className="rounded-lg border border-gypi-border p-3 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="m-0 text-[15px] font-bold">Bono por tramos</h3>
          {onConfigBonos && <button type="button" className="g-btn g-btn-secondary" onClick={onConfigBonos}>⚙ Tramos del bono</button>}
        </div>
        <p className="m-0 text-[13px]">
          El bono se decide <b>mes por mes</b> con la <b>rentabilidad neta</b> (después del impuesto a las ganancias): cada mes tiene que llegar al tramo por sí solo, sin importar los otros meses. {t.bono_meses ? <>Con lo real, <b>{t.bono_meses} de {n} {n === 1 ? "mes" : "meses"}</b> dieron bono, en total <b>{miles(t.bono_monto)}</b>.</> : <b>Con lo real, ningún mes alcanzó un tramo.</b>}
          {conPpto && <span className="text-gypi-dim"> Presupuesto: {tp.bono_meses ? `${miles(tp.bono_monto)} en ${tp.bono_meses} de ${n}` : "sin bono"}.</span>}
        </p>
        <BonoMesPorMes meses={datos.meses} real={real} ppto={conPpto ? ppto : null} />
        <details>
          <summary className="cursor-pointer text-[13px] font-semibold">Los tramos: cuánto hay que entregar en un mes promedio del lapso</summary>
          <div className="mt-2 overflow-x-auto border border-gypi-border rounded-lg">
            <table className="w-full border-collapse" aria-label="Tramos del bono">
              <thead>
                <tr className="bg-gypi-surface">
                  <th className="text-left px-2 py-1.5">Tramo</th>
                  <th className="text-right px-2 py-1.5">Bono</th>
                  <th className="text-right px-2 py-1.5">Entregas por mes</th>
                  <th className="text-right px-2 py-1.5">Bono por mes</th>
                  <th className="text-right px-2 py-1.5">Meses que llegaron</th>
                  {conPpto && <th className="text-right px-2 py-1.5">Entregas por mes (ppto.)</th>}
                </tr>
              </thead>
              <tbody>
                {t.tramos.map((x, k) => {
                  const p = tp?.tramos[k];
                  return (
                    <tr key={x.rentabilidad} className="border-t border-gypi-border">
                      <td className="px-2 py-1 whitespace-nowrap">desde {pct(x.rentabilidad)}</td>
                      <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{pct(x.bono)}</td>
                      <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{x.entregas_mes == null ? "no se llega" : miles(x.entregas_mes)}</td>
                      <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{x.bono_mes == null ? "—" : miles(x.bono_mes)}</td>
                      <td className={`px-2 py-1 text-right font-mono whitespace-nowrap ${x.meses_alcanzado ? "text-gypi-green-ink" : ""}`}>{x.meses_alcanzado} de {n}</td>
                      {conPpto && <td className="px-2 py-1 text-right font-mono whitespace-nowrap text-gypi-dim">{p?.entregas_mes == null ? "no se llega" : miles(p.entregas_mes)}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="m-0 mt-1 text-[12px] text-gypi-dim">Con los fijos, el margen y la tasa de ganancias promedio del lapso. Entregas necesarias = fijos ÷ (% de margen − % del tramo ÷ (1 − tasa de ganancias)).{t.tramos.some((x) => x.entregas == null) ? ` "No se llega": con un margen de ${pct(t.mc_pct)} ninguna cantidad de entregas alcanza para ese tramo.` : ""}</p>
        </details>
      </section>

      <details className="rounded-lg border border-gypi-border" open data-pdf-bloque="">
        <summary className="cursor-pointer px-3 py-2 font-bold text-[14px]">Todos los indicadores del lapso</summary>
        <div className="overflow-x-auto border-t border-gypi-border">
          <table className="w-full border-collapse" aria-label="Indicadores del lapso">
            <thead>
              <tr className="bg-gypi-surface">
                <th className="text-left px-2 py-1.5">Indicador</th>
                <th className="text-right px-2 py-1.5">Real</th>
                {conPpto && <th className="text-right px-2 py-1.5">Presupuesto</th>}
                {conPpto && <th className="text-right px-2 py-1.5">Diferencia</th>}
              </tr>
            </thead>
            <tbody>
              {FILAS.map((fila) => (
                <tr key={fila.k} className={`border-t border-gypi-border ${fila.fuerte ? "font-semibold" : ""}`}>
                  <td className={`px-2 py-1 ${fila.sub ? "pl-6 text-gypi-dim" : ""}`}>{fila.nombre.trim()}</td>
                  <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{fila.f(t[fila.k])}</td>
                  {conPpto && <td className="px-2 py-1 text-right font-mono whitespace-nowrap text-gypi-dim">{fila.f(tp[fila.k])}</td>}
                  {conPpto && <td className={`px-2 py-1 text-right font-mono whitespace-nowrap ${colorComparado(t[fila.k], tp[fila.k], fila.mas)}`}>{diferencia(t[fila.k], tp[fila.k], fila.f === pct)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <details className="rounded-lg border border-gypi-border" open data-pdf-bloque="">
        <summary className="cursor-pointer px-3 py-2 font-bold text-[14px]">Mes por mes (cada mes con sus números)</summary>
        <TablaPc titulo="Equilibrio mes por mes" className="border-t border-gypi-border">
          <table className="w-full border-collapse" aria-label="Equilibrio mes por mes">
            <thead>
              <tr className="bg-gypi-surface">
                <th className="text-left px-2 py-1.5">Mes</th>
                <th className="text-right px-2 py-1.5">Entregas</th>
                <th className="text-right px-2 py-1.5">Margen contrib.</th>
                <th className="text-right px-2 py-1.5">Fijos</th>
                <th className="text-right px-2 py-1.5">Resultado</th>
                <th className="text-right px-2 py-1.5">Equilibrio</th>
                <th className="text-right px-2 py-1.5">Por semana</th>
                <th className="text-right px-2 py-1.5">Arriba / abajo</th>
                <th className="text-right px-2 py-1.5">% margen</th>
                <th className="text-right px-2 py-1.5">Rentab.</th>
                {conPpto && <th className="text-right px-2 py-1.5">Entregas ppto.</th>}
                {conPpto && <th className="text-right px-2 py-1.5">Equilibrio ppto.</th>}
              </tr>
            </thead>
            <tbody>
              {real.meses.map((m, i) => {
                const dif = m.pe == null ? null : m.entregas - m.pe;
                return (
                  <tr key={datos.meses[i]} className="border-t border-gypi-border">
                    <td className="px-2 py-1 whitespace-nowrap">{nombreMes(datos.meses[i])}</td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(m.entregas)}</td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(m.mc)}</td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(m.fijos)}</td>
                    <td className={`px-2 py-1 text-right font-mono whitespace-nowrap ${m.rai >= 0 ? "text-gypi-green-ink" : "text-gypi-red"}`}>{miles(m.rai)}</td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(m.pe)}</td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(m.pe_semana)}</td>
                    <td className={`px-2 py-1 text-right font-mono whitespace-nowrap ${dif == null ? "" : dif >= 0 ? "text-gypi-green-ink" : "text-gypi-red"}`}>{dif == null ? "—" : `${dif > 0 ? "+" : ""}${miles(dif)}`}</td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{pct(m.mc_pct)}</td>
                    <td className={`px-2 py-1 text-right font-mono whitespace-nowrap ${m.rentabilidad == null ? "" : m.rentabilidad >= 0 ? "text-gypi-green-ink" : "text-gypi-red"}`}>{pct(m.rentabilidad)}</td>
                    {conPpto && <td className="px-2 py-1 text-right font-mono whitespace-nowrap text-gypi-dim">{miles(ppto.meses[i].entregas)}</td>}
                    {conPpto && <td className="px-2 py-1 text-right font-mono whitespace-nowrap text-gypi-dim">{miles(ppto.meses[i].pe)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TablaPc>
        <p className="m-0 px-3 py-2 text-[12px] text-gypi-dim">"—" en equilibrio: ese mes no hubo entregas o el margen de contribución fue negativo. Por semana = por mes × 12 ÷ 52.</p>
      </details>
    </section>
  );
}

/**
 * 14/12: el bono mes por mes. Cada mes con su rentabilidad, el tramo que
 * alcanzó, el bono y el próximo tramo (entregas que hacían falta ese mes con
 * sus propios fijos y margen, y cuánto faltó). El mes en curso es parcial.
 */
function BonoMesPorMes({ meses, real, ppto }) {
  const enCurso = hoyAr().slice(0, 7);
  const t = real.total;
  return (
    <div className="overflow-x-auto border border-gypi-border rounded-lg">
      <table className="w-full border-collapse" aria-label="Bono mes por mes">
        <thead>
          <tr className="bg-gypi-surface">
            <th className="text-left px-2 py-1.5">Mes</th>
            <th className="text-right px-2 py-1.5">Entregas</th>
            <th className="text-right px-2 py-1.5">Rentab. neta</th>
            <th className="text-left px-2 py-1.5">Tramo alcanzado</th>
            <th className="text-right px-2 py-1.5">Bono</th>
            <th className="text-left px-2 py-1.5">Próximo tramo</th>
            <th className="text-right px-2 py-1.5">Le faltó entregar</th>
            {ppto && <th className="text-right px-2 py-1.5">Rentab. neta ppto.</th>}
            {ppto && <th className="text-right px-2 py-1.5">Bono ppto.</th>}
          </tr>
        </thead>
        <tbody>
          {real.meses.map((m, i) => {
            const p = ppto?.meses[i];
            const curso = meses[i] === enCurso;
            const sig = m.siguiente;
            return (
              <tr key={meses[i]} className={`border-t border-gypi-border ${m.bono_tramo != null ? "bg-gypi-surface" : ""}`}>
                <td className="px-2 py-1 whitespace-nowrap">{nombreMes(meses[i])}{curso && <span className="ml-1 text-[12px] text-gypi-dim">(en curso)</span>}</td>
                <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(m.entregas)}</td>
                <td className={`px-2 py-1 text-right font-mono whitespace-nowrap ${m.rentabilidad_neta == null ? "" : m.rentabilidad_neta >= 0 ? "text-gypi-green-ink" : "text-gypi-red"}`}>{pct(m.rentabilidad_neta)}</td>
                <td className="px-2 py-1 whitespace-nowrap">{m.bono_tramo == null ? <span className="text-gypi-dim">ninguno</span> : <b>✓ desde {pct(m.bono_tramo)}</b>}</td>
                <td className="px-2 py-1 text-right font-mono whitespace-nowrap font-semibold">{m.bono_tramo == null ? "—" : `${miles(m.bono_monto)} (${pct(m.bono_pct)})`}</td>
                <td className="px-2 py-1 whitespace-nowrap">{sig ? `desde ${pct(sig.rentabilidad)} (${pct(sig.bono)})` : <span className="text-gypi-green-ink">el más alto ✓</span>}</td>
                <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{!sig ? "—" : sig.entregas == null ? "no se llega" : <span title={`Hacía falta entregar ${miles(sig.entregas)} ese mes`}>{miles(sig.falta)}</span>}</td>
                {ppto && <td className="px-2 py-1 text-right font-mono whitespace-nowrap text-gypi-dim">{pct(p?.rentabilidad_neta)}</td>}
                {ppto && <td className="px-2 py-1 text-right font-mono whitespace-nowrap text-gypi-dim">{p?.bono_tramo == null ? "—" : miles(p.bono_monto)}</td>}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-gypi-border font-semibold">
            <td className="px-2 py-1">Total del lapso</td>
            <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(t.entregas)}</td>
            <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{pct(t.rentabilidad_neta)}</td>
            <td className="px-2 py-1 whitespace-nowrap">{t.bono_meses} de {real.meses.length} con bono</td>
            <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(t.bono_monto)}</td>
            <td className="px-2 py-1" />
            <td className="px-2 py-1" />
            {ppto && <td className="px-2 py-1 text-right font-mono whitespace-nowrap text-gypi-dim">{pct(ppto.total.rentabilidad_neta)}</td>}
            {ppto && <td className="px-2 py-1 text-right font-mono whitespace-nowrap text-gypi-dim">{miles(ppto.total.bono_monto)}</td>}
          </tr>
        </tfoot>
      </table>
      <p className="m-0 px-3 py-2 text-[12px] text-gypi-dim">"Le faltó entregar": cuánto más tendría que haber entregado ese mes, con sus propios costos fijos y su margen, para llegar al próximo tramo. El mes en curso todavía no terminó: su bono es provisorio.</p>
    </div>
  );
}

/** Diferencia real − presupuesto: en puntos si son %, en pesos si no. */
function diferencia(real, ppto, esPct) {
  if (real == null || ppto == null) return "—";
  const d = real - ppto;
  if (esPct) return `${d > 0 ? "+" : ""}${String(Math.round(d * 10) / 10).replace(".", ",")} pts`;
  return `${d > 0 ? "+" : ""}${miles(d)}`;
}
const deltaPct = (real, ppto) => (real == null || ppto == null || Math.abs(ppto) < 0.5 ? null : { v: Math.round(((real - ppto) / Math.abs(ppto)) * 1000) / 10, unidad: "%" });
const deltaPuntos = (real, ppto) => (real == null || ppto == null ? null : { v: Math.round((real - ppto) * 10) / 10, unidad: " pts" });

/** Una tarjeta del resumen: el número grande, una aclaración y el presupuesto con la diferencia. */
function Tarjeta({ titulo, valor, sub, ppto = null, delta = null, mas = true }) {
  const bien = delta && delta.v !== 0 ? (delta.v > 0) === mas : null;
  return (
    <div role="listitem" className="rounded-lg border border-gypi-border bg-gypi-surface px-3 py-2.5 flex flex-col gap-0.5">
      <span className="text-[12px] font-semibold uppercase tracking-wide text-gypi-dim">{titulo}</span>
      <span className="text-[22px] font-bold leading-tight">{valor}</span>
      <span className="text-[12px] text-gypi-dim">{sub}</span>
      {ppto != null && (
        <span className="text-[12px] mt-1 flex flex-wrap items-center gap-1.5">
          <span className="text-gypi-dim">Ppto. {ppto}</span>
          {delta && <span className={`font-semibold ${bien == null ? "text-gypi-dim" : bien ? "text-gypi-green-ink" : "text-gypi-red"}`}>{bien == null ? "=" : bien ? "▲" : "▼"} {delta.v > 0 ? "+" : ""}{String(delta.v).replace(".", ",")}{delta.unidad}</span>}
        </span>
      )}
    </div>
  );
}

/**
 * Entregas de cada mes (barras) contra su punto de equilibrio (raya): la
 * barra que pasa la raya es un mes con ganancia. 14/12 (pedido de Tadeo):
 * con presupuesto, al lado de cada barra real va la del presupuesto (gris claro)
 * con su propia raya de equilibrio, para ver real contra presupuestado.
 * Tooltip con los números; la tabla "Mes por mes" tiene lo mismo para leer.
 */
function GraficoEquilibrio({ meses, real, ppto = null }) {
  // El mes en curso todavía no terminó: no se marca arriba/abajo
  const enCurso = hoyAr().slice(0, 7);
  const todos = [...real, ...(ppto || [])];
  const tope = Math.max(1, ...todos.map((m) => Math.max(m.entregas || 0, m.pe || 0)));
  const alto = 160;
  // Sin presupuesto, una barra ancha; con presupuesto, dos lado a lado
  const barras = ppto
    ? [{ datos: real, x: 12, ancho: 36, clase: "fill-gypi-cyan", raya: "stroke-gypi-text", tipo: "real" }, { datos: ppto, x: 52, ancho: 36, clase: "fill-gypi-border", raya: "stroke-gypi-text", tipo: "ppto." }]
    : [{ datos: real, x: 22, ancho: 56, clase: "fill-gypi-cyan", raya: "stroke-gypi-text", tipo: "real" }];
  const desvio = (i) => {
    const p = ppto?.[i]?.entregas;
    return p == null || Math.abs(p) < 0.5 ? null : Math.round(((real[i].entregas - p) / Math.abs(p)) * 100);
  };
  return (
    <figure className="m-0 rounded-lg border border-gypi-border p-3" aria-label="Entregas contra punto de equilibrio">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <span className="text-[15px] font-bold">Entregas contra punto de equilibrio, por mes{ppto ? ": real y presupuesto" : ""}</span>
        <span className="flex flex-wrap items-center gap-3 text-[12px] text-gypi-dim">
          <span className="flex items-center gap-1"><span className="inline-block w-3 h-3 rounded-sm bg-gypi-cyan" aria-hidden="true" />Entregas reales</span>
          <span className="flex items-center gap-1"><span className="inline-block w-4 border-t-2 border-dashed border-gypi-text" aria-hidden="true" />Equilibrio real</span>
          {ppto && <span className="flex items-center gap-1"><span className="inline-block w-3 h-3 rounded-sm bg-gypi-border" aria-hidden="true" />Entregas presupuestadas</span>}
          {ppto && <span className="flex items-center gap-1"><span className="inline-block w-4 border-t-2 border-dotted border-gypi-text" aria-hidden="true" />Equilibrio presupuestado</span>}
        </span>
      </figcaption>
      <svg className="block w-full h-[160px] border-b border-gypi-border" viewBox={`0 0 ${real.length * 100} ${alto}`} preserveAspectRatio="none" role="img" aria-label={ppto ? "Barras de entregas reales y presupuestadas por mes, cada una con la raya de su punto de equilibrio" : "Barras de entregas por mes con la raya del punto de equilibrio"}>
        {real.map((_, i) => (
          <g key={meses[i]}>
            <title>{`${nombreMes(meses[i])}: entregas ${miles(real[i].entregas)} · equilibrio ${miles(real[i].pe)}${ppto ? ` | presupuesto: entregas ${miles(ppto[i].entregas)} · equilibrio ${miles(ppto[i].pe)}` : ""}`}</title>
            {barras.map((b) => {
              const m = b.datos[i];
              const h = Math.max(0, (m.entregas || 0) / tope) * alto;
              const pe = m.pe == null ? null : alto - (m.pe / tope) * alto;
              return (
                <g key={b.tipo}>
                  <rect x={i * 100 + b.x} y={alto - h} width={b.ancho} height={h} rx={3} className={b.clase} />
                  {pe != null && <line x1={i * 100 + b.x - 4} x2={i * 100 + b.x + b.ancho + 4} y1={pe} y2={pe} className={b.raya} strokeWidth={2} strokeDasharray={b.tipo === "real" ? "6 4" : "2 3"} vectorEffect="non-scaling-stroke" />}
                </g>
              );
            })}
          </g>
        ))}
      </svg>
      <div className="flex gap-1.5 mt-1">
        {real.map((m, i) => {
          const d = desvio(i);
          return (
            <span key={meses[i]} className="flex-1 text-center text-[12px] text-gypi-dim whitespace-nowrap overflow-hidden">
              {nombreMes(meses[i]).split(" ")[0]}
              {meses[i] === enCurso
                ? <span className="block font-semibold">en curso</span>
                : <span className={`block font-semibold ${m.pe == null ? "" : m.entregas >= m.pe ? "text-gypi-green-ink" : "text-gypi-red"}`}>{m.pe == null ? "—" : m.entregas >= m.pe ? "▲" : "▼"}</span>}
              {d != null && <span className={`block ${d >= 0 ? "text-gypi-green-ink" : "text-gypi-red"}`} title="Entregas reales contra presupuestadas">{d > 0 ? "+" : ""}{d} %</span>}
            </span>
          );
        })}
      </div>
      {ppto && <p className="m-0 mt-1 text-[12px] text-gypi-dim">▲ / ▼: si las entregas reales pasaron su equilibrio real. El % de abajo: cuánto se entregó de más o de menos contra lo presupuestado. Pasá el mouse por un mes para ver los números.</p>}
    </figure>
  );
}
