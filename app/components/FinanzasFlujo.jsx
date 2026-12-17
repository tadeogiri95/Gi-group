'use client';
// app/components/FinanzasFlujo.jsx — Finanzas → 💵 Flujo de caja (parte F6b;
// /api/finanzas/flujo; reglas en app/lib/finanzasFlujo.js).
//
// Arriba, lo que viene: las próximas 8 semanas desde el saldo de hoy en pesos
// (cheques a depositar y a debitar, órdenes de pago, sueldos por pagar), con
// el detalle de cada semana. Abajo, el flujo real de 12 meses por línea, como
// la hoja FLUJO_V2 del libro, en pesos o en dólares, del lapso que elija el
// Dueño con Desde/Hasta (30/11; arranca con los últimos 12 meses).
// Colores (30/11, como el Estado de Resultados): lo que entra en verde y lo
// que sale en rojo, sin signo; lo neutro (tesorería: pases entre cajas
// propias) en negro y con su signo (efectoFlujo en app/lib/finanzasFlujo.js).
// Solo el rol Dueño (la pantalla ni aparece para los demás).
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { hoyAr } from "../lib/finanzasOperaciones";
import { fechaCorta } from "../lib/finanzasPagos";
import { nombreMes, mesesHasta, mesesEntre, MESES_MAX } from "../lib/finanzasResultados";
import { NOMBRES_CUADRE, efectoFlujo, esNeutroFlujo, filasVisiblesFlujo, importeFlujo } from "../lib/finanzasFlujo";
import { Chip, Modal, Spinner } from "./ui";
import BotonesExportar from "./FinanzasExportar";
import { NOTA_SIN_FONDOS, informeFlujo } from "../lib/finanzasInformesSueltos";
import AvisoPlazosSinInteres from "./AvisoPlazosSinInteres";
import DelResultadoALaCaja from "./FinanzasFlujoIndirecto";
import { puenteResultados } from "../lib/finanzasFlujoIndirecto";
import TablaPc from "./TablaPc";

const miles = (n) => Math.round(Number(n) || 0).toLocaleString("es-AR");
/** Verde si entra, rojo si sale, negro si es neutro (30/11). */
const COLOR = { entra: "text-gypi-green-ink", sale: "text-gypi-red" };
// Lo neutro en negro aunque el renglón sea de detalle (gris)
const color = (f, v) => COLOR[efectoFlujo(f, v)] || (esNeutroFlujo(f) && v ? "text-gypi-text" : "");
const ver = (f, v) => miles(importeFlujo(f, v));
const SALDO = { tipo: "saldo" };

function DetalleSemana({ fila, semana, onCerrar }) {
  const i = fila.semana;
  return (
    <Modal open onClose={onCerrar} title={`${fila.nombre} · semana del ${fechaCorta(semana)}`} maxWidth={520}>
      <ul className="list-none m-0 p-0 flex flex-col gap-1 text-[13px] text-gypi-text">
        {fila.detalle[i].map((d, j) => (
          <li key={j} className="flex gap-2">
            <span className="font-mono text-[12px] text-gypi-dim">{fechaCorta(d.fecha)}</span>
            <span className="flex-1 min-w-0">{d.texto}</span>
            <span className={`font-mono ${color(fila, d.importe)}`}>{ver(fila, d.importe)}</span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function Previsto({ p }) {
  const [abierto, setAbierto] = useState(null);
  return (
    <section aria-label="Lo que viene" className="mb-4">
      <h2 className="m-0 mb-1 text-[16px] font-bold text-gypi-text">Lo que viene (pesos)</h2>
      <p className="m-0 mb-2 text-[13px] text-gypi-dim">Desde el saldo de hoy de cajas y bancos: <b className={`text-gypi-text ${color(SALDO, p.saldo_hoy)}`}>$ {miles(p.saldo_hoy)}</b>. Lo vencido entra en la primera semana. Los cobros salen de lo que falta cobrar de cada OT, para su entrega; las facturas de proveedores vencen con los días de su condición de pago (Compras → Proveedores). <span className="text-gypi-green-ink font-semibold">Verde</span> = entra, <span className="text-gypi-red font-semibold">rojo</span> = sale. Tocá un importe para ver el detalle.</p>
      {p.avisos?.length > 0 && <p className="m-0 mb-2 text-[13px] font-semibold text-gypi-amber-ink">⚠ {p.avisos.join(" · ")}</p>}
      <TablaPc titulo="Flujo de lo que viene" exportar={false} className="border border-gypi-border rounded-lg">
        <table className="w-full border-collapse text-[13px]" aria-label="Lo que viene">
          <thead>
            <tr className="bg-gypi-surface">
              <th className="text-left px-2 py-1.5 sticky left-0 bg-gypi-surface min-w-[200px]">Semana del</th>
              {p.semanas.map((s) => <th key={s} className="text-right px-2 py-1.5 whitespace-nowrap">{fechaCorta(s)}</th>)}
              <th className="text-right px-2 py-1.5 whitespace-nowrap">Después</th>
            </tr>
          </thead>
          <tbody>
            {p.filas.map((f) => (
              <tr key={f.id} className="border-t border-gypi-border text-gypi-text">
                <td className="px-2 py-1 sticky left-0 bg-gypi-bg">{f.nombre}</td>
                {f.valores.map((v, i) => (
                  <td key={i} className="px-1 py-0.5 text-right">
                    {v ? (
                      <button type="button" className={`bg-transparent border-none p-1 font-mono cursor-pointer ${color(f, v)}`} aria-label={`${f.nombre}, semana del ${fechaCorta(p.semanas[i])}`} onClick={() => setAbierto({ ...f, semana: i })}>{ver(f, v)}</button>
                    ) : <span className="font-mono text-gypi-dim">–</span>}
                  </td>
                ))}
                <td className={`px-2 py-1 text-right font-mono ${color(f, f.despues)}`}>{f.despues ? ver(f, f.despues) : "–"}</td>
              </tr>
            ))}
            <tr data-total className="border-t-2 border-gypi-border bg-gypi-surface font-bold text-gypi-text">
              <td className="px-2 py-1.5 sticky left-0 bg-gypi-surface">Saldo al fin de la semana</td>
              {p.saldo.map((v, i) => <td key={i} className={`px-2 py-1.5 text-right font-mono whitespace-nowrap ${color(SALDO, v)}`}>{miles(v)}</td>)}
              <td />
            </tr>
          </tbody>
        </table>
      </TablaPc>
      {abierto && <DetalleSemana fila={abierto} semana={p.semanas[abierto.semana]} onCerrar={() => setAbierto(null)} />}
    </section>
  );
}

/**
 * ¿Cuadra con el Reporte de Tesorería? (1/12, pedido de Tadeo): el saldo de
 * hoy del flujo contra la posición de fondos del reporte, y qué explica cada
 * diferencia (conciliacionTesoreria en app/lib/finanzasFlujo.js).
 */
function Cuadre({ c, hoy, moneda }) {
  if (moneda === "TOTAL") return <p className="m-0 mt-4 text-[13px] text-gypi-dim">El cuadre con el Reporte de Tesorería se ve en Pesos o en Dólares (el reporte muestra cada moneda por separado).</p>;
  if (!c?.hay) return null;
  const sig = (n) => (Math.abs(n) >= 0.5 ? miles(n) : "–");
  const renglon = (f) => (
    <tr key={f.id} className="border-t border-gypi-border text-gypi-text">
      <td className="px-2 py-1">{NOMBRES_CUADRE[f.id]}</td>
      <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{sig(f.flujo)}</td>
      <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{sig(f.reporte)}</td>
      <td className={`px-2 py-1 text-right font-mono whitespace-nowrap ${Math.abs(f.diferencia) >= 0.5 ? "text-gypi-amber-ink font-semibold" : ""}`}>{sig(f.diferencia)}</td>
    </tr>
  );
  const inversiones = (c.inversiones || []).filter((f) => Math.abs(f.flujo) >= 0.5 || Math.abs(f.reporte) >= 0.5);
  return (
    <section aria-label="Cuadre con el Reporte de Tesorería" className="mt-4">
      <h2 className="m-0 mb-1 text-[16px] font-bold text-gypi-text">¿Cuadra con el Reporte de Tesorería? ({moneda === "USD" ? "dólares" : "pesos"}, a hoy {fechaCorta(hoy)})</h2>
      <p className="m-0 mb-2 text-[13px] text-gypi-dim">El saldo de hoy del flujo es la plata en caja y bancos, y se compara con la posición de fondos del Reporte de Tesorería. Las inversiones (FCI y plazos fijos) no son caja: van aparte, comparando el libro con el reporte. Los títulos no entran. Mismo criterio en los dos: operaciones confirmadas hasta hoy. Siempre a hoy: el reporte no guarda cómo estaba otros días.</p>
      <div className="overflow-x-auto border border-gypi-border rounded-lg max-w-[720px]">
        <table className="w-full border-collapse text-[13px]" aria-label="Cuadre con el Reporte de Tesorería">
          <thead>
            <tr className="bg-gypi-surface">
              <th className="text-left px-2 py-1.5">Concepto</th>
              <th className="text-right px-2 py-1.5 whitespace-nowrap">Flujo / libro</th>
              <th className="text-right px-2 py-1.5 whitespace-nowrap">Reporte de Tesorería</th>
              <th className="text-right px-2 py-1.5">Diferencia</th>
            </tr>
          </thead>
          <tbody>
            {c.filas.map(renglon)}
            {inversiones.length > 0 && (
              <tr className="border-t-2 border-gypi-border bg-gypi-surface text-gypi-dim">
                <td colSpan={4} className="px-2 py-1 font-semibold">Inversiones (aparte: no son caja)</td>
              </tr>
            )}
            {inversiones.map(renglon)}
          </tbody>
        </table>
      </div>
      {c.diferencias.length > 0 && (
        <ul className="list-none m-0 mt-2 p-0 flex flex-col gap-1 text-[13px] text-gypi-text max-w-[720px]">
          {c.diferencias.map((d) => <li key={d.id}>⚠ {d.texto} <span className="font-mono">({miles(d.importe)})</span></li>)}
        </ul>
      )}
      <p className={`m-0 mt-2 text-[14px] font-semibold ${c.cuadra ? "text-gypi-green-ink" : "text-gypi-amber-ink"}`}>
        {c.cuadra ? "✓ Cuadra: la caja y bancos de hoy del flujo es igual a la posición de fondos del Reporte de Tesorería." : "⚠ No cuadra todavía: arriba está qué explica la diferencia y qué hacer."}
      </p>
      {Math.abs(c.para_revisar || 0) >= 0.5 && <p className="m-0 mt-1 text-[13px] text-gypi-dim">ℹ Hay {miles(c.para_revisar)} en operaciones para revisar que todavía no cuentan en ninguno de los dos. Confirmalas en Movimientos.</p>}
    </section>
  );
}

/**
 * 04/12: lo que un cliente le pagó directo a un proveedor y las
 * compensaciones: no pasan por caja ni bancos, van aparte (NIC 7).
 */
function SinFondos({ sf }) {
  const [abierto, setAbierto] = useState(false);
  if (!sf?.filas?.length) return null;
  return (
    <section aria-label="Operaciones sin movimiento de fondos" className="mt-3 p-3 rounded-lg border border-gypi-border bg-gypi-surface text-[13px] text-gypi-text">
      <button type="button" className="bg-transparent border-none p-0 font-bold text-[14px] text-gypi-text cursor-pointer text-left min-h-[44px]" aria-expanded={abierto} onClick={() => setAbierto((x) => !x)}>
        {abierto ? "▾ " : "▸ "}🤝 Operaciones sin movimiento de fondos · {miles(sf.total)}
      </button>
      <p className="m-0 mb-1 text-gypi-dim">{NOTA_SIN_FONDOS}</p>
      <ul className="list-none m-0 p-0 flex flex-col gap-0.5">
        {sf.porTipo.map((t) => (
          <li key={t.tipo} className="flex items-baseline gap-2"><span className="flex-1">{t.tipo} ({t.cantidad})</span><b className="font-mono">{miles(t.importe)}</b></li>
        ))}
      </ul>
      {abierto && (
        <table className="w-full border-collapse mt-2" aria-label="Detalle de operaciones sin movimiento de fondos">
          <tbody>
            {sf.filas.map((f) => (
              <tr key={f.id} className="border-t border-gypi-border">
                <td className="py-1 pr-2 font-mono text-gypi-dim whitespace-nowrap">{fechaCorta(f.fecha)}</td>
                <td className="py-1 pr-2">{f.descripcion || f.tipo}</td>
                <td className="py-1 text-right font-mono whitespace-nowrap">{miles(f.importe)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default function FinanzasFlujo() {
  const [hasta, setHasta] = useState(hoyAr().slice(0, 7));
  const [desde, setDesde] = useState(() => mesesHasta(hoyAr().slice(0, 7))[0]);
  const [moneda, setMoneda] = useState("ARS");
  // Secciones cerradas de "Del resultado a la caja" (3/12)
  const [cerradasInd, setCerradasInd] = useState(() => new Set());
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [cerradas, setCerradas] = useState(() => new Set(["TES"]));
  const [conDetalle, setConDetalle] = useState(true);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const res = await apiFetch(`/api/finanzas/flujo?desde=${desde}&hasta=${hasta}`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudo armar el flujo de caja");
      setDatos(d);
      setError(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setCargando(false);
    }
  }, [desde, hasta]);
  useEffect(() => { cargar(); }, [cargar]);
  // Parte 3 (3/12): el Estado de Resultados de gestión de los mismos meses, para el puente con el libro (si falla, sin puente)
  const [gestion, setGestion] = useState(null);
  useEffect(() => {
    let vivo = true;
    apiFetch(`/api/finanzas/resultados?desde=${desde}&hasta=${hasta}`)
      .then(async (r) => { const d = await r.json().catch(() => null); if (vivo) setGestion(r.ok ? d : null); })
      .catch(() => vivo && setGestion(null));
    return () => { vivo = false; };
  }, [desde, hasta]);

  if (error) return <p role="alert" className="m-[18px] text-[14px] text-gypi-red">⚠ {error}</p>;
  if (!datos) return <div className="flex-1 flex items-center justify-center py-10"><Spinner /></div>;
  const m = datos.monedas[moneda];
  const puente = gestion && datos.indirecto ? puenteResultados({ gestion, indirecto: datos.indirecto }) : null;
  const abrirCerrar = (id) => setCerradas((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  // Si Desde/Hasta quedó al revés o es muy largo, el servidor muestra 12 meses: se avisa
  const ajustado = desde > hasta || mesesEntre(desde, hasta).length !== datos.meses.length;
  const neto = { tipo: "resultado" };
  const visibles = filasVisiblesFlujo(m.filas, { cerradas, conDetalle });

  return (
    <div className="flex-1 overflow-y-auto px-[18px] pb-6">
      {!datos.lineas_cargadas && (
        <p className="m-0 mb-2 text-[13px] text-gypi-amber-ink">
          ⚠ Faltan las líneas del flujo de cada tipo. Andá a Finanzas → Configuración → 📥 Copiar desde el libro y copiá “Líneas del flujo de caja” (hoja dim_flujo).
        </p>
      )}
      <Previsto p={datos.previsto} />

      <section aria-label="Flujo real">
        <h2 className="m-0 mb-1 text-[16px] font-bold text-gypi-text">Lo que entró y salió</h2>
        <div className="flex flex-wrap items-end gap-2 mb-2">
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-text">
            Desde
            <input type="month" className="g-input" aria-label="Desde el mes" value={desde} max={hasta} onChange={(e) => e.target.value && setDesde(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-text">
            Hasta
            <input type="month" className="g-input" aria-label="Hasta el mes" value={hasta} min={desde} onChange={(e) => e.target.value && setHasta(e.target.value)} />
          </label>
          <Chip active={moneda === "ARS"} onClick={() => setMoneda("ARS")}>Pesos</Chip>
          <Chip active={moneda === "USD"} onClick={() => setMoneda("USD")}>Dólares</Chip>
          <Chip active={moneda === "TOTAL"} onClick={() => setMoneda("TOTAL")} title="Pesos y dólares juntos, en pesos (los dólares a lo que costaron)">Todo en pesos</Chip>
          <label className="flex items-center gap-2 text-[13px] text-gypi-text"><input type="checkbox" checked={conDetalle} onChange={(e) => setConDetalle(e.target.checked)} /> Abrir cada línea en sus cuentas</label>
          <div className="ml-auto"><BotonesExportar nombre="el Flujo de caja" disabled={!m.hay} informe={() => informeFlujo({ ...datos, puente }, moneda, { cerradas, conDetalle, cerradasInd })} /></div>
          {cargando && <Spinner size={16} />}
        </div>
        <p className="m-0 mb-2 text-[13px] text-gypi-dim"><span className="text-gypi-green-ink font-semibold">Verde</span> = entró plata, <span className="text-gypi-red font-semibold">rojo</span> = salió. En negro, lo neutro: los movimientos entre cuentas propias (con su signo). La plata es solo caja y bancos: poner o sacar plata de plazos fijos, FCI y títulos va en Inversiones. Tocá una sección para abrirla o cerrarla.</p>
        {moneda === "TOTAL" && <p className="m-0 mb-2 text-[13px] text-gypi-dim">Todo en pesos: los dólares quedan a lo que costaron en pesos, así que comprar o vender dólares entre cuentas propias no cambia el total.</p>}
        {ajustado && <p className="m-0 mb-2 text-[13px] text-gypi-amber-ink">⚠ {desde > hasta ? "\"Desde\" es después de \"Hasta\"" : `Se pueden ver hasta ${MESES_MAX} meses juntos`}: te muestro los 12 meses que terminan en {nombreMes(hasta)}.</p>}
        <AvisoPlazosSinInteres datos={datos.plazos_sin_interes} />
        {datos.tipos_sin_linea.length > 0 && (
          <p className="m-0 mb-2 text-[13px] text-gypi-amber-ink">⚠ Tipos que mueven plata y no tienen línea en dim_flujo: {datos.tipos_sin_linea.join(", ")}.</p>
        )}
        {!m.hay ? (
          <p className="m-0 text-[13px] text-gypi-dim">No hay movimientos de caja y bancos en {moneda === "USD" ? "dólares" : "pesos"} en estos meses.</p>
        ) : (
          <TablaPc titulo="Flujo de caja" exportar={false} className="border border-gypi-border rounded-lg">
            <table className="w-full border-collapse text-[13px]" aria-label="Flujo de caja">
              <thead>
                <tr className="bg-gypi-surface">
                  <th className="text-left px-2 py-1.5 sticky left-0 bg-gypi-surface min-w-[220px]">Concepto</th>
                  {datos.meses.map((x) => <th key={x} className="text-right px-2 py-1.5 whitespace-nowrap">{nombreMes(x)}</th>)}
                  <th className="text-right px-2 py-1.5 whitespace-nowrap">Total</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-gypi-border text-gypi-dim">
                  <td className="px-2 py-1 sticky left-0 bg-gypi-bg">Caja y bancos al empezar el mes</td>
                  {datos.meses.map((x, i) => { const v = i ? m.cierre[i - 1] : m.apertura; return <td key={x} className={`px-2 py-1 text-right font-mono ${color(SALDO, v)}`}>{miles(v)}</td>; })}
                  <td />
                </tr>
                {visibles.map((f) => {
                  const detalle = !["seccion", "linea"].includes(f.tipo);
                  return (
                  <tr key={f.id} className={`border-t border-gypi-border ${detalle ? "text-gypi-dim text-[12px]" : "text-gypi-text"} ${f.tipo === "seccion" ? "bg-gypi-surface font-bold" : ""} ${f.tipo === "linea" ? "font-semibold" : ""}`}>
                    <td className={`pr-2 py-1 sticky left-0 ${f.tipo === "seccion" ? "bg-gypi-surface pl-2" : detalle ? "bg-gypi-bg pl-9" : "bg-gypi-bg pl-5"}`}>
                      {f.tipo === "seccion" ? (
                        <button type="button" className="bg-transparent border-none p-0 font-bold text-gypi-text cursor-pointer text-left" aria-expanded={!cerradas.has(f.id)} onClick={() => abrirCerrar(f.id)}>
                          {cerradas.has(f.id) ? "▸ " : "▾ "}{f.nombre}
                        </button>
                      ) : f.nombre}
                    </td>
                    {f.valores.map((v, i) => <td key={i} className={`px-2 py-1 text-right font-mono whitespace-nowrap ${color(f, v)}`}>{v ? ver(f, v) : "–"}</td>)}
                    <td className={`px-2 py-1 text-right font-mono whitespace-nowrap font-semibold ${color(f, f.total)}`}>{ver(f, f.total)}</td>
                  </tr>
                  );
                })}
                <tr className="border-t-2 border-gypi-border bg-gypi-surface font-bold text-gypi-text">
                  <td className="px-2 py-1.5 sticky left-0 bg-gypi-surface">Flujo neto del mes</td>
                  {m.neto.map((v, i) => <td key={i} className={`px-2 py-1.5 text-right font-mono whitespace-nowrap ${color(neto, v)}`}>{miles(v)}</td>)}
                  <td className={`px-2 py-1.5 text-right font-mono ${color(neto, m.neto.reduce((s, v) => s + v, 0))}`}>{miles(m.neto.reduce((s, v) => s + v, 0))}</td>
                </tr>
                <tr className="border-t border-gypi-border font-semibold text-gypi-text">
                  <td className="px-2 py-1.5 sticky left-0 bg-gypi-bg">Caja y bancos al cerrar el mes</td>
                  {m.cierre.map((v, i) => <td key={i} className={`px-2 py-1.5 text-right font-mono whitespace-nowrap ${color(SALDO, v)}`}>{miles(v)}</td>)}
                  <td />
                </tr>
              </tbody>
            </table>
          </TablaPc>
        )}
        <Cuadre c={datos.cuadre?.monedas?.[moneda]} hoy={datos.cuadre?.hoy || datos.hoy} moneda={moneda} />
        {moneda !== "USD" && <SinFondos sf={datos.sin_fondos} />}
        <DelResultadoALaCaja ind={datos.indirecto} puente={puente} conDetalle={conDetalle} cerradas={cerradasInd} abrirCerrar={(id) => setCerradasInd((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; })} />
      </section>
    </div>
  );
}
