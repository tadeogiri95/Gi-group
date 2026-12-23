'use client';
// app/components/FinanzasAjusteVarios.jsx — ⚖ Ajustar varios saldos (18/12,
// pedido de Tadeo). Se tildan varias cuentas corrientes (clientes o
// proveedores), cada una con el saldo en que tiene que quedar, y se anota un
// ajuste por cuenta, igual que el ⚖ de la ficha (reglas en
// app/lib/finanzasAjusteSaldo.js): contra "Ajuste de resultados de ejercicios
// anteriores", sin mover cajas ni el resultado del mes. Sirve sobre todo para
// cargar de una vez el saldo de varias cuentas que están en 0.
// 23/12: avisa si a un proveedor con facturas de los últimos 30 días se le
// baja el saldo: esas facturas quedan como pagadas y al pagarlas Gypi pide
// cargarlas otra vez (pasó con el ajuste del 18/12 y el CSV del S.O.S).
import { useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { conOpId, olvidarOp } from "../lib/operacionUnica";
import { hoyAr, plata } from "../lib/finanzasOperaciones";
import { MAX_AJUSTES_VARIOS, MAX_MOTIVO_AJUSTE, NOMBRE_CUENTA_AJUSTE, leerImporte } from "../lib/finanzasAjusteSaldo";
import { Chip, Modal } from "./ui";
import { useToast } from "./ui/Toast";
import { textoSaldoAjuste } from "./FinanzasAjusteSaldo";

const TEXTOS = {
  cliente: { url: "/api/finanzas/clientes", debe: "Nos debe", favor: "A favor del cliente", quien: "cliente", quienes: "clientes" },
  proveedor: { url: "/api/finanzas/proveedores", debe: "Le debemos", favor: "A favor nuestro", quien: "proveedor", quienes: "proveedores" },
};

const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const enCero = (saldo) => Math.abs(Number(saldo) || 0) < 0.01;

/** El saldo con signo que quedó escrito (null si no es un número). */
export function saldoEscrito(v) {
  const n = leerImporte(v?.importe);
  return n === null ? null : (v.sentido === "favor" ? -1 : 1) * Math.abs(n);
}

/**
 * @param {{ lado: "cliente"|"proveedor", filas: {clave: string, nombre: string, saldo: number}[], onCambiarLado?: (lado: "cliente"|"proveedor") => void, onCerrar: () => void, onHecho: () => void }} props
 *   filas[].saldo: el saldo de la contabilidad (cliente = lo que nos debe; proveedor = lo que le debemos).
 *   filas[].recientes: { n, total } facturas de los últimos 30 días (solo proveedores), para avisar.
 *   onCambiarLado: si viene (📒 Cuentas corrientes), arriba se elige entre clientes y proveedores.
 */
export default function AjusteVarios({ lado, filas = [], onCambiarLado, onCerrar, onHecho }) {
  const toast = useToast();
  const t = TEXTOS[lado];
  const [filtro, setFiltro] = useState("cero");
  const [buscar, setBuscar] = useState("");
  const [sel, setSel] = useState(() => new Map());
  const [todas, setTodas] = useState({ importe: "", sentido: "debe" });
  const [fecha, setFecha] = useState(hoyAr());
  const [motivo, setMotivo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  const cuantosCero = useMemo(() => filas.filter((f) => enCero(f.saldo)).length, [filas]);
  const visibles = useMemo(() => {
    const b = sinTildes(buscar).trim();
    return filas.filter((f) => (filtro === "cero" ? enCero(f.saldo) : true) && (!b || sinTildes(f.nombre).includes(b)));
  }, [filas, filtro, buscar]);
  const porClave = useMemo(() => new Map(filas.map((f) => [f.clave, f])), [filas]);

  const tildar = (clave, si) => setSel((m) => {
    const n = new Map(m);
    if (si) n.set(clave, n.get(clave) || { importe: todas.importe, sentido: todas.sentido });
    else n.delete(clave);
    return n;
  });
  const tildarVisibles = (si) => setSel((m) => {
    const n = new Map(m);
    for (const f of visibles.slice(0, MAX_AJUSTES_VARIOS)) {
      if (si) n.set(f.clave, n.get(f.clave) || { importe: todas.importe, sentido: todas.sentido });
      else n.delete(f.clave);
    }
    return n;
  });
  const cambiar = (clave, k) => (e) => setSel((m) => new Map(m).set(clave, { ...m.get(clave), [k]: e.target.value }));
  const ponerATodas = () => setSel((m) => new Map([...m.keys()].map((k) => [k, { ...todas }])));

  // Lo que va a pasar: cuántas se ajustan, cuáles ya tienen ese saldo y cuáles falta escribir
  const resumen = useMemo(() => {
    const r = { van: 0, sinCambio: 0, faltan: [], neto: 0, conFacturas: [] };
    for (const [clave, v] of sel) {
      const f = porClave.get(clave);
      if (!f) continue;
      const nuevo = saldoEscrito(v);
      if (nuevo === null) { r.faltan.push(f.nombre || "Sin nombre"); continue; }
      const dif = Math.round((nuevo - f.saldo) * 100) / 100;
      if (Math.abs(dif) < 0.01) r.sinCambio++;
      else {
        r.van++; r.neto += dif;
        // Le baja el saldo a quien tiene facturas recientes: esas facturas quedan como pagadas
        if (dif < 0 && f.recientes?.n) r.conFacturas.push(f);
      }
    }
    return r;
  }, [sel, porClave]);

  async function guardar() {
    setError(null);
    if (!sel.size) { setError(`Tildá al menos un ${t.quien}`); return; }
    if (sel.size > MAX_AJUSTES_VARIOS) { setError(`Son muchas cuentas juntas: hasta ${MAX_AJUSTES_VARIOS} por vez`); return; }
    if (resumen.faltan.length) { setError(`Falta escribir en cuánto queda: ${resumen.faltan.slice(0, 3).join(", ")}${resumen.faltan.length > 3 ? "…" : ""}`); return; }
    if (!resumen.van) { setError("Todas las cuentas tildadas ya tienen ese saldo: no hay nada que ajustar"); return; }
    if (motivo.trim().length < 3) { setError("Escribí el motivo del ajuste (queda en cada cuenta corriente)"); return; }
    const items = [...sel].map(([clave, v]) => ({ clave, saldo_nuevo: saldoEscrito(v) }));
    setGuardando(true);
    try {
      const canal = `fin-ajuste-varios-${lado}`;
      const res = await apiFetch(t.url, { method: "POST", body: JSON.stringify(conOpId(canal, { accion: "ajuste_saldo_varios", items, fecha, motivo })) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((d.errores?.length > 1 ? d.errores.slice(0, 3).join(" · ") : d.error) || "No se pudieron ajustar los saldos");
      olvidarOp(canal);
      const n = d.ajustados || 0;
      toast.success(`✅ ${n === 1 ? "1 saldo ajustado" : `${n} saldos ajustados`}${d.cuenta_creada ? `. Se creó la cuenta "${NOMBRE_CUENTA_AJUSTE}" (${d.cuenta_creada}).` : ""}`);
      onHecho();
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }

  const todasVisiblesTildadas = visibles.length > 0 && visibles.slice(0, MAX_AJUSTES_VARIOS).every((f) => sel.has(f.clave));

  return (
    <Modal open onClose={guardando ? () => {} : onCerrar} title="⚖ Ajustar varios saldos" maxWidth={720}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        {onCambiarLado && (
          <div className="flex flex-wrap gap-2" aria-label="Clientes o proveedores">
            <Chip active={lado === "cliente"} onClick={() => !guardando && onCambiarLado("cliente")}>👥 Clientes</Chip>
            <Chip active={lado === "proveedor"} onClick={() => !guardando && onCambiarLado("proveedor")}>🏭 Proveedores</Chip>
          </div>
        )}
        <p className="m-0 text-[12px] text-gypi-dim">
          Tildá los {t.quienes} y escribí en cuánto tiene que quedar cada cuenta. Se anota un ajuste por cuenta contra &quot;{NOMBRE_CUENTA_AJUSTE}&quot; (patrimonio): no mueve ninguna caja ni banco, no cambia el resultado del mes y cada ajuste se puede anular desde la cuenta corriente.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <Chip active={filtro === "cero"} onClick={() => setFiltro("cero")}>En 0 ({cuantosCero})</Chip>
          <Chip active={filtro === "todos"} onClick={() => setFiltro("todos")}>Todos ({filas.length})</Chip>
          <input className="g-input flex-1 min-w-[160px]" aria-label={`Buscar ${t.quien}`} placeholder={`Buscar ${t.quien}`} value={buscar} onChange={(e) => setBuscar(e.target.value)} />
          <button type="button" className="g-btn g-btn-secondary" disabled={!visibles.length} onClick={() => tildarVisibles(!todasVisiblesTildadas)}>
            {todasVisiblesTildadas ? "Destildar las que se ven" : "Tildar las que se ven"}
          </button>
        </div>

        <div className="flex flex-wrap items-end gap-2 p-2 rounded-lg border border-gypi-border bg-gypi-surface">
          <label className="flex flex-col gap-1 text-[13px] font-semibold flex-1 min-w-[140px]">
            El mismo saldo para todas las tildadas
            <input className="g-input w-full" inputMode="decimal" aria-label="Saldo para todas" value={todas.importe} onChange={(e) => setTodas((x) => ({ ...x, importe: e.target.value }))} placeholder="0,00" />
          </label>
          <select className="g-input" aria-label="Para qué lado (todas)" value={todas.sentido} onChange={(e) => setTodas((x) => ({ ...x, sentido: e.target.value }))}>
            <option value="debe">{t.debe}</option>
            <option value="favor">{t.favor}</option>
          </select>
          <button type="button" className="g-btn g-btn-secondary" disabled={!sel.size || leerImporte(todas.importe) === null} onClick={ponerATodas}>Poner en las {sel.size} tildadas</button>
        </div>

        <ul className="list-none m-0 p-0 flex flex-col gap-1 max-h-[45vh] overflow-y-auto" aria-label="Cuentas para ajustar">
          {visibles.slice(0, MAX_AJUSTES_VARIOS).map((f) => {
            const v = sel.get(f.clave);
            return (
              <li key={f.clave} className="flex flex-wrap items-center gap-2 px-2 py-1.5 rounded-lg border border-gypi-border bg-gypi-surface">
                <label className="flex items-center gap-2 flex-1 min-w-[180px] cursor-pointer">
                  <input type="checkbox" checked={!!v} onChange={(e) => tildar(f.clave, e.target.checked)} aria-label={`Ajustar ${f.nombre || "sin nombre"}`} />
                  <span className="flex flex-col min-w-0">
                    <span className="font-semibold truncate">{f.nombre || "Sin nombre"}</span>
                    <span className="text-[12px] text-gypi-dim">Hoy: {textoSaldoAjuste(lado, f.saldo)}{f.nota ? ` · ${f.nota}` : ""}
                      {f.recientes?.n ? ` · ${f.recientes.n === 1 ? "1 factura" : `${f.recientes.n} facturas`} de los últimos 30 días (${plata(f.recientes.total, "ARS")})` : ""}</span>
                  </span>
                </label>
                {v && (
                  <span className="flex items-center gap-1">
                    <input className="g-input w-[120px]" inputMode="decimal" aria-label={`Queda en (${f.nombre})`} value={v.importe} onChange={cambiar(f.clave, "importe")} placeholder="0,00" />
                    <select className="g-input" aria-label={`Para qué lado (${f.nombre})`} value={v.sentido} onChange={cambiar(f.clave, "sentido")}>
                      <option value="debe">{t.debe}</option>
                      <option value="favor">{t.favor}</option>
                    </select>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        {visibles.length > MAX_AJUSTES_VARIOS && <p className="m-0 text-[12px] text-gypi-dim">Hay {visibles.length - MAX_AJUSTES_VARIOS} más: usá el buscador.</p>}
        {!visibles.length && <p className="m-0 text-[13px] text-gypi-dim">{filtro === "cero" ? `Ningún ${t.quien} con saldo en 0.` : `Ningún ${t.quien} con ese nombre.`}</p>}

        <div className="flex flex-wrap gap-2">
          <label className="flex flex-col gap-1 text-[13px] font-semibold">Fecha de los ajustes<input type="date" className="g-input" value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold flex-1 min-w-[200px]">
            Motivo (queda en cada cuenta corriente)
            <input className="g-input" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={MAX_MOTIVO_AJUSTE} placeholder="Ej.: saldo inicial que faltaba cargar" />
          </label>
        </div>

        {sel.size > 0 && (
          <p role="status" className="m-0 text-[13px]">
            Tildadas: <b>{sel.size}</b> · Se ajustan <b>{resumen.van}</b>
            {resumen.sinCambio > 0 && <> · {resumen.sinCambio} ya {resumen.sinCambio === 1 ? "tiene" : "tienen"} ese saldo (se saltan)</>}
            {resumen.faltan.length > 0 && <> · Falta escribir el saldo de {resumen.faltan.length}</>}
            {resumen.van > 0 && <> · En total el saldo {resumen.neto >= 0 ? "sube" : "baja"} <b>{plata(Math.abs(resumen.neto), "ARS")}</b></>}
          </p>
        )}
        {resumen.conFacturas.length > 0 && (
          <p role="note" className="m-0 text-[13px] rounded-lg p-2 border border-gypi-amber/40 bg-gypi-amber/10 text-gypi-text">
            ⚠️ <b>{resumen.conFacturas.length === 1 ? "1 proveedor tiene" : `${resumen.conFacturas.length} proveedores tienen`} facturas de los últimos 30 días</b> ({resumen.conFacturas.slice(0, 3).map((f) => f.nombre).join(", ")}{resumen.conFacturas.length > 3 ? "…" : ""}).
            Si le bajás el saldo, esas facturas quedan como pagadas: cuando las pagues, elegí &quot;La factura ya está cargada&quot;. Si todavía se las debés, poné un saldo que las incluya.
          </p>
        )}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" disabled={guardando} onClick={onCerrar}>Cancelar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={guardando || !resumen.van} onClick={guardar}>
            {guardando ? "Guardando…" : resumen.van === 1 ? "Ajustar 1 cuenta" : `Ajustar ${resumen.van} cuentas`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
