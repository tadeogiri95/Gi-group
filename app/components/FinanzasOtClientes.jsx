'use client';
// app/components/FinanzasOtClientes.jsx — Finanzas → 👥 Clientes → 📋 Cuenta
// por OT (parte 6; /api/finanzas/ot-clientes; reglas en
// app/lib/finanzasOtClientes.js).
//
// Cada OT del cliente con su valor (presupuesto, o materiales ÷ el % de
// materiales de Configuración, 30 % por defecto, marcado
// "⚠ Estimado"), lo cobrado y el saldo; los cobros sin OT restan del total.
// Cada OT con su casilla "Lleva IVA (21 %)" (201, 22/11; antes era una
// casilla para todas), todas las OT o desde una fecha, y la lista de OT
// estimadas para salir a buscar el presupuesto.
// 01/12: las entregadas, agrupadas por obra con el subtotal de cada obra.
// 22/11: las OT se separan en pendientes de entrega y entregadas (terminadas
// en el Plan), con su subtotal y cuánto del saldo es de cada grupo.
// 05/12: ComposicionOt puede recibir los datos ya leídos (useOtClientes) para
// que el título de la ficha del cliente muestre el saldo según sus OT.
// 10/12: los descuentos van debajo de lo cobrado ("🏷 Descuento $ X") y
// también restan del saldo.
import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { plata } from "../lib/finanzasOperaciones";
import { agruparPorObra, resumirCliente, textoPctEstimado } from "../lib/finanzasOtClientes";
import { Chip, Modal, Spinner } from "./ui";
import IvaOt from "./IvaOt";

const fechaCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");
const normal = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const MAX = 200;

/** Lo que el cliente debe con o sin IVA: "(sin IVA)", "(con IVA)" o "(2 OT con IVA)". */
export function textoIva(r) {
  if (!r.con_iva) return " (sin IVA)";
  if (r.con_iva === r.ots.length) return " (con IVA)";
  return ` (${r.con_iva} OT con IVA, las demás sin IVA)`;
}

/** Lo cobrado y, debajo, lo descontado (10/12). */
function CeldaCobrado({ x, negrita = false }) {
  return (
    <td className={`py-1 text-right font-mono ${negrita ? "font-semibold" : ""}`}>
      {x.cobrado ? plata(x.cobrado, "ARS") : ""}
      {x.descontado > 0 && <span className="block text-[12px] font-normal text-gypi-dim">🏷 Descuento {plata(x.descontado, "ARS")}</span>}
    </td>
  );
}

/** Marca en los datos leídos la casilla de IVA de una OT, para recalcular sin volver a leer. */
const conIvaDe = (d, cambio) => d && ({
  ...d,
  clientes: d.clientes.map((c) => ({ ...c, ots: c.ots.map((o) => (o.proyecto_id === cambio.id ? { ...o, lleva_iva: cambio.lleva_iva } : o)) })),
});

/**
 * La fecha de cada OT (01/12): la entregada, el día de su entrega (ENTREGA del
 * Plan); la pendiente, cuándo entró a Gypi y su entrega prevista.
 */
export function textoFechaOt(o) {
  if (o.entregada) return o.entrega ? `Entregada el ${fechaCorta(o.entrega)}` : "Entregada";
  const partes = [o.carga || o.fecha ? `Cargada el ${fechaCorta(o.carga || o.fecha)}` : "", o.prevista ? `entrega prevista ${fechaCorta(o.prevista)}` : ""];
  return partes.filter(Boolean).join(" · ");
}

function FilaOt({ o, pct, onIva }) {
  return (
    <tr className={`border-t border-gypi-border align-top ${o.estimado ? "bg-gypi-amber/15" : ""}`}>
      <td className="py-1">
        <span className="font-semibold">{o.ot}</span> {o.obra}
        {o.descripcion && <span className="block text-[12px] text-gypi-dim">{o.descripcion}</span>}
        <span className="block text-[12px] text-gypi-dim">{textoFechaOt(o)}</span>
        {o.estimado && <span className="block text-[12px] font-semibold text-gypi-amber-ink">⚠ Estimado: falta el presupuesto (materiales {plata(o.materiales, "ARS")} ÷ {textoPctEstimado(pct)}{o.sin_precio_materiales ? `; ${o.sin_precio_materiales} artículos sin precio` : ""})</span>}
        {o.sin_valor && <span className="block text-[12px] text-gypi-red">Sin presupuesto ni materiales con precio</span>}
        <IvaOt proyecto={{ id: o.proyecto_id, lleva_iva: o.lleva_iva }} compacto onGuardado={onIva} />
      </td>
      <td className="py-1 text-right font-mono">
        {plata(o.valor, "ARS")}
        {o.lleva_iva && o.iva > 0 && <span className="block text-[12px] text-gypi-dim">{plata(o.neto, "ARS")} + IVA</span>}
      </td>
      <CeldaCobrado x={o} />
      <td className="py-1 text-right font-mono font-semibold">{plata(o.saldo, "ARS")}</td>
    </tr>
  );
}

/** Título de cada grupo (22/11): entregadas y pendientes de entrega, con su subtotal. */
function GrupoOt({ titulo, g }) {
  return (
    <tr className="border-t-2 border-gypi-border bg-gypi-surf-lo">
      <td className="py-1 font-semibold">{titulo} ({g.n})</td>
      <td className="py-1 text-right font-mono font-semibold">{plata(g.valor, "ARS")}</td>
      <CeldaCobrado x={g} negrita />
      <td className="py-1 text-right font-mono font-semibold">{plata(g.valor - g.cobrado - (g.descontado || 0), "ARS")}</td>
    </tr>
  );
}

/** Subtotal de cada obra dentro de las entregadas (01/12). */
function ObraOt({ g }) {
  return (
    <tr className="border-t border-gypi-border">
      <td className="py-1 pl-2 font-semibold">🏗 {g.obra} <span className="font-normal text-gypi-dim">({g.n} OT)</span></td>
      <td className="py-1 text-right font-mono font-semibold">{plata(g.valor, "ARS")}</td>
      <CeldaCobrado x={g} negrita />
      <td className="py-1 text-right font-mono font-semibold">{plata(g.saldo, "ARS")}</td>
    </tr>
  );
}

function TablaOt({ r, pct, onIva }) {
  const entregadas = r.ots.filter((o) => o.entregada);
  const pendientes = r.ots.filter((o) => !o.entregada);
  return (
    <table className="w-full border-collapse text-[13px] mt-1" aria-label="OT del cliente">
      <thead>
        <tr className="text-left text-gypi-dim">
          <th className="py-1 font-semibold">OT</th>
          <th className="py-1 font-semibold text-right">Valor</th>
          <th className="py-1 font-semibold text-right">Cobrado</th>
          <th className="py-1 font-semibold text-right">Saldo</th>
        </tr>
      </thead>
      <tbody>
        {pendientes.length > 0 && <GrupoOt titulo="Pendientes de entrega" g={r.pendientes} />}
        {pendientes.map((o) => <FilaOt key={o.proyecto_id} o={o} pct={pct} onIva={onIva} />)}
        {entregadas.length > 0 && <GrupoOt titulo="Entregadas" g={r.entregadas} />}
        {agruparPorObra(entregadas, ["valor", "cobrado", "descontado", "saldo"]).map((g) => [
          <ObraOt key={`obra-${g.obra}`} g={g} />,
          ...g.ots.map((o) => <FilaOt key={o.proyecto_id} o={o} pct={pct} onIva={onIva} />),
        ])}
        {r.sin_ot > 0 && (
          <tr className="border-t border-gypi-border">
            <td className="py-1">{!r.descuento_sin_ot ? "Cobros sin OT" : r.descuento_sin_ot >= r.sin_ot ? "Descuentos sin OT" : `Cobros y descuentos sin OT (descuentos ${plata(r.descuento_sin_ot, "ARS")})`}</td>
            <td />
            <td className="py-1 text-right font-mono">{plata(r.sin_ot, "ARS")}</td>
            <td className="py-1 text-right font-mono font-semibold">-{plata(r.sin_ot, "ARS")}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

/** "De eso, $X es de OT entregadas y $Y de OT pendientes de entrega" (22/11). */
export function textoReparto(r) {
  if (!r?.entregadas || !r?.pendientes) return "";
  const partes = [`${plata(r.entregadas.saldo, "ARS")} de OT entregadas`, `${plata(r.pendientes.saldo, "ARS")} de OT pendientes de entrega`];
  return `De eso: ${partes.join(" y ")}${r.a_favor > 0.009 ? `; y ${plata(r.a_favor, "ARS")} cobrados de más` : ""}.`;
}

/**
 * En la ficha de un cliente: las OT que componen lo que falta cobrar (valor,
 * cobrado y saldo de cada una), cada OT con su IVA.
 */
/**
 * Lee la cuenta por OT de todos los clientes (/api/finanzas/ot-clientes).
 * Con leer=false no pide nada (ya la leyó quien la pasa por props); al cambiar
 * `version` la vuelve a leer (por ejemplo, después de cargar un cobro).
 * @returns {[object|null, Function, string|null]} [datos, setDatos, error]
 */
export function useOtClientes(leer = true, version = 0) {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!leer) return;
    apiFetch("/api/finanzas/ot-clientes")
      .then(async (res) => {
        const x = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(x.error || "No se pudo leer");
        setD(x);
      })
      .catch((e) => setError(e.message));
  }, [leer, version]);
  return [d, setD, error];
}

/** El resumen por OT de un cliente (o null si no está o no tiene OT). */
export function resumenOtDe(d, clave) {
  const c = (d?.clientes || []).find((x) => x.clave === clave);
  const r = c ? resumirCliente(c) : null;
  return r && r.ots.length ? r : null;
}

/**
 * ComposicionOt: las OT que componen la deuda del cliente. La ficha le pasa
 * `datos` = [d, setD, error] de useOtClientes para leer una sola vez (05/12:
 * el título de la ficha usa el mismo cálculo); sin `datos`, lee solo.
 */
export function ComposicionOt({ clave, datos }) {
  const propio = useOtClientes(!datos);
  const [d, setD, error] = datos || propio;
  const r = useMemo(() => resumenOtDe(d, clave), [d, clave]);
  if (error) return <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>;
  if (!d) return <Spinner size={18} />;
  if (!r) return <p className="m-0 text-[13px] text-gypi-dim">Este cliente no tiene OT en el Plan de trabajo.</p>;
  return (
    <div className="flex flex-col gap-2" aria-label="OT que componen la deuda">
      <div className="flex flex-wrap items-center gap-3">
        <p className="m-0">Según sus OT falta cobrar <b>{plata(r.saldo, "ARS")}</b>{textoIva(r)}</p>
      </div>
      <p className="m-0 text-[13px]">{textoReparto(r)}</p>
      <p className="m-0 text-[12px] text-gypi-dim">
        {r.ots.length} OT · Valor {plata(r.valor, "ARS")} · Cobrado {plata(r.cobrado, "ARS")}{r.descontado ? ` · Descuentos ${plata(r.descontado, "ARS")}` : ""}{r.estimadas ? ` · ⚠ ${r.estimadas} estimadas (sin presupuesto: materiales ÷ ${textoPctEstimado(d.materiales_pct)})` : ""}
      </p>
      <TablaOt r={r} pct={d.materiales_pct} onIva={(x) => setD((v) => conIvaDe(v, x))} />
    </div>
  );
}

export default function FinanzasOtClientes({ onCerrar }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [desde, setDesde] = useState("");
  const [vista, setVista] = useState("clientes");
  const [buscar, setBuscar] = useState("");

  useEffect(() => {
    apiFetch("/api/finanzas/ot-clientes")
      .then(async (res) => {
        const x = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(x.error || "No se pudo leer");
        setD(x);
      })
      .catch((e) => setError(e.message));
  }, []);

  const resumen = useMemo(() => (d?.clientes || [])
    .map((c) => ({ ...c, r: resumirCliente(c, { desde }) }))
    .filter((c) => c.r.ots.length)
    .sort((a, b) => b.r.saldo - a.r.saldo), [d, desde]);
  const estimadas = useMemo(() => resumen.flatMap((c) => c.r.ots.filter((o) => o.estimado || o.sin_valor).map((o) => ({ ...o, cliente: c.nombre }))), [resumen]);
  const b = normal(buscar);
  const lista = resumen.filter((c) => !b || normal(c.nombre).includes(b) || c.r.ots.some((o) => normal(o.ot).includes(b)));
  const total = resumen.reduce((s, c) => s + c.r.saldo, 0);
  const otConIva = resumen.reduce((s, c) => s + c.r.con_iva, 0);

  return (
    <Modal open onClose={onCerrar} title="Cuenta por OT" maxWidth={1080}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0 text-[13px] text-gypi-dim">
          Cada OT con su presupuesto (PRECIO del Plan, sin IVA; si tildás &quot;Lleva IVA (21 %)&quot; vale el precio × 1,21). Si no tiene, va el costo de materiales ÷ {textoPctEstimado(d?.materiales_pct)} (el % de materiales de Finanzas → Configuración), en amarillo. Se restan todos los cobros; los que no tienen OT restan del total del cliente. Es para seguir lo que falta cobrar: no cambia la contabilidad.
        </p>
        {!d && !error && <Spinner size={18} />}
        {d?.sin_deudores && <p className="m-0 text-[13px] text-gypi-amber-ink">Falta la cuenta &quot;Deudores por Ventas&quot; en el plan de cuentas: no se ven los cobros.</p>}
        {d && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-[13px]">OT desde <input type="date" className="g-input" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
              {desde && <button type="button" className="g-btn g-btn-secondary" onClick={() => setDesde("")}>Todas</button>}
            </div>
            <p className="m-0">Falta cobrar en total <b>{plata(total, "ARS")}</b>{otConIva ? ` (${otConIva} OT con IVA, las demás sin IVA)` : " (sin IVA)"}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Chip active={vista === "clientes"} onClick={() => setVista("clientes")}>Clientes ({resumen.length})</Chip>
              <Chip active={vista === "estimadas"} onClick={() => setVista("estimadas")}>⚠ OT sin presupuesto ({estimadas.length})</Chip>
              {vista === "clientes" && <input className="g-input flex-1 min-w-[160px]" aria-label="Buscar cliente u OT" placeholder="Buscar cliente u OT" value={buscar} onChange={(e) => setBuscar(e.target.value)} />}
            </div>
            <div className="max-h-[55vh] overflow-y-auto">
              {vista === "clientes" ? (
                <ul className="list-none m-0 p-0 flex flex-col gap-1.5" aria-label="Clientes por OT">
                  {lista.slice(0, MAX).map((c) => (
                    <li key={c.clave} className="border border-gypi-border rounded-lg px-3 py-2">
                      <details>
                        <summary className="cursor-pointer">
                          <span className="font-semibold">{c.nombre}</span>
                          <span className="float-right font-mono font-semibold">{plata(c.r.saldo, "ARS")}</span>
                          <span className="block text-[12px] text-gypi-dim">
                            {c.r.ots.length} OT · Valor {plata(c.r.valor, "ARS")} · Cobrado {plata(c.r.cobrado, "ARS")}{c.r.descontado ? ` · Descuentos ${plata(c.r.descontado, "ARS")}` : ""}{c.r.estimadas ? ` · ⚠ ${c.r.estimadas} estimadas` : ""}
                          </span>
                        </summary>
                        <TablaOt r={c.r} pct={d.materiales_pct} onIva={(x) => setD((v) => conIvaDe(v, x))} />
                      </details>
                    </li>
                  ))}
                </ul>
              ) : (
                <table className="w-full border-collapse text-[13px]" aria-label="OT sin presupuesto">
                  <thead>
                    <tr className="text-left text-gypi-dim"><th className="py-1">OT</th><th className="py-1">Cliente</th><th className="py-1 text-right">Estimado</th></tr>
                  </thead>
                  <tbody>
                    {estimadas.map((o) => (
                      <tr key={o.proyecto_id} className="border-t border-gypi-border">
                        <td className="py-1"><b>{o.ot}</b> {o.obra}</td>
                        <td className="py-1">{o.cliente}</td>
                        <td className="py-1 text-right font-mono">{o.sin_valor ? "Sin datos" : plata(o.valor, "ARS")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {vista === "clientes" && lista.length > MAX && <p className="text-[13px] text-gypi-dim">Hay {lista.length - MAX} más: usá el buscador.</p>}
            </div>
          </>
        )}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex justify-end"><button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>Cerrar</button></div>
      </div>
    </Modal>
  );
}
