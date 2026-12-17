'use client';
// app/components/FinanzasResultados.jsx — Finanzas → 📊 Estado de Resultados
// (parte F6a; migración 179; /api/finanzas/resultados; reglas en
// app/lib/finanzasResultados.js).
//
// El estado de resultados devengado, mes por mes, del lapso que elija el
// Dueño con Desde/Hasta (26/11; arranca con los últimos 12 meses), ordenado según NIIF (gastos
// por función): ingresos por entregas, costo de ventas, ganancia bruta,
// comercialización, administración, otros, resultado operativo, financieros,
// impuesto a las ganancias y resultado del período. Cada sección se abre y se
// cierra; el costo de materiales se estima con un % de las entregas mientras
// no haya costo real. Con el ponderador (⚙ Compartidos) se ve cada división:
// lo suyo entero y su % de lo compartido.
// Colores (26/11): lo que suma al resultado en verde y lo que resta en rojo,
// sin signo (los intereses ganados salen en positivo y verde); los
// resultados llevan su signo.
// 13/12 (pedido de Tadeo): al lado de cada mes y del Total, una columna con el
// % que representa cada fila sobre el total de entregas (de ese mes; en el
// Total, de todo el lapso). Se oculta con la casilla "% sobre entregas" y el
// PDF/Excel salen igual que la pantalla.
// 13/12 (Budget, parte 3): ⚙ Variable / Fijo marca cada rubro de costo; al
// lado del nombre del rubro se ve "variable" o "fijo".
// 13/12 (Budget, parte 4): "Equilibrio y márgenes" muestra arriba de la tabla
// el tablero de FinanzasEquilibrio.jsx (real y presupuesto).
// 14/12: "Presupuesto al día" (prendido de entrada) devenga el mes en curso
// según los días que pasaron, y arriba se ve el ritmo del mes (RitmoDelMes).
// Solo el rol Dueño (la pantalla ni aparece para los demás).
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { hoyAr } from "../lib/finanzasOperaciones";
import { nombreMes, claveDivision, efectoDe, importeVisible, mesesHasta, mesesEntre, MESES_MAX } from "../lib/finanzasResultados";
import { textoPctEstimado } from "../lib/finanzasOtClientes";
import ConfigMateriales from "./FinanzasPctMateriales";
import BotonesExportar from "./FinanzasExportar";
import { informeResultados } from "../lib/finanzasInformesSueltos";
import { informePantalla } from "../lib/informePantalla";
import { Chip, Modal, Spinner } from "./ui";
import { useToast } from "./ui/Toast";
import AvisoPlazosSinInteres from "./AvisoPlazosSinInteres";
import FinanzasPresupuesto, { actualizarPresupuesto } from "./FinanzasPresupuesto";
import { presupuestoEnEstado, presupuestoDeDivision, presupuestoAlDia, ritmoDelMes, desvioPct } from "../lib/finanzasPresupuesto";
import ConfigComportamiento from "./FinanzasComportamiento";
import ConfigExcluidas from "./FinanzasExcluidas";
import { presupuestoSinExcluidas } from "../lib/finanzasExcluidas";
import FinanzasEquilibrio from "./FinanzasEquilibrio";
import ConfigBonos from "./FinanzasBonos";
import FinanzasControl from "./FinanzasControl";
import { comportamientoDe, VARIABLE } from "../lib/finanzasComportamiento";
import TablaPc from "./TablaPc";
import NombreOt from "./NombreOt";

const miles = (n) => (n == null ? "" : Math.round(Number(n) || 0).toLocaleString("es-AR"));
const dma = (f) => (/^\d{4}-\d{2}-\d{2}$/.test(String(f || "")) ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");
// 17/12 (pedido de Tadeo): en las listas de abajo cada OT va completa
// (Código · Cliente · Obra · Descripción); los datos vienen en ot_datos.
const otDe = (o) => ({ ot: o?.ot, ...(o?.ot_datos || {}), cliente: o?.ot_datos?.cliente || o?.cliente || "" });
const pct = (n) => (n == null ? "" : `${String(n).replace(".", ",")} %`);

/**
 * 04/12 (materiales por necesidades): los artículos sin precio, con las OT
 * que los usan, y las OT entregadas sin necesidades en el MRP (van con el %).
 */
function FaltantesNecesidades({ articulos, ots, pctMateriales }) {
  if (!articulos.length && !ots.length) return <p className="m-0 mt-1 text-[12px] text-gypi-dim">* Materiales: necesidades de las OT entregadas en cada mes, a precio sin IVA del mes más cercano. No faltan precios.</p>;
  return (
    <div className="mt-2 flex flex-col gap-2 text-[13px] text-gypi-text">
      <p className="m-0 text-[12px] text-gypi-dim">* Materiales: necesidades de las OT entregadas en cada mes, a precio sin IVA del mes más cercano (el más caro si hay varios en ese mes).</p>
      {articulos.length > 0 && (
        <details>
          <summary className="cursor-pointer font-semibold">⚠ {articulos.length === 1 ? "1 artículo sin precio" : `${articulos.length} artículos sin precio`} (no suman al costo)</summary>
          <p className="m-0 my-1 text-[12px] text-gypi-dim">Cargá su precio (ingreso en la planilla MRP o factura de una orden de compra) para que entren.</p>
          <ul className="list-none m-0 p-0 flex flex-col gap-1">
            {articulos.map((a) => (
              <li key={a.sku} className="flex flex-wrap gap-x-2">
                <span className="font-mono text-[12px] text-gypi-dim">{a.sku}</span>
                <span className="flex-1 min-w-[160px] break-words">{a.nombre || "—"}</span>
                <ul className="basis-full list-none m-0 p-0 pl-2 flex flex-col text-[12px] text-gypi-dim">
                  {(a.ots_datos || a.ots.map((ot) => ({ ot }))).map((o) => (
                    <li key={o.ot} className="break-words"><NombreOt proyecto={otDe(o)} /></li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </details>
      )}
      {ots.length > 0 && (
        <details>
          <summary className="cursor-pointer font-semibold">⚠ {ots.length === 1 ? "1 OT entregada" : `${ots.length} OT entregadas`} sin necesidades en el MRP (van con el {pct(pctMateriales)})</summary>
          <ul className="list-none m-0 p-0 flex flex-col gap-0.5">
            {ots.map((o) => (
              <li key={o.ot} className="flex gap-2"><span className="flex-1 min-w-0 break-words"><NombreOt proyecto={otDe(o)} /></span><span className="font-mono">{miles(o.entregas)}</span></li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function ConfigPonderador({ divisiones, valor, onCerrar, onGuardado }) {
  const toast = useToast();
  const [v, setV] = useState(() => Object.fromEntries(divisiones.map((d) => [d, valor?.[d] != null ? String(valor[d]).replace(".", ",") : ""])));
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const suma = Object.values(v).reduce((s, x) => s + (Number(String(x).replace(",", ".")) || 0), 0);
  async function guardar(ponderador) {
    setGuardando(true);
    setError(null);
    try {
      const res = await apiFetch("/api/finanzas/resultados", { method: "POST", body: JSON.stringify({ accion: "config", ponderador }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudo guardar");
      toast.success("Guardado");
      onGuardado();
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }
  return (
    <Modal open onClose={onCerrar} title="Gastos compartidos" maxWidth={440}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0 text-[13px] text-gypi-dim">
          Lo que no es de una división (no tiene OT ni centro de costo de esa división) se reparte con estos %. Tienen que sumar 100.
        </p>
        {divisiones.length === 0 && <p className="m-0 text-[13px] text-gypi-amber-ink">⚠ Las OT no tienen división cargada.</p>}
        {divisiones.map((d) => (
          <label key={d} className="flex items-center justify-between gap-2 text-[13px] font-semibold">
            {d}
            <span className="flex items-center gap-1">
              <input className="g-input w-[90px] text-right" inputMode="decimal" aria-label={`Porcentaje de ${d}`} value={v[d]} onChange={(e) => setV((x) => ({ ...x, [d]: e.target.value }))} />
              %
            </span>
          </label>
        ))}
        <p className={`m-0 text-[13px] font-semibold ${Math.abs(suma - 100) > 0.05 ? "text-gypi-amber-ink" : "text-gypi-text"}`}>Suman {pct(Math.round(suma * 10) / 10)}</p>
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {Object.keys(valor || {}).length > 0 && <button type="button" className="g-btn g-btn-secondary" disabled={guardando} onClick={() => guardar({})}>Sacar el reparto</button>}
          <button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={guardando || !divisiones.length} onClick={() => guardar(v)}>{guardando ? "Guardando…" : "Guardar"}</button>
        </div>
      </div>
    </Modal>
  );
}

function PorDivision({ filas }) {
  return (
    <section aria-label="Por división" className="mb-3">
      <h3 className="m-0 mb-1 text-[14px] font-bold text-gypi-text">Por división, todo el lapso elegido (con su parte de lo compartido)</h3>
      <TablaPc titulo="Resultados por división" className="border border-gypi-border rounded-lg">
        <table className="w-full border-collapse text-[13px]" aria-label="Resumen por división">
          <thead>
            <tr className="bg-gypi-surface">
              {["División", "Compartidos", "Ingresos", "Costo de ventas", "Gastos", "Resultado neto", "% sobre ingresos"].map((t, i) => <th key={t} className={`${i ? "text-right" : "text-left"} px-2 py-1.5 whitespace-nowrap`}>{t}</th>)}
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.division || "todo"} className={`border-t border-gypi-border text-gypi-text ${f.division ? "" : "font-bold bg-gypi-surface"}`}>
                <td className="px-2 py-1">{f.division || "Toda la empresa"}</td>
                <td className="px-2 py-1 text-right font-mono">{f.division ? pct(f.pct) : ""}</td>
                <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(f.ingresos)}</td>
                <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(f.cmv)}</td>
                <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(f.gastos + f.financiero + f.impuestos)}</td>
                <td className={`px-2 py-1 text-right font-mono whitespace-nowrap ${f.resultado < 0 ? "text-gypi-red" : f.resultado > 0 ? "text-gypi-green-ink" : ""}`}>{miles(f.resultado)}</td>
                <td className="px-2 py-1 text-right font-mono">{Math.abs(f.ingresos) >= 0.01 ? pct(Math.round((f.resultado / f.ingresos) * 1000) / 10) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TablaPc>
    </section>
  );
}

/** 13/12 (parte 2): las entregas de cada división, real contra presupuesto, mes por mes. */
function EntregasPorDivision({ filas, meses }) {
  if (!filas.length) return null;
  const desvio = (r, p) => { const d = desvioPct(r, p); return d == null ? "" : `${d > 0 ? "+" : ""}${pct(d)}`; };
  const color = (r, p) => { const d = desvioPct(r, p); return d == null || Math.abs(d) < 0.05 ? "" : d > 0 ? "text-gypi-green-ink" : "text-gypi-red"; };
  return (
    <section aria-label="Entregas por división contra el presupuesto" className="mt-3">
      <h3 className="m-0 mb-1 text-[14px] font-bold text-gypi-text">Entregas por división: real contra presupuesto</h3>
      <div className="overflow-x-auto border border-gypi-border rounded-lg">
        <table className="w-full border-collapse text-[13px]" aria-label="Entregas por división">
          <thead>
            <tr className="bg-gypi-surface">
              <th className="text-left px-2 py-1.5 sticky left-0 bg-gypi-surface">División</th>
              {meses.map((m) => <th key={m} className="text-right px-2 py-1.5 whitespace-nowrap" colSpan={3}>{nombreMes(m)}</th>)}
              <th className="text-right px-2 py-1.5 whitespace-nowrap" colSpan={3}>Total</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.division} className="border-t border-gypi-border text-gypi-text">
                <td className="px-2 py-1 sticky left-0 bg-gypi-bg font-semibold">{f.division}</td>
                {[...f.real.map((r, i) => [r, f.ppto[i]]), [f.real_total, f.ppto_total]].map(([r, p], i) => (
                  <Fragment key={i}>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(r)}</td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap text-gypi-dim">{miles(p)}</td>
                    <td className={`pl-1 pr-2 py-1 text-right font-mono whitespace-nowrap text-[12px] ${color(r, p)}`}>{desvio(r, p)}</td>
                  </Fragment>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="m-0 mt-1 text-[12px] text-gypi-dim">En cada mes: real, presupuesto (gris) y desvío. Madera del libro = MUEBLES de las OT; Hierro = HERRERÍA.</p>
    </section>
  );
}

const ESTILO = {
  seccion: "bg-gypi-surface font-bold text-gypi-text cursor-pointer",
  grupo: "font-semibold text-gypi-text",
  linea: "text-gypi-text",
  resultado: "bg-gypi-surface font-bold text-gypi-text border-t-2 border-gypi-border",
  pct: "text-gypi-dim text-[12px]",
};

/** Las OT terminadas sin precio en el Plan que entran con valor estimado. */
function EntregasEstimadas({ ots, pctMateriales }) {
  const total = ots.reduce((s, o) => s + (Number(o.valor) || 0), 0);
  return (
    <details className="mt-1 text-[12px] text-gypi-cyan-ink">
      <summary className="cursor-pointer">
        <span className="inline-block w-3 h-3 align-middle rounded-sm border border-gypi-border bg-gypi-estimado mr-1" aria-hidden="true" />
        ** Entregas estimadas por materiales: {ots.length === 1 ? "1 OT terminada" : `${ots.length} OT terminadas`} sin PRECIO en el Nuevo Plan de Trabajo. Cada una vale sus materiales ÷ {textoPctEstimado(pctMateriales)}. Cuando le cargues el PRECIO, pasa a "Entregas a precio del Plan".
      </summary>
      <ul className="list-none m-0 mt-1 p-0 flex flex-col gap-0.5 text-gypi-text">
        {ots.map((o) => (
          <li key={o.ot} className="flex gap-2"><span className="font-mono text-gypi-dim">{dma(o.fecha)}</span><span className="flex-1 min-w-0 break-words"><NombreOt proyecto={otDe(o)} /></span><span className="font-mono">{miles(o.valor)}</span></li>
        ))}
        {ots.length > 1 && <li className="flex gap-2 font-semibold border-t border-gypi-border pt-0.5"><span className="flex-1">Total</span><span className="font-mono">{miles(total)}</span></li>}
      </ul>
    </details>
  );
}

/** Las OT sin precio que no se pudieron estimar, agrupadas por el motivo. */
function NoEstimadas({ ots }) {
  const grupos = [];
  for (const o of ots) {
    let g = grupos.find((x) => x.motivo === o.motivo);
    if (!g) { g = { motivo: o.motivo, texto: o.motivo_texto || o.motivo, ots: [] }; grupos.push(g); }
    g.ots.push(o);
  }
  return (
    <details className="mt-1 text-[12px] text-gypi-amber-ink">
      <summary className="cursor-pointer">⚠ {ots.length === 1 ? "1 OT sin precio que no se pudo estimar" : `${ots.length} OT sin precio que no se pudieron estimar`} (no entran en el resultado). Tocá para ver cuáles y por qué.</summary>
      {grupos.map((g) => (
        <div key={g.motivo} className="mt-1">
          <p className="m-0 font-semibold">{g.texto} ({g.ots.length})</p>
          <ul className="list-none m-0 p-0 flex flex-col gap-0.5 text-gypi-text">
            {g.ots.map((o) => (
              <li key={`${g.motivo}-${o.ot}`} className="flex gap-2"><span className="font-mono text-gypi-dim min-w-[64px]">{dma(o.fecha) || "sin fecha"}</span><span className="flex-1 min-w-0 break-words"><NombreOt proyecto={otDe(o)} /></span></li>
            ))}
          </ul>
        </div>
      ))}
    </details>
  );
}

/**
 * Cada entrega del mes elegido (24/11, pedido de Tadeo): de dónde sale (a
 * precio del Plan o estimada por materiales).
 */
export function DetalleEntregas({ filas, meses, mes, onMes, division }) {
  const delMes = filas.filter((f) => f.mes === mes && (!division || claveDivision(f.division) === claveDivision(division)));
  const total = delMes.reduce((s, f) => s + (Number(f.importe) || 0), 0);
  return (
    <section className="mt-3 border border-gypi-border rounded-lg p-2" aria-label="Detalle de entregas del mes" data-pdf-bloque="">
      <div className="flex flex-wrap items-center gap-2 mb-1">
        <h3 className="m-0 text-[14px] font-bold">📦 Entregas de</h3>
        <select aria-label="Mes del detalle" className="text-[13px] border border-gypi-border rounded px-1 py-0.5 bg-gypi-bg text-gypi-text" value={mes} onChange={(ev) => onMes(ev.target.value)}>
          {meses.map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}
        </select>
        <span className="text-[12px] text-gypi-dim">{delMes.length === 1 ? "1 entrega" : `${delMes.length} entregas`} · total {miles(total)}{division ? ` · solo ${division}` : ""}</span>
      </div>
      {delMes.length === 0 ? <p className="m-0 text-[12px] text-gypi-dim">No hay entregas en este mes.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12px]" aria-label="Entregas del mes">
            <thead>
              <tr className="bg-gypi-surface">
                <th className="text-left px-1.5 py-1">Fecha</th>
                <th className="text-left px-1.5 py-1">OT · Cliente · Obra · Descripción</th>
                <th className="text-left px-1.5 py-1">División</th>
                <th className="text-left px-1.5 py-1">De dónde sale</th>
                <th className="text-right px-1.5 py-1">Importe</th>
              </tr>
            </thead>
            <tbody>
              {delMes.map((f, i) => (
                <tr key={`${f.fecha}-${f.ot}-${i}`} className="border-t border-gypi-border align-top">
                  <td className="px-1.5 py-0.5 font-mono whitespace-nowrap">{dma(f.fecha)}</td>
                  <td className="px-1.5 py-0.5">{f.ot || f.cliente ? <NombreOt proyecto={otDe(f)} /> : "—"}</td>
                  <td className="px-1.5 py-0.5">{f.division || "—"}</td>
                  <td className="px-1.5 py-0.5">{f.origen_texto}</td>
                  <td className={`px-1.5 py-0.5 text-right font-mono whitespace-nowrap ${f.importe < 0 ? "text-gypi-red" : ""}`}>{miles(f.importe)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** 13/12: la columna de % sobre entregas, más chica y en gris. */
const TH_PCT = "text-right pl-1 pr-2 py-1.5 whitespace-nowrap text-[12px] font-semibold text-gypi-dim";
const TD_PCT = "pl-1 pr-2 py-1 text-right font-mono whitespace-nowrap text-[12px] text-gypi-dim";

/** 13/12 (parte 2): desvío real − presupuesto en %, con signo (+ = más que lo presupuestado). */
function textoDesvio(real, ppto) {
  const d = desvioPct(real, ppto);
  if (d == null) return Math.abs(Number(real) || 0) >= 0.5 ? "s/ppto." : "";
  return `${d > 0 ? "+" : ""}${pct(d)}`;
}
/** Verde si el desvío es a favor (más ingreso o menos gasto), rojo si es en contra. */
function colorDesvio(f, real, ppto) {
  if (desvioPct(real, ppto) == null) return "";
  return COLOR_EFECTO[efectoDe(f, (Number(real) || 0) - (Number(ppto) || 0))] || "";
}

const RITMO = {
  rapido: { texto: "Adelantados", clase: "text-gypi-green-ink", icono: "▲" },
  a_ritmo: { texto: "A ritmo", clase: "text-gypi-text", icono: "●" },
  lento: { texto: "Atrasados", clase: "text-gypi-red", icono: "▼" },
};

/** 14/12: cómo va el mes en curso contra el presupuesto al día, con una barra. */
function RitmoDelMes({ ritmo, alDia }) {
  const r = RITMO[ritmo.estado];
  const tope = Math.max(1, ritmo.mes_entero, ritmo.real, ritmo.proyeccion || 0);
  const ancho = (n) => Math.min(100, Math.max(0, (n / tope) * 100));
  return (
    <section aria-label="Ritmo del mes" className="mb-3 rounded-lg border border-gypi-border bg-gypi-surface px-3 py-2.5 flex flex-col gap-2 text-[13px] text-gypi-text">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="text-[15px] font-bold">Ritmo de {nombreMes(ritmo.mes)}</span>
        <span className="text-gypi-dim">día {ritmo.dia} · {pct(ritmo.avance)} del mes</span>
        {r && <span className={`font-bold ${r.clase}`}>{r.icono} {r.texto} ({ritmo.desvio > 0 ? "+" : ""}{pct(ritmo.desvio)})</span>}
      </div>
      <svg className="block w-full h-4 rounded-full border border-gypi-border" viewBox="0 0 100 10" preserveAspectRatio="none" role="img" aria-label={`Entregado ${miles(ritmo.real)} de ${miles(ritmo.mes_entero)} presupuestados; esperado al día ${miles(ritmo.esperado)}`}>
        <rect x={0} y={0} width={100} height={10} className="fill-gypi-surf-lo" />
        <rect x={0} y={0} width={ancho(ritmo.real)} height={10} className={ritmo.estado === "lento" ? "fill-gypi-red" : "fill-gypi-green"} />
        <line x1={ancho(ritmo.esperado)} x2={ancho(ritmo.esperado)} y1={0} y2={10} className="stroke-gypi-text" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        <span>Entregado <b className="font-mono">{miles(ritmo.real)}</b></span>
        <span>Esperado al día <b className="font-mono">{miles(ritmo.esperado)}</b> <span className="text-gypi-dim">(raya)</span></span>
        <span>Presupuesto del mes <b className="font-mono">{miles(ritmo.mes_entero)}</b></span>
        {ritmo.proyeccion != null && <span>A este ritmo cierra en <b className="font-mono">{miles(ritmo.proyeccion)}</b></span>}
        {!alDia && <span className="text-[12px] text-gypi-dim">(la tabla compara contra el mes entero)</span>}
      </div>
    </section>
  );
}

/** Verde si suma al resultado, rojo si resta (26/11). */
const COLOR_EFECTO = { suma: "text-gypi-green-ink", resta: "text-gypi-red" };

export default function FinanzasResultados() {
  const [hasta, setHasta] = useState(hoyAr().slice(0, 7));
  const [desde, setDesde] = useState(() => mesesHasta(hoyAr().slice(0, 7))[0]);
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [cerradas, setCerradas] = useState(() => new Set());
  const [config, setConfig] = useState(false);
  const [reparto, setReparto] = useState(false);
  const [marcar, setMarcar] = useState(false);
  const [excluir, setExcluir] = useState(false);
  // 14/12: el PDF sale de lo que se ve (informePantalla.js)
  const pantallaRef = useRef(null);
  const [configBonos, setConfigBonos] = useState(false);
  const [control, setControl] = useState(false);
  const [division, setDivision] = useState("");
  const [mesDetalle, setMesDetalle] = useState("");
  const [conPct, setConPct] = useState(true);
  // 13/12: el presupuesto (Budget) que se importa del libro
  const [presupuesto, setPresupuesto] = useState(false);
  // 13/12 (parte 2): Real vs Presupuesto
  const [comparar, setComparar] = useState(false);
  const [verEquilibrio, setVerEquilibrio] = useState(false);
  const [alDia, setAlDia] = useState(true);
  const [renglonesPpto, setRenglonesPpto] = useState(null);
  const [errorPpto, setErrorPpto] = useState(null);
  const [versionPpto, setVersionPpto] = useState(0);
  // Si el presupuesto está vinculado por link publicado, se relee al abrir
  useEffect(() => { actualizarPresupuesto(); }, []);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const res = await apiFetch(`/api/finanzas/resultados?desde=${desde}&hasta=${hasta}${division ? `&division=${encodeURIComponent(division)}` : ""}`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudo armar el estado de resultados");
      setDatos(d);
      setError(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setCargando(false);
    }
  }, [desde, hasta, division]);
  useEffect(() => { cargar(); }, [cargar]);
  const desdeVisto = datos?.meses?.[0];
  const hastaVisto = datos?.meses?.[datos.meses.length - 1];
  useEffect(() => {
    if ((!comparar && !verEquilibrio) || !desdeVisto) return;
    let vivo = true;
    (async () => {
      try {
        const res = await apiFetch(`/api/finanzas/presupuesto?desde=${desdeVisto}&hasta=${hastaVisto}`);
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "No se pudo leer el presupuesto");
        if (vivo) { setRenglonesPpto(d.renglones || []); setErrorPpto(null); }
      } catch (e) {
        if (vivo) setErrorPpto(e.message);
      }
    })();
    return () => { vivo = false; };
  }, [comparar, verEquilibrio, desdeVisto, hastaVisto, versionPpto]);

  const abrirCerrar = (id) => setCerradas((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  if (error) return <p role="alert" className="m-[18px] text-[14px] text-gypi-red">⚠ {error}</p>;
  if (!datos) return <div className="flex-1 flex items-center justify-center py-10"><Spinner /></div>;
  const repartidas = Object.keys(datos.config?.ponderador || {});
  // Si Desde/Hasta quedó al revés o es muy largo, el servidor muestra 12 meses: se avisa
  const pedidos = mesesEntre(desde, hasta);
  const ajustado = desde > hasta || pedidos.length !== datos.meses.length;
  // 14/12: en la vista de una división, el presupuesto de esa división (sus
  // entregas y materiales, más su % de lo compartido)
  // 14/12: sin los renglones del presupuesto excluidos (🚫 Excluir cuentas)
  const pptoDiv = renglonesPpto ? presupuestoDeDivision(presupuestoSinExcluidas(renglonesPpto, datos.config?.excluidas), datos.division, datos.config?.ponderador) : null;
  const hoy = hoyAr();
  const pptoVer = pptoDiv && alDia ? presupuestoAlDia(pptoDiv, hoy) : pptoDiv;
  const ritmo = (comparar || verEquilibrio) && pptoDiv ? ritmoDelMes(datos, pptoDiv, hoy) : null;
  const vista = comparar && pptoVer ? presupuestoEnEstado(datos, pptoVer) : null;
  const filasVer = vista ? vista.filas : datos.filas;
  const verPct = conPct && !vista;
  // El rubro de cada fila y si ya tiene su renglón de rubro (para no repetir la marca)
  const conRubro = new Set(filasVer.filter((f) => f.tipo === "grupo" && f.rubro).map((f) => `${f.seccion}|${f.rubro}`));
  const rubroFila = (f) => (f.tipo === "grupo" ? f.rubro : f.tipo === "linea" && !conRubro.has(`${f.seccion}|${f.origen}_${f.grupo}`) ? `${f.origen}_${f.grupo}` : null);
  const visibles = filasVer.filter((f) => f.tipo === "seccion" || f.tipo === "resultado" || f.tipo === "pct" || !cerradas.has(f.seccion));

  return (
    <div ref={pantallaRef} className="flex-1 overflow-y-auto px-[18px] pb-6">
      {/* 14/12 (rediseño): arriba el período, la vista y exportar; abajo los ajustes */}
      <header className="flex flex-col gap-2 mb-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-text">
            Desde
            <input type="month" className="g-input" aria-label="Desde el mes" value={desde} max={hasta} onChange={(e) => e.target.value && setDesde(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-text">
            Hasta
            <input type="month" className="g-input" aria-label="Hasta el mes" value={hasta} min={desde} onChange={(e) => e.target.value && setHasta(e.target.value)} />
          </label>
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-full bg-gypi-surface border border-gypi-border" role="group" aria-label="Ver real o contra el presupuesto">
            <Chip active={!comparar && !verEquilibrio} onClick={() => { setComparar(false); setVerEquilibrio(false); }}>Real</Chip>
            <Chip active={comparar} onClick={() => { setComparar(true); setVerEquilibrio(false); }}>Real vs Presupuesto</Chip>
            <Chip active={verEquilibrio} onClick={() => { setVerEquilibrio(true); setComparar(false); }}>Equilibrio y márgenes</Chip>
          </div>
          <div className="flex items-center gap-2 ml-auto">
            {cargando && <Spinner size={16} />}
            <BotonesExportar nombre="el Estado de Resultados" informe={() => {
              // 14/12 (pedido de Tadeo): el PDF es lo que se ve, según la vista elegida; el Excel, el estado real
              const nombreVista = verEquilibrio ? "Equilibrio y márgenes" : comparar ? "Real vs Presupuesto" : "Real";
              const rango = datos.meses?.length ? `${nombreMes(datos.meses[0])} a ${nombreMes(datos.meses[datos.meses.length - 1])}` : "";
              const extras = [
                datos.division || "Toda la empresa",
                (comparar || verEquilibrio) && alDia ? "presupuesto al día" : "",
                !comparar && !verEquilibrio && conPct ? "con % sobre entregas" : "",
                datos.config?.excluidas?.length ? `${datos.config.excluidas.length} excluidas del cálculo` : "",
              ].filter(Boolean);
              return informePantalla({ nodo: pantallaRef.current, titulo: `Estado de Resultados · ${nombreVista}`, subtitulo: [rango, ...extras].join(" · "), hojas: informeResultados(datos, { conPct }).hojas });
            }} />
          </div>
        </div>
        {repartidas.length > 0 && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Ver división">
            <span className="text-[13px] font-semibold text-gypi-dim">División:</span>
            <Chip active={!datos.division} onClick={() => setDivision("")}>Toda la empresa</Chip>
            {repartidas.map((d) => <Chip key={d} active={datos.division === d} onClick={() => setDivision(d)}>{d}</Chip>)}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-gypi-surface border border-gypi-border px-2 py-1.5">
          <span className="text-[13px] font-semibold text-gypi-dim">Ajustes:</span>
          <button type="button" className="g-btn g-btn-secondary" onClick={() => setConfig(true)}>⚙ Materiales ({datos.config?.materiales_metodo === "compras" ? "promedio de compras" : datos.config?.materiales_metodo === "necesidades" ? "necesidades de las OT" : datos.config?.materiales_real ? "costo real" : pct(datos.config?.materiales_pct)})</button>
          <button type="button" className="g-btn g-btn-secondary" onClick={() => setReparto(true)}>⚙ Compartidos</button>
          <button type="button" className="g-btn g-btn-secondary" onClick={() => setMarcar(true)}>⚙ Variable / Fijo</button>
          <button type="button" className="g-btn g-btn-secondary" onClick={() => setPresupuesto(true)}>📥 Presupuesto</button>
          <button type="button" className="g-btn g-btn-secondary" onClick={() => setExcluir(true)}>🚫 Excluir cuentas{datos.config?.excluidas?.length ? ` (${datos.config.excluidas.length})` : ""}</button>
          {(comparar || verEquilibrio) && pptoVer && <button type="button" className="g-btn g-btn-secondary" onClick={() => setControl(true)}>🔎 Control</button>}
          <span className="flex flex-wrap items-center gap-3 ml-auto">
            {(comparar || verEquilibrio) && (
              <label className="flex items-center gap-1 text-[13px] font-semibold text-gypi-text" title="El mes en curso se compara contra la parte del presupuesto que corresponde a los días que pasaron">
                <input type="checkbox" checked={alDia} onChange={(e) => setAlDia(e.target.checked)} />
                Presupuesto al día
              </label>
            )}
            {!comparar && !verEquilibrio && (
              <label className="flex items-center gap-1 text-[13px] font-semibold text-gypi-text">
                <input type="checkbox" checked={conPct} onChange={(e) => setConPct(e.target.checked)} />
                % sobre entregas
              </label>
            )}
          </span>
        </div>
        <details className="text-[13px] text-gypi-dim">
          <summary className="cursor-pointer font-semibold">ℹ Cómo se lee esta pantalla</summary>
          <p className="m-0 mt-1">Devengado, mes por mes, en pesos y sin IVA, ordenado según NIIF (gastos por función). Ingresos = entregas de las OT (precio del Plan, el mes en que se finaliza la OT; las que no tienen precio van aparte, en celeste, con valor estimado): se compara lo producido contra los costos. <span className="text-gypi-green-ink font-semibold">Verde</span> = suma al resultado, <span className="text-gypi-red font-semibold">rojo</span> = resta. La columna % de cada mes es cuánto representa la fila sobre el total de entregas de ese mes (en el Total, de todo el lapso). Tocá una sección para abrirla o cerrarla. <b>Real vs Presupuesto</b> pone al lado de cada mes lo presupuestado y el desvío; <b>Equilibrio y márgenes</b> muestra margen de contribución, punto de equilibrio, rentabilidad y bono.</p>
        </details>
      </header>

      {ajustado && <p className="m-0 mb-2 text-[13px] text-gypi-amber-ink">⚠ {desde > hasta ? "\"Desde\" es después de \"Hasta\"" : `Se pueden ver hasta ${MESES_MAX} meses juntos`}: te muestro los 12 meses que terminan en {nombreMes(hasta)}.</p>}

      {repartidas.length > 0 && !verEquilibrio && <PorDivision filas={datos.por_division || []} />}
      {datos.config?.excluidas?.length > 0 && (
        <p className="m-0 mb-2 text-[13px] text-gypi-amber-ink">
          🚫 Fuera del cálculo: {(datos.excluidas || []).length ? datos.excluidas.map((x) => x.nombre).join(", ") : "ninguna cuenta con movimientos en estos meses"}{datos.config.excluidas.some((x) => x.startsWith("p:")) ? ` y ${datos.config.excluidas.filter((x) => x.startsWith("p:")).length} renglones del presupuesto` : ""}.{" "}
          <button type="button" className="underline font-semibold" onClick={() => setExcluir(true)}>Cambiar</button>
        </p>
      )}
      {datos.division && <p className="m-0 mb-2 text-[13px] text-gypi-dim">{datos.division}: lo suyo entero (por la OT o el centro de costo) más el {pct(datos.config.ponderador[datos.division])} de lo compartido.</p>}

      {!datos.clasificado && (
        <p className="m-0 mb-2 text-[13px] text-gypi-amber-ink">
          ⚠ Ninguna cuenta tiene su renglón del estado de resultados. Andá a Finanzas → Configuración → 📥 Copiar desde el libro y copiá de nuevo el plan de cuentas: así se trae la columna clasificacion_eerr.
        </p>
      )}
      {datos.hay_entregas === false && <p className="m-0 mb-2 text-[13px] text-gypi-amber-ink">⚠ No hay entregas en estos meses. Las entregas se anotan solas al finalizar cada OT si está prendido Finanzas → 👥 Clientes → 🧾 Ventas de las OT.</p>}
      {datos.para_revisar > 0 && <p className="m-0 mb-2 text-[13px] text-gypi-amber-ink">⚠ Hay {datos.para_revisar} operaciones para revisar en estos meses que todavía no cuentan. Confirmalas en Movimientos.</p>}

      {ritmo && ritmo.mes_entero !== 0 && <RitmoDelMes ritmo={ritmo} alDia={alDia} />}
      {verEquilibrio && (pptoVer || errorPpto ? <FinanzasEquilibrio datos={datos} renglonesPpto={pptoVer} errorPpto={errorPpto} onConfigBonos={() => setConfigBonos(true)} /> : <div className="mb-2"><Spinner size={16} /></div>)}
      {(comparar || verEquilibrio) && datos.division && <p className="m-0 mb-2 text-[13px] text-gypi-dim">Presupuesto de {datos.division}: sus entregas y materiales, más el {pct(datos.config.ponderador[datos.division])} de lo compartido.</p>}
      {comparar && errorPpto && <p role="alert" className="m-0 mb-2 text-[13px] text-gypi-red">⚠ {errorPpto}</p>}
      {comparar && !errorPpto && !renglonesPpto && <div className="mb-2"><Spinner size={16} /></div>}
      {vista && !vista.hay && <p className="m-0 mb-2 text-[13px] text-gypi-amber-ink">⚠ No hay presupuesto cargado para estos meses. Cargalo en 📥 Presupuesto.</p>}
      {vista && vista.hay && <p className="m-0 mb-2 text-[13px] text-gypi-dim">En cada mes: real, presupuesto (gris) y desvío en % (<span className="text-gypi-green-ink font-semibold">verde</span> = mejor que lo presupuestado, <span className="text-gypi-red font-semibold">rojo</span> = peor). El presupuesto se ve en cada sección y rubro; en un renglón, solo si es el único de su código.</p>}
      {/* En Equilibrio y márgenes, el tablero reemplaza a la tabla */}
      {!verEquilibrio && (
        <>
      <TablaPc titulo="Estado de resultados" exportar={false} className="border border-gypi-border rounded-lg" data-pdf-bloque={repartidas.length > 0 ? "" : undefined}>
        <table className="w-full border-collapse text-[13px]" aria-label="Estado de resultados">
          <thead>
            <tr className="bg-gypi-surface">
              <th className="text-left px-2 py-1.5 sticky left-0 bg-gypi-surface min-w-[220px]">Concepto</th>
              {datos.meses.map((m) => (
                <Fragment key={m}>
                  <th className="text-right px-2 py-1.5 whitespace-nowrap"><button type="button" className="bg-transparent border-none p-0 font-bold text-gypi-text cursor-pointer underline decoration-dotted" aria-label={`Ver las entregas de ${nombreMes(m)}`} onClick={() => setMesDetalle(m)}>{nombreMes(m)}</button></th>
                  {verPct && <th className={TH_PCT} title={`% sobre las entregas de ${nombreMes(m)}`}>%</th>}
                  {vista && <th className={TH_PCT} title={`Presupuesto de ${nombreMes(m)}`}>Ppto.</th>}
                  {vista && <th className={TH_PCT} title="Desvío contra el presupuesto">Desv.</th>}
                </Fragment>
              ))}
              <th className="text-right px-2 py-1.5 whitespace-nowrap">Total</th>
              {verPct && <th className={TH_PCT} title="% sobre las entregas de todo el lapso">%</th>}
              {vista && <th className={TH_PCT}>Ppto.</th>}
              {vista && <th className={TH_PCT}>Desv. $</th>}
              {vista && <th className={TH_PCT}>Desv.</th>}
            </tr>
          </thead>
          <tbody>
            {visibles.map((f) => {
              // Entregas estimadas por materiales: otro color, para que no se confundan con las de precio del Plan
              const fondo = f.entrega_estimada ? "bg-gypi-estimado" : f.tipo === "seccion" || f.tipo === "resultado" ? "bg-gypi-surface" : "bg-gypi-bg";
              const aparte = datos.filas.find((x) => x.tipo === "seccion" && x.id === (f.tipo === "seccion" ? f.id : f.seccion))?.aparte;
              const sangria = f.tipo === "linea" ? "pl-6" : f.tipo === "grupo" ? "pl-4" : "pl-2";
              const valor = f.tipo === "pct" ? pct : miles;
              const color = (n) => COLOR_EFECTO[efectoDe(f, n)] || "";
              const ver = (n) => valor(importeVisible(f, n));
              return (
                <tr key={f.id} className={`border-t border-gypi-border ${ESTILO[f.tipo]} ${f.entrega_estimada ? "bg-gypi-estimado text-gypi-cyan-ink" : ""} ${aparte ? "italic opacity-80" : ""}`} onClick={f.tipo === "seccion" ? () => abrirCerrar(f.id) : undefined}>
                  <td className={`pr-2 py-1 sticky left-0 ${fondo} ${sangria}`}>
                    {f.tipo === "seccion" && <span aria-hidden="true">{cerradas.has(f.id) ? "▸ " : "▾ "}</span>}
                    {f.tipo === "seccion" ? <button type="button" className="bg-transparent border-none p-0 font-bold text-gypi-text cursor-pointer" aria-expanded={!cerradas.has(f.id)}>{f.nombre}</button> : f.nombre}
                    {f.estimado && <span className={f.entrega_estimada ? "" : "text-gypi-dim"}> {f.entrega_estimada ? "**" : "*"}</span>}
                    {(() => {
                      const m = comportamientoDe(rubroFila(f), datos.config?.comportamiento);
                      return m && <span className="text-[12px] text-gypi-dim font-normal" title={m === VARIABLE ? "Costo variable: se mueve con las entregas" : "Costo fijo"}> · {m === VARIABLE ? "variable" : "fijo"}</span>;
                    })()}
                    {f.solo_presupuesto && <span className="text-[12px] text-gypi-dim"> (solo presupuesto)</span>}
                  </td>
                  {f.valores.map((v, i) => (
                    <Fragment key={i}>
                      <td className={`px-2 py-1 text-right font-mono whitespace-nowrap ${color(v)}`}>{ver(v)}</td>
                      {verPct && <td className={TD_PCT}>{pct(f.pct_entregas?.[i])}</td>}
                      {vista && <td className={TD_PCT}>{f.ppto ? ver(f.ppto[i]) : ""}</td>}
                      {vista && <td className={`${TD_PCT} ${f.ppto ? colorDesvio(f, v, f.ppto[i]) : ""}`}>{f.ppto ? textoDesvio(v, f.ppto[i]) : ""}</td>}
                    </Fragment>
                  ))}
                  <td className={`px-2 py-1 text-right font-mono whitespace-nowrap font-semibold ${color(f.total)}`}>{ver(f.total)}</td>
                  {verPct && <td className={TD_PCT}>{pct(f.pct_entregas_total)}</td>}
                  {vista && <td className={TD_PCT}>{f.ppto ? ver(f.ppto_total) : ""}</td>}
                  {vista && <td className={`${TD_PCT} ${f.ppto ? colorDesvio(f, f.total, f.ppto_total) : ""}`}>{f.ppto ? miles(f.total - f.ppto_total) : ""}</td>}
                  {vista && <td className={`${TD_PCT} ${f.ppto ? colorDesvio(f, f.total, f.ppto_total) : ""}`}>{f.ppto ? textoDesvio(f.total, f.ppto_total) : ""}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </TablaPc>
      {vista?.hay && <EntregasPorDivision filas={vista.por_division} meses={datos.meses} />}
        </>
      )}
      {datos.materiales_metodo === "compras" && <p className="m-0 mt-1 text-[12px] text-gypi-dim">* Materiales: lo comprado en Materias Primas + Insumos en el período ($ {miles(datos.compras_materiales)}) dividido por {datos.meses?.length || 0} {datos.meses?.length === 1 ? "mes" : "meses"}.</p>}
      {datos.materiales_metodo === "necesidades" && <FaltantesNecesidades articulos={datos.materiales_sin_precio || []} ots={datos.materiales_sin_necesidades || []} pctMateriales={datos.config?.materiales_pct} />}
      {datos.materiales_estimados && datos.materiales_metodo !== "necesidades" && <p className="m-0 mt-1 text-[12px] text-gypi-dim">* Estimado: no hay costo real de materiales cargado.</p>}
      {datos.entregas_estimadas > 0 && <EntregasEstimadas ots={datos.estimadas_ot || []} pctMateriales={datos.config?.materiales_pct} />}
      {(datos.no_estimadas_ot || []).length > 0 && <NoEstimadas ots={datos.no_estimadas_ot} />}

      {!verEquilibrio && Array.isArray(datos.entregas_detalle) && datos.meses.length > 0 && (
        <DetalleEntregas filas={datos.entregas_detalle} meses={datos.meses} mes={datos.meses.includes(mesDetalle) ? mesDetalle : datos.meses[datos.meses.length - 1]} onMes={setMesDetalle} division={datos.division} />
      )}

      <AvisoPlazosSinInteres datos={datos.plazos_sin_interes} />
      {datos.sin_linea.length > 0 && (
        <details className="mt-3 text-[13px] text-gypi-text">
          <summary className="cursor-pointer font-semibold">⚠ {datos.sin_linea.length} cuentas de resultado con movimientos que no tienen renglón (no entran)</summary>
          <p className="m-0 my-1 text-[12px] text-gypi-dim">Ponéles la clasificacion_eerr en dim_plan_cuentas del libro y volvé a copiar el plan de cuentas.</p>
          <ul className="list-none m-0 p-0 flex flex-col gap-0.5">
            {datos.sin_linea.map((s) => (
              <li key={s.codigo} className="flex gap-2"><span className="font-mono text-[12px] text-gypi-dim">{s.codigo}</span><span className="flex-1">{s.nombre}</span><span className="font-mono">{miles(s.total)}</span></li>
            ))}
          </ul>
        </details>
      )}
      {presupuesto && <FinanzasPresupuesto onCerrar={() => { setPresupuesto(false); setVersionPpto((n) => n + 1); }} />}
      {control && pptoVer && <FinanzasControl datos={datos} renglones={pptoVer} onCerrar={() => setControl(false)} />}
      {configBonos && <ConfigBonos valor={datos.config?.bonos} onCerrar={() => setConfigBonos(false)} onGuardado={() => { setConfigBonos(false); cargar(); }} />}
      {excluir && <ConfigExcluidas datos={datos} onCerrar={() => setExcluir(false)} onGuardado={() => { setExcluir(false); cargar(); }} />}
      {marcar && <ConfigComportamiento valor={datos.config?.comportamiento} onCerrar={() => setMarcar(false)} onGuardado={() => { setMarcar(false); cargar(); }} />}
      {reparto && <ConfigPonderador divisiones={datos.divisiones || []} valor={datos.config?.ponderador} onCerrar={() => setReparto(false)} onGuardado={() => { setReparto(false); setDivision(""); cargar(); }} />}
      {config && <ConfigMateriales valor={datos.config?.materiales_pct} real={datos.config?.materiales_real} metodo={datos.config?.materiales_metodo} onCerrar={() => setConfig(false)} onGuardado={() => { setConfig(false); cargar(); }} />}
    </div>
  );
}
