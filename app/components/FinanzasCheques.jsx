'use client';
// app/components/FinanzasCheques.jsx — Finanzas → 🏦 Cheques (parte F2b, 1;
// migración 174; /api/finanzas/cheques; reglas en app/lib/finanzasCheques.js).
// Reemplaza R-CHEQUES y PREVISIÓN CHEQUES: los propios por debitar, los de
// terceros en cartera, el calendario por semana y el historial. Cada cambio
// (debitado, depositado, entregado, rechazado) genera su operación sola.
// 13/11 (parte 6 del plan de Tesorería): 📥 Subir listado del banco pone al
// día los e-cheq con el listado que baja el banco (FinanzasEcheqListado.jsx).
// Solo el rol Dueño (la pantalla ni aparece para los demás).
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { conOpId, olvidarOp } from "../lib/operacionUnica";
import { hoyAr, numero, plata } from "../lib/finanzasOperaciones";
import { emparejarProveedor } from "../lib/finanzasProveedores";
import {
  ACCIONES, SE_DESHACEN, BANCO_ECHEQ, ESTADOS_CHEQUE, NOMBRE_ACCION, TIPOS_CHEQUE, calendarioCheques, chequesDelLibro, cuentaBancoDe,
} from "../lib/finanzasCheques";
import { Chip, Modal, SelectBuscable, Spinner } from "./ui";
import { useToast } from "./ui/Toast";
import { fechaDebito } from "../lib/finanzasDiasHabiles";
import ElegirProveedor from "./FinanzasElegirProveedor";
import { VentanaAltaPersona } from "./AltaPersona";
import AvisoRepetidos, { repetidosDe } from "./FinanzasAvisoRepetidos";
import ListadoEcheq from "./FinanzasEcheqListado";
import BotonesExportar from "./FinanzasExportar";
import { informeCheques } from "../lib/finanzasInformesSueltos";
import FiltrosFinanzas from "./FiltrosFinanzas";
import { FILTROS_VACIOS, filtrarFilas } from "../lib/filtrosFinanzas";
import BotonCargar from "./FinanzasCargar";
import { tomarFiltro } from "../lib/filtroPendiente";

/** Lo que ofrece ➕ Cargar en Cheques: los dos cheques, y el pago o el cobro que pueden traer uno. */
export const DOCUMENTOS_CHEQUES = ["cheque_propio", "cheque_tercero", "pago", "cobro"];

const fechaCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");
const normal = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const MAX_LISTA = 300;

async function postCheques(body) {
  const res = await apiFetch("/api/finanzas/cheques", { method: "POST", body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(d.error || "No se pudo guardar"), { status: res.status, datos: d });
  return d;
}

function campo(label, input) {
  return <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-text">{label}{input}</label>;
}

const diasA = (f, hoy) => Math.round((Date.parse(`${f}T12:00:00Z`) - Date.parse(`${hoy}T12:00:00Z`)) / 86400000);
function cuando(f, hoy) {
  const d = diasA(f, hoy);
  if (d < 0) return { texto: `venció hace ${-d} día${d === -1 ? "" : "s"}`, clase: "text-gypi-red font-semibold" };
  if (d === 0) return { texto: "hoy", clase: "text-gypi-red font-semibold" };
  if (d === 1) return { texto: "mañana", clase: "text-gypi-amber-ink font-semibold" };
  return { texto: `en ${d} días`, clase: "text-gypi-dim" };
}

/* ─── Cliente que dio el cheque (etapa 2, 14/11) ─────────────────────── */

/** El cliente de la lista de Finanzas, con "➕ Nuevo cliente" al final. */
function ElegirCliente({ value, onChange, clientes = [], vacio = "Elegí el cliente", ...rest }) {
  const [alta, setAlta] = useState(null);
  const [extra, setExtra] = useState([]);
  const lista = [...clientes, ...extra.filter((x) => !clientes.some((c) => Number(c.id) === Number(x.id)))]
    .filter((c) => !c.unido_a && (c.activo !== false || String(c.id) === String(value)));
  return (
    <>
      <SelectBuscable className="g-input w-full" {...rest} value={value} onChange={onChange}
        nuevo={{ etiqueta: "Nuevo cliente", onElegir: (nombre) => setAlta({ nombre }) }}>
        <option value="">{vacio}</option>
        {lista.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
      </SelectBuscable>
      <VentanaAltaPersona abierta={!!alta} onCerrar={() => setAlta(null)} nombre={alta?.nombre || ""} rol="cliente"
        onCreada={(p) => {
          if (!p?.cliente_id) return;
          setExtra((x) => [...x, { id: p.cliente_id, nombre: p.nombre, activo: true }]);
          onChange({ target: { value: String(p.cliente_id) } });
        }} />
    </>
  );
}

/* ─── Nuevo cheque ───────────────────────────────────────────────────── */

/**
 * El formulario de un cheque nuevo. C1 (07/12): también se abre desde ➕ Cargar
 * en cualquier pantalla (FinanzasCargar.jsx), con lo que se sabe ya puesto
 * (inicial: proveedor_id, cliente_id, cuenta_banco).
 */
export function NuevoCheque({ clase, datos, inicial = {}, onCerrar, onGuardado }) {
  const toast = useToast();
  const bancos = datos.tesoreria.filter((t) => t.tipo === "banco" && t.activa !== false);
  const [f, setF] = useState(() => {
    const banco = clase === "propio" && bancos.some((t) => t.cuenta === inicial.cuenta_banco) ? inicial.cuenta_banco : "";
    return {
      tipo: "echeq_diferido", banco: clase === "propio" ? BANCO_ECHEQ : "", numero: "", importe: "", fecha_emision: hoyAr(), fecha_pago: "",
      proveedor_id: clase === "propio" && inicial.proveedor_id ? String(inicial.proveedor_id) : "",
      cliente_id: clase !== "propio" && inicial.cliente_id ? String(inicial.cliente_id) : "",
      librador: "", cuenta_banco: clase === "propio" ? banco || cuentaBancoDe(BANCO_ECHEQ, datos.tesoreria) || "" : "", notas: "",
    };
  });
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const set = (k) => (e) => { setYa(null); setF((x) => ({ ...x, [k]: e.target.value })); };

  // 22/12 (T4): el mismo cheque ya entró por otro camino
  const [ya, setYa] = useState(null);

  async function guardar(extra = {}) {
    setError(null);
    setYa(null);
    const importe = numero(f.importe);
    if (!(importe > 0)) { setError("Revisá el importe"); return; }
    setGuardando(true);
    try {
      // H2e (07/12): con número de operación, un doble toque no carga el cheque dos veces
      await postCheques(conOpId("fin-cheque", { accion: "crear", ...extra, cheque: { ...f, clase, importe, proveedor_id: f.proveedor_id ? Number(f.proveedor_id) : null, cliente_id: f.cliente_id ? Number(f.cliente_id) : null } }));
      olvidarOp("fin-cheque");
      toast.success(clase === "propio" ? "Cheque guardado: la deuda del proveedor bajó" : "Cheque recibido guardado");
      onGuardado();
    } catch (e) {
      if (e.datos?.cheque_repetido) setYa(e.datos.cheque_repetido);
      else setError(e.message);
      setGuardando(false);
    }
  }

  return (
    <Modal open onClose={onCerrar} title={clase === "propio" ? "Cheque propio a un proveedor" : "Cheque recibido"} maxWidth={560}>
      <div className="flex flex-col gap-3">
        {campo("Tipo", (
          <SelectBuscable className="g-input w-full" aria-label="Tipo de cheque" value={f.tipo} onChange={set("tipo")}>
            {Object.entries(TIPOS_CHEQUE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </SelectBuscable>
        ))}
        {clase === "propio" ? (
          <>
            {campo("Proveedor", (
              <ElegirProveedor aria-label="Proveedor" value={f.proveedor_id} proveedores={datos.proveedores} onChange={set("proveedor_id")} />
            ))}
            {campo("Banco que lo debita", (
              <SelectBuscable className="g-input w-full" aria-label="Banco que lo debita" value={f.cuenta_banco} onChange={set("cuenta_banco")}>
                <option value="">Elegí el banco</option>
                {bancos.map((t) => <option key={t.cuenta} value={t.cuenta}>{t.nombre}</option>)}
              </SelectBuscable>
            ))}
          </>
        ) : (
          <>
            {campo("Cliente que lo dio", <ElegirCliente aria-label="Cliente que lo dio" value={f.cliente_id} clientes={datos.clientes || []} onChange={set("cliente_id")} />)}
            {campo("Librador (quien lo firmó)", <input className="g-input w-full" aria-label="Librador" value={f.librador} maxLength={120} onChange={set("librador")} />)}
          </>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {campo("Banco del cheque", <input className="g-input w-full" aria-label="Banco del cheque" value={f.banco} maxLength={60} onChange={set("banco")} />)}
          {campo("Número", <input className="g-input w-full" aria-label="Número del cheque" value={f.numero} maxLength={40} onChange={set("numero")} />)}
          {campo("Importe", <input className="g-input w-full" aria-label="Importe" inputMode="decimal" value={f.importe} onChange={set("importe")} placeholder="0,00" />)}
          {campo("Vence el", <input type="date" className="g-input w-full" aria-label="Fecha de pago" value={f.fecha_pago} onChange={set("fecha_pago")} />)}
          {campo("Fecha de emisión", <input type="date" className="g-input w-full" aria-label="Fecha de emisión" value={f.fecha_emision} onChange={set("fecha_emision")} />)}
        </div>
        {campo("Notas", <input className="g-input w-full" aria-label="Notas" value={f.notas} maxLength={300} onChange={set("notas")} />)}
        {ya && (
          <div role="alert" className="p-3 rounded-lg border border-gypi-red/40 bg-gypi-red/10 text-[13px] text-gypi-text flex flex-col gap-2">
            <p className="m-0 font-semibold text-gypi-red">⚠ El cheque N° {ya.numero} por ese importe ya está cargado</p>
            <p className="m-0">{ya.como[0].toUpperCase() + ya.como.slice(1)}, vence el {fechaCorta(ya.fecha_pago)}, está {ya.estado.toLowerCase()}. {ya.falta_pago ? "Le falta el pago al proveedor: registralo en ese y no se repite." : "No hace falta cargarlo de nuevo."}</p>
            <div className="flex flex-wrap gap-2">
              {ya.falta_pago && <button type="button" className="g-btn g-btn-primary" disabled={guardando} onClick={() => guardar({ usar_cheque: ya.id })}>Es el mismo: registrar el pago</button>}
              <button type="button" className="g-btn g-btn-secondary" disabled={guardando} onClick={() => guardar({ confirmar_cheque: true })}>Es otro distinto, cargarlo igual</button>
            </div>
          </div>
        )}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={guardando || Boolean(ya)} onClick={() => guardar()}>{guardando ? "Guardando…" : "Guardar cheque"}</button>
        </div>
      </div>
    </Modal>
  );
}

/* ─── Detalle y cambio de estado ─────────────────────────────────────── */

function Detalle({ ch, datos, onCerrar, onCambiado }) {
  const toast = useToast();
  const [accion, setAccion] = useState(null);
  const [fecha, setFecha] = useState(hoyAr());
  const [cuenta, setCuenta] = useState(ch.cuenta_banco || (ch.clase === "propio" ? cuentaBancoDe(ch.banco, datos.tesoreria) || "" : ""));
  const [proveedor, setProveedor] = useState("");
  const [cliente, setCliente] = useState(ch.cliente_id ? String(ch.cliente_id) : "");
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const acciones = ACCIONES[ch.clase]?.[ch.estado] || [];
  const bancos = datos.tesoreria.filter((t) => t.tipo === "banco" && t.activa !== false);
  const prov = datos.proveedores.find((p) => Number(p.id) === Number(ch.proveedor_id));
  const fila = (k, v) => (v ? <div className="flex justify-between gap-3 py-1 border-t border-gypi-border text-[13px]"><span className="text-gypi-dim">{k}</span><span className="text-right">{v}</span></div> : null);

  // 14/11: el cliente que dio el cheque, para que sume en su cuenta corriente
  async function guardarCliente() {
    setError(null);
    setGuardando(true);
    try {
      await postCheques({ accion: "cliente", id: ch.id, cliente_id: cliente ? Number(cliente) : null });
      toast.success(cliente ? "Listo: el cheque suma en la cuenta corriente del cliente" : "Cheque sin cliente");
      onCambiado();
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }

  // 19/11: deshacer el último cambio (un cheque marcado por error)
  const [deshacer, setDeshacer] = useState(null);
  async function probarDeshacer() {
    setError(null);
    setGuardando(true);
    try {
      const r = await postCheques({ accion: "deshacer", id: ch.id, probar: true });
      setDeshacer(r);
    } catch (e) {
      setError(e.message);
    }
    setGuardando(false);
  }
  async function confirmarDeshacer() {
    setError(null);
    setGuardando(true);
    try {
      await postCheques({ accion: "deshacer", id: ch.id });
      toast.success(`↩ Listo: el cheque volvió a ${ESTADOS_CHEQUE[deshacer.a]?.nombre.toLowerCase() || "como estaba"}`);
      onCambiado();
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }

  // 19/11: un "propio" que en realidad es de terceros (un e-cheq recibido)
  const [aTerceros, setATerceros] = useState(false);
  async function confirmarTerceros() {
    setError(null);
    setGuardando(true);
    try {
      await postCheques({ accion: "a_terceros", id: ch.id });
      toast.success("Listo: el cheque está en la cartera de terceros. Ahora podés marcarlo entregado a un proveedor.");
      onCambiado();
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }

  // 13/11: el débito o el depósito ya está en el banco (de un extracto o a mano)
  const [repetidos, setRepetidos] = useState(null);
  async function confirmar(extra = {}) {
    setError(null);
    setGuardando(true);
    try {
      await postCheques({ accion: "cambiar", id: ch.id, a: accion, fecha, cuenta_banco: cuenta || null, proveedor_id: proveedor ? Number(proveedor) : null, ...extra });
      toast.success(extra.usar_operacion ? "✅ Cheque unido al movimiento que ya estaba en el banco" : `Cheque ${accion === "anular" ? "anulado" : NOMBRE_ACCION[accion].toLowerCase()}`);
      onCambiado();
    } catch (e) {
      const rep = repetidosDe(e.status, e.datos);
      if (rep) setRepetidos(rep);
      else setError(e.message);
      setGuardando(false);
    }
  }

  return (
    <Modal open onClose={onCerrar} title={`${TIPOS_CHEQUE[ch.tipo]}${ch.numero ? ` N° ${ch.numero}` : ""}`} maxWidth={520}>
      <div className="flex flex-col gap-2 text-gypi-text">
        <p className="m-0 text-[20px] font-bold">{plata(ch.importe, "ARS")}</p>
        <p className="m-0 text-[13px] text-gypi-dim">{ESTADOS_CHEQUE[ch.estado]?.nombre} · vence el {fechaCorta(ch.fecha_pago)}</p>
        <div>
          {fila("Banco", ch.banco)}
          {fila(ch.clase === "propio" ? "Para" : "Recibido de", ch.clase === "propio" ? prov?.nombre || ch.beneficiario : ch.recibido_de)}
          {fila("Librador", ch.clase === "tercero" ? ch.librador : null)}
          {fila("Entregado a", ch.entregado_a)}
          {fila("Emitido", fechaCorta(ch.fecha_emision))}
          {fila("Notas", ch.notas)}
        </div>
        {ch.clase === "tercero" && ch.estado !== "anulado" && !accion && (
          <div className="flex flex-col gap-1">
            {campo(ch.cliente_id ? "Cliente" : "¿De qué cliente es? (para su cuenta corriente)", (
              <ElegirCliente aria-label="Cliente del cheque" value={cliente} clientes={datos.clientes || []} onChange={(e) => setCliente(e.target.value)} />
            ))}
            {cliente !== (ch.cliente_id ? String(ch.cliente_id) : "") && (
              <button type="button" className="g-btn g-btn-primary self-end" disabled={guardando} onClick={guardarCliente}>{guardando ? "Guardando…" : "Guardar cliente"}</button>
            )}
            {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
          </div>
        )}
        {!accion && acciones.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-2">
            {acciones.map((a) => (
              <button key={a} type="button" className={`g-btn ${a === "anular" || a === "rechazado" ? "g-btn-secondary" : "g-btn-primary"} flex-1`} onClick={() => setAccion(a)}>{NOMBRE_ACCION[a]}</button>
            ))}
          </div>
        )}
        {!accion && SE_DESHACEN.includes(ch.estado) && (
          deshacer ? (
            <div className="flex flex-col gap-2 mt-2 p-3 rounded-[10px] border border-gypi-border">
              <p className="m-0 text-[14px] font-semibold">↩ Deshacer: {ESTADOS_CHEQUE[ch.estado]?.nombre}</p>
              <p className="m-0 text-[13px]">{deshacer.texto}</p>
              <p className="m-0 text-[12px] text-gypi-dim">Queda anotado en el cheque quién lo deshizo. Después podés marcarlo como corresponde.</p>
              {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
              <div className="flex gap-2">
                <button type="button" className="g-btn g-btn-secondary flex-1" onClick={() => { setDeshacer(null); setError(null); }}>Volver</button>
                <button type="button" className="g-btn g-btn-primary flex-1" disabled={guardando} onClick={confirmarDeshacer}>{guardando ? "Guardando…" : "Sí, deshacer"}</button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-1 mt-2">
              <button type="button" className="g-btn g-btn-secondary" disabled={guardando} onClick={probarDeshacer}>↩ Deshacer &quot;{ESTADOS_CHEQUE[ch.estado]?.nombre}&quot;</button>
              <p className="m-0 text-[12px] text-gypi-dim">Si lo marcaste por error, vuelve a como estaba antes y su movimiento se anula.</p>
              {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
            </div>
          )
        )}
        {!accion && ch.clase === "propio" && ch.estado === "pendiente" && ch.origen !== "pago" && (
          aTerceros ? (
            <div className="flex flex-col gap-2 mt-2 p-3 rounded-[10px] border border-gypi-border">
              <p className="m-0 text-[14px] font-semibold">¿Es un cheque de terceros?</p>
              <p className="m-0 text-[13px]">Si este cheque no lo firmó la empresa (te lo dio un cliente), pasa a <b>En cartera</b>. Después lo marcás <b>Entregado a un proveedor</b> o <b>Depositado</b>.</p>
              {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
              <div className="flex gap-2">
                <button type="button" className="g-btn g-btn-secondary flex-1" onClick={() => { setATerceros(false); setError(null); }}>Volver</button>
                <button type="button" className="g-btn g-btn-primary flex-1" disabled={guardando} onClick={confirmarTerceros}>{guardando ? "Guardando…" : "Sí, es de terceros"}</button>
              </div>
            </div>
          ) : (
            <button type="button" className="g-btn g-btn-secondary mt-1" onClick={() => setATerceros(true)}>No es mío: es un cheque de terceros</button>
          )
        )}
        {accion && (
          <div className="flex flex-col gap-2 mt-2 p-3 rounded-[10px] border border-gypi-border">
            <p className="m-0 text-[14px] font-semibold">{NOMBRE_ACCION[accion]}</p>
            {campo("Fecha", <input type="date" className="g-input w-full" aria-label="Fecha del cambio" value={fecha} onChange={(e) => setFecha(e.target.value)} />)}
            {(accion === "debitado" || accion === "depositado") && campo(accion === "debitado" ? "Banco que lo debitó" : "Banco donde lo depositaste", (
              <SelectBuscable className="g-input w-full" aria-label="Banco" value={cuenta} onChange={(e) => setCuenta(e.target.value)}>
                <option value="">Elegí el banco</option>
                {bancos.map((t) => <option key={t.cuenta} value={t.cuenta}>{t.nombre}</option>)}
              </SelectBuscable>
            ))}
            {accion === "entregado" && campo("Proveedor", (
              <ElegirProveedor aria-label="Proveedor que lo recibe" value={proveedor} proveedores={datos.proveedores} onChange={(e) => setProveedor(e.target.value)} />
            ))}
            {accion === "anular" && <p className="m-0 text-[13px] text-gypi-dim">El cheque queda anulado y su operación también. No se borra.</p>}
            {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
            {repetidos ? (
              <>
                <p className="m-0 text-[13px]">Si el banco ya trajo este {accion === "debitado" ? "débito" : "depósito"}, tocá <b>Es este</b>: el cheque queda {NOMBRE_ACCION[accion].toLowerCase()} con ese movimiento y no se carga otro.</p>
                <AvisoRepetidos repetidos={repetidos} ocupado={guardando} onUsar={(id) => confirmar({ usar_operacion: id })} textoUsar="Es este"
                  textoIgual="Es otro distinto, cargarlo igual" onCargarIgual={() => confirmar({ confirmar_repetido: true })} onCancelar={() => setRepetidos(null)} />
              </>
            ) : (
              <div className="flex gap-2">
                <button type="button" className="g-btn g-btn-secondary flex-1" onClick={() => { setAccion(null); setError(null); }}>Volver</button>
                <button type="button" className="g-btn g-btn-primary flex-1" disabled={guardando} onClick={() => confirmar()}>{guardando ? "Guardando…" : "Confirmar"}</button>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ─── Copiar del libro ───────────────────────────────────────────────── */

async function leerRCheques(file) {
  const { hojasXlsx, leerHojaXlsx } = await import("../lib/leerXlsx");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const hoja = hojasXlsx(bytes).find((n) => normal(n) === "RCHEQUES");
  return hoja ? leerHojaXlsx(bytes, hoja, { maxFilas: 20000, maxCols: 30 }) || [] : null;
}

function CopiarLibro({ datos, onCerrar, onCopiados }) {
  const toast = useToast();
  const [grilla, setGrilla] = useState(null);
  const [empresa, setEmpresa] = useState("");
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const r = useMemo(() => (grilla ? chequesDelLibro(grilla, { empresa }) : null), [grilla, empresa]);
  const filas = useMemo(() => (r?.filas || []).map((f) => ({
    ...f,
    // A qué proveedor de Gypi va: el beneficiario del propio o a quién se entregó
    proveedor_id: emparejarProveedor(f.clase === "propio" ? f.beneficiario : f.entregado_a, datos.proveedores)?.id || null,
    cuenta_banco: f.clase === "propio" ? cuentaBancoDe(f.banco, datos.tesoreria) : null,
  })), [r, datos]);
  const cuenta = (pred) => filas.filter(pred);

  async function abrir(file) {
    if (!file) return;
    setError(null);
    try {
      const g = await leerRCheques(file);
      if (!g) throw new Error("El archivo no tiene la hoja R-CHEQUES.");
      setGrilla(g);
    } catch (e) {
      setError(e.message || "No se pudo leer el archivo");
    }
  }
  async function copiar() {
    setGuardando(true);
    setError(null);
    try {
      const d = await postCheques({ accion: "copiar_libro", filas });
      toast.success(`Copiados ${d.copiados} cheques${d.repetidos ? ` (${d.repetidos} ya estaban)` : ""}`);
      onCopiados();
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }
  const resumen = (l) => `${l.length} por ${plata(l.reduce((s, f) => s + f.importe, 0), "ARS")}`;

  return (
    <Modal open onClose={onCerrar} title="Copiar cheques del libro" maxWidth={560}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0">Subí el libro (.xlsx). Se copian los cheques ACTIVO y ENTREGADO de R-CHEQUES, sin tocar las cuentas (eso ya está en el libro). Los que ya copiaste no se repiten.</p>
        <label className="g-btn g-btn-secondary cursor-pointer self-start">
          {grilla ? "Elegir otro archivo" : "📂 Subir el libro"}
          <input type="file" accept=".xlsx,.xlsm" className="sr-only" aria-label="Subir el libro contable" onChange={(e) => { abrir(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {(error || r?.error) && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error || r.error}</p>}
        {r && !r.error && (
          <>
            {campo("Nombre de la empresa en los cheques (para saber cuáles son propios)", <input className="g-input w-full" aria-label="Nombre de la empresa" value={empresa || r.empresa} onChange={(e) => setEmpresa(e.target.value)} />)}
            <ul className="m-0 pl-5 text-[13px]" aria-label="Lo que se copia">
              <li>Propios por debitar: {resumen(cuenta((f) => f.clase === "propio"))}</li>
              <li>De terceros en cartera: {resumen(cuenta((f) => f.estado === "en_cartera"))}</li>
              <li>De terceros entregados: {resumen(cuenta((f) => f.estado === "entregado"))}</li>
            </ul>
          </>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={!filas.length || guardando} onClick={copiar}>{guardando ? "Copiando…" : `Copiar ${filas.length} cheques`}</button>
        </div>
      </div>
    </Modal>
  );
}

/* ─── Pantalla ───────────────────────────────────────────────────────── */
/* ─── El mismo cheque cargado dos veces (22/12, T4) ──────────────────── */

const ENTRO = { listado: "listado del banco", libro: "libro", manual: "a mano", pago: "orden de pago" };

/** Los cheques que entraron por dos caminos: queda uno con los datos de los dos. */
function ChequesDuplicados({ duplicados, onCerrar, onHecho }) {
  const toast = useToast();
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState(null);
  const seguros = duplicados.filter((r) => !r.motivo);
  const aMano = duplicados.filter((r) => r.motivo);
  async function unir() {
    setOcupado(true);
    setError(null);
    try {
      const d = await postCheques({ accion: "unir_duplicados" });
      toast.success(`✅ ${d.unidos === 1 ? "Se unió 1 cheque" : `Se unieron ${d.unidos} cheques`}`);
      if (d.errores?.length) toast.info(d.errores[0]);
      onHecho();
    } catch (e) {
      setError(e.message);
      setOcupado(false);
    }
  }
  const datos = (r) => (
    <span className="flex flex-wrap gap-x-2">
      <b className="font-mono">{plata(r.importe, "ARS")}</b>
      <span>Cheque N° {r.numero}</span>
      {r.quien && <span className="text-gypi-dim">{r.quien}</span>}
      <span className="text-gypi-dim">({r.origenes.map((o) => ENTRO[o] || o).join(" y ")})</span>
    </span>
  );
  return (
    <Modal open onClose={ocupado ? () => {} : onCerrar} title="Cheques cargados dos veces" maxWidth={680}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0 text-[13px] text-gypi-dim">
          Es el mismo cheque que entró por dos caminos. Queda uno solo, con los datos de los dos. La copia y su movimiento se anulan (no se borran).
        </p>
        {seguros.length > 0 && (
          <ul className="list-none m-0 p-0 flex flex-col gap-2" aria-label="Cheques para unir">
            {seguros.map((r) => (
              <li key={r.id} className="text-[13px] border-b border-gypi-border pb-2">
                {datos(r)}
                {r.anula.map((o) => <span key={o.id} className="block text-gypi-red">Se anula el movimiento repetido del {fechaCorta(o.fecha)}</span>)}
                {!r.anula.length && <span className="block text-gypi-dim">Solo se une: no cambia ningún movimiento</span>}
                {r.saldo_ajustado && <span className="block text-gypi-dim">El saldo del proveedor no cambia, porque ya lo ajustaste después: se suma un ajuste por el mismo importe</span>}
              </li>
            ))}
          </ul>
        )}
        {aMano.length > 0 && (
          <ul className="list-none m-0 p-0 flex flex-col gap-2" aria-label="Cheques para revisar a mano">
            {aMano.map((r) => <li key={r.id} className="text-[13px] border-b border-gypi-border pb-2">{datos(r)}<span className="block text-gypi-amber-ink">Revisalo a mano: {r.motivo}</span></li>)}
          </ul>
        )}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" disabled={ocupado} onClick={onCerrar}>Cerrar</button>
          {seguros.length > 0 && <button type="button" className="g-btn g-btn-primary" disabled={ocupado} onClick={unir}>{ocupado ? "Uniendo…" : seguros.length === 1 ? "Unir el repetido" : `Unir los ${seguros.length} repetidos`}</button>}
        </div>
      </div>
    </Modal>
  );
}

/* ─── E-cheq sin su pago al proveedor (22/12) ────────────────────────── */

/** Los e-cheq que entraron sin el pago: se registra el de los tildados. */
function ChequesSinPago({ lista, proveedores, onCerrar, onHecho }) {
  const toast = useToast();
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState(null);
  const [no, setNo] = useState(() => new Set());
  const [elegido, setElegido] = useState({});
  const nombres = new Map(proveedores.map((p) => [Number(p.id), p.nombre]));
  const provDe = (c) => c.proveedor_id || Number(elegido[c.id]) || null;
  const van = lista.filter((c) => !no.has(c.id) && provDe(c));
  const tildar = (id) => setNo((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  async function registrar() {
    setOcupado(true);
    setError(null);
    try {
      const d = await postCheques({ accion: "registrar_pagos", items: van.map((c) => ({ id: c.id, proveedor_id: provDe(c) })) });
      toast.success(`✅ ${d.registrados === 1 ? "Se registró 1 pago" : `Se registraron ${d.registrados} pagos`}`);
      if (d.errores?.length) toast.info(d.errores[0]);
      onHecho();
    } catch (e) {
      setError(e.message);
      setOcupado(false);
    }
  }
  return (
    <Modal open onClose={ocupado ? () => {} : onCerrar} title="E-cheq sin su pago al proveedor" maxWidth={680}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0 text-[13px] text-gypi-dim">
          Estos e-cheq están en el banco, pero en Gypi no está el pago al proveedor. Al registrarlo pasan a contar como e-cheq a pagar. Destildá los que no quieras registrar.
        </p>
        <ul className="list-none m-0 p-0 flex flex-col gap-2" aria-label="E-cheq sin pago">
          {lista.map((c) => {
            const quien = nombres.get(Number(provDe(c))) || c.beneficiario || "Sin nombre";
            return (
              <li key={c.id} className="text-[13px] border-b border-gypi-border pb-2">
                <label className="flex items-start gap-2 min-h-[44px] cursor-pointer">
                  <input type="checkbox" className="mt-1" checked={!no.has(c.id) && Boolean(provDe(c))} disabled={ocupado || !provDe(c)} onChange={() => tildar(c.id)} aria-label={`Registrar el pago del cheque ${c.numero || c.id}`} />
                  <span className="flex-1 min-w-0">
                    <span className="flex flex-wrap gap-x-2">
                      <b className="font-mono">{plata(c.importe, "ARS")}</b>
                      <span className="font-semibold">{quien}</span>
                      <span className="text-gypi-dim">N° {c.numero || "—"} · {c.estado === "debitado" ? "ya debitado, vencía" : "vence"} el {fechaCorta(c.fecha_pago)}</span>
                    </span>
                    {provDe(c) && (c.saldo_ajustado
                      ? <span className="block text-gypi-dim">La deuda con el proveedor no cambia: ya ajustaste su saldo después</span>
                      : <span className="block text-gypi-amber-ink">Baja la deuda con el proveedor, salvo que ya hayas ajustado su saldo</span>)}
                  </span>
                </label>
                {!c.proveedor_id && (
                  <ElegirProveedor value={elegido[c.id] || ""} onChange={(e) => setElegido((x) => ({ ...x, [c.id]: e.target.value }))} proveedores={proveedores} vacio="Elegí el proveedor" disabled={ocupado} aria-label={`Proveedor del cheque ${c.numero || c.id}`} />
                )}
              </li>
            );
          })}
        </ul>
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="mr-auto text-[13px]">Total: <b className="font-mono">{plata(van.reduce((s, c) => s + (Number(c.importe) || 0), 0), "ARS")}</b></span>
          <button type="button" className="g-btn g-btn-secondary" disabled={ocupado} onClick={onCerrar}>Cerrar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={ocupado || !van.length} onClick={registrar}>{ocupado ? "Registrando…" : van.length === 1 ? "Registrar 1 pago" : `Registrar ${van.length} pagos`}</button>
        </div>
      </div>
    </Modal>
  );
}

/* ─── La cuenta E-cheq a pagar contra los cheques (22/12) ────────────── */

function AjustarCuentaEcheq({ cuenta, onCerrar, onHecho }) {
  const toast = useToast();
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState(null);
  async function ajustar() {
    setOcupado(true);
    setError(null);
    try {
      await postCheques(conOpId("cheques-cuenta-echeq", { accion: "ajustar_cuenta_echeq", diferencia: cuenta.diferencia }));
      olvidarOp("cheques-cuenta-echeq");
      toast.success("✅ La cuenta quedó igual a tus e-cheq por debitar");
      onHecho();
    } catch (e) {
      setError(e.message);
      setOcupado(false);
    }
  }
  const renglon = (t, n) => <div className="flex justify-between gap-3"><dt>{t}</dt><dd className="m-0 font-mono font-semibold">{plata(n, "ARS")}</dd></div>;
  return (
    <Modal open onClose={ocupado ? () => {} : onCerrar} title="Ajustar E-cheq a pagar" maxWidth={520}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <dl className="m-0 flex flex-col gap-1">
          {renglon("Tus e-cheq por debitar", cuenta.deberia)}
          {renglon("Lo que dice la cuenta", cuenta.saldo)}
          {renglon("Ajuste", cuenta.diferencia)}
        </dl>
        <p className="m-0 text-[13px] text-gypi-dim">
          Se carga un solo ajuste con fecha de hoy. No cambia los bancos, la deuda con los proveedores ni el resultado del mes. Se puede anular desde Movimientos.
        </p>
        <p className="m-0 text-[13px] text-gypi-amber-ink">
          Si subiste el extracto y todavía no el listado de e-cheq, subí primero el listado: la diferencia puede ser un cheque que ya se debitó.
        </p>
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" disabled={ocupado} onClick={onCerrar}>Cerrar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={ocupado} onClick={ajustar}>{ocupado ? "Ajustando…" : "Ajustar la cuenta"}</button>
        </div>
      </div>
    </Modal>
  );
}

/* ─── Débitos o depósitos dos veces (16/11) ──────────────────────────── */

/** Los cheques con el movimiento dos veces: queda el del banco y se anula el de Gypi. */
function ChequesRepetidos({ repetidos, onCerrar, onHecho }) {
  const toast = useToast();
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState(null);
  async function anular() {
    setOcupado(true);
    setError(null);
    try {
      const d = await postCheques({ accion: "anular_repetidos" });
      toast.success(`✅ ${d.anuladas === 1 ? "Se anuló 1 movimiento repetido" : `Se anularon ${d.anuladas} movimientos repetidos`}`);
      onHecho();
    } catch (e) {
      setError(e.message);
      setOcupado(false);
    }
  }
  return (
    <Modal open onClose={ocupado ? () => {} : onCerrar} title="Cheques con el movimiento dos veces" maxWidth={680}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0 text-[13px] text-gypi-dim">
          El débito (o el depósito) de estos cheques está dos veces en el banco: el que cargó Gypi al cambiar el cheque y el que ya trajo el extracto.
          Se queda el del banco (tiene la fecha real), el cheque se une a ese y el de Gypi se anula (queda tachado, no se borra).
        </p>
        <ul className="list-none m-0 p-0 flex flex-col gap-2" aria-label="Cheques repetidos">
          {repetidos.map((r) => (
            <li key={r.id} className="text-[13px] border-b border-gypi-border pb-2">
              <span className="flex flex-wrap gap-x-2">
                <b className="font-mono">{plata(r.importe, "ARS")}</b>
                <span>Cheque{r.numero ? ` N° ${r.numero}` : ""} · {r.estado === "debitado" ? "debitado" : "depositado"}</span>
                {r.quien && <span className="text-gypi-dim">{r.quien}</span>}
              </span>
              <span className="block text-gypi-red">Se anula: el de Gypi del {fechaCorta(r.gypi.fecha)}</span>
              <span className="block text-gypi-dim">Queda el {r.otra.origen} del {fechaCorta(r.otra.fecha)}{r.otra.descripcion ? `: ${r.otra.descripcion}` : ""}</span>
            </li>
          ))}
        </ul>
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" disabled={ocupado} onClick={onCerrar}>Cerrar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={ocupado} onClick={anular}>{ocupado ? "Anulando…" : `Anular ${repetidos.length === 1 ? "el repetido" : `los ${repetidos.length} repetidos`}`}</button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * ✏ Corregir un movimiento de cheque desde cualquier movimiento de Finanzas
 * (06/12, pedido de Tadeo: que no haga falta ir hasta Cheques). Abre el cheque
 * con sus botones (↩ Deshacer, depositar, entregar…).
 */
export function CorregirCheque({ chequeId, onCerrar, onHecho }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const cargar = useCallback(async () => {
    try {
      const res = await apiFetch("/api/finanzas/cheques?anulados=1");
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudieron cargar los cheques");
      setDatos(d);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  const ch = datos ? (datos.cheques || []).find((c) => Number(c.id) === Number(chequeId)) : null;
  if (error || (datos && !ch)) {
    return (
      <Modal open onClose={onCerrar} title="Cheque" maxWidth={480}>
        <p role="alert" className="m-0 text-[14px] text-gypi-red">⚠ {error || "No encontré el cheque de este movimiento."}</p>
      </Modal>
    );
  }
  if (!datos) return <Modal open onClose={onCerrar} title="Cheque" maxWidth={480}><div className="flex justify-center py-6"><Spinner /></div></Modal>;
  return <Detalle ch={ch} datos={datos} onCerrar={onCerrar} onCambiado={() => { onHecho?.(); }} />;
}

const sumarDiasIso = (fecha, n) => { const d = new Date(`${fecha}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export default function FinanzasCheques() {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [vista, setVista] = useState("propios");
  // 01/12 (pedido de Tadeo): además del buscador, vencimiento y monto desde/hasta
  const [filtros, setFiltros] = useState(() => ({ ...FILTROS_VACIOS }));
  const buscar = filtros.texto;
  const [detalle, setDetalle] = useState(null);
  const [copiar, setCopiar] = useState(false);
  const [listado, setListado] = useState(false);
  const [verRepetidos, setVerRepetidos] = useState(false);
  const [verDuplicados, setVerDuplicados] = useState(false);
  const [verSinPago, setVerSinPago] = useState(false);
  const [verCuenta, setVerCuenta] = useState(false);
  const hoy = hoyAr();
  // 26/12: desde "Para decidir hoy", los propios que se debitan esta semana o los de terceros para depositar
  useEffect(() => {
    const f = tomarFiltro("cheques");
    if (f === "propios") { setVista("propios"); setFiltros({ ...FILTROS_VACIOS, hasta: sumarDiasIso(hoy, 7) }); }
    else if (f === "cartera") { setVista("cartera"); setFiltros({ ...FILTROS_VACIOS, hasta: hoy }); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cargar = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/finanzas/cheques${vista === "historial" ? "?anulados=1" : ""}`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudieron cargar los cheques");
      setDatos(d);
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, [vista]);
  useEffect(() => { cargar(); }, [cargar]);

  const cheques = useMemo(() => datos?.cheques || [], [datos]);
  const propios = cheques.filter((c) => c.clase === "propio" && c.estado === "pendiente");
  const cartera = cheques.filter((c) => c.clase === "tercero" && c.estado === "en_cartera");
  const lista = useMemo(() => {
    const base = vista === "propios" ? cheques.filter((c) => c.clase === "propio" && c.estado === "pendiente")
      : vista === "cartera" ? cheques.filter((c) => c.clase === "tercero" && c.estado === "en_cartera")
        : [...cheques].filter((c) => !ESTADOS_CHEQUE[c.estado]?.vivo).sort((a, b) => (a.fecha_pago < b.fecha_pago ? 1 : -1));
    const porFechaYMonto = filtrarFilas(base, filtros, { fecha: (c) => c.fecha_pago, monto: (c) => c.importe });
    const b = normal(buscar);
    if (!b) return porFechaYMonto;
    const prov = new Map((datos?.proveedores || []).map((p) => [Number(p.id), p.nombre]));
    return porFechaYMonto.filter((c) => normal([c.numero, c.banco, c.librador, c.beneficiario, c.recibido_de, c.entregado_a, prov.get(Number(c.proveedor_id))].join(" ")).includes(b));
  }, [cheques, vista, buscar, filtros, datos]);
  const feriados = useMemo(() => new Set(datos?.feriados || []), [datos]);
  const calendario = useMemo(() => calendarioCheques(cheques, hoy, 8, feriados), [cheques, hoy, feriados]);

  if (error) return <p role="alert" className="m-[18px] text-[14px] text-gypi-red">⚠ {error}</p>;
  if (!datos) return <div className="flex-1 flex items-center justify-center py-10"><Spinner /></div>;
  const suma = (l) => l.reduce((s, c) => s + (Number(c.importe) || 0), 0);
  const prov = new Map(datos.proveedores.map((p) => [Number(p.id), p.nombre]));
  const quien = (c) => (c.clase === "propio" ? prov.get(Number(c.proveedor_id)) || c.beneficiario : c.estado === "entregado" ? `${c.recibido_de || c.librador || ""} → ${c.entregado_a || ""}` : c.recibido_de || c.librador) || "—";

  return (
    <div className="flex-1 overflow-y-auto px-[18px] pb-6">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        {/* C1 (07/12): el mismo ➕ Cargar de todo Finanzas, con los cheques primero */}
        <BotonCargar documentos={DOCUMENTOS_CHEQUES} onHecho={cargar} />
        <button type="button" className="g-btn g-btn-secondary ml-auto" onClick={() => setListado(true)}>📥 Subir listado del banco</button>
        <button type="button" className="g-btn g-btn-secondary" onClick={() => setCopiar(true)}>📥 Copiar del libro</button>
      </div>
      {datos.duplicados?.length > 0 && (
        <button type="button" onClick={() => setVerDuplicados(true)}
          className="w-full mb-2 p-3 rounded-lg border border-gypi-red/40 bg-gypi-red/10 text-left text-[14px] font-semibold text-gypi-red cursor-pointer">
          ⚠ {datos.duplicados.length === 1 ? "1 cheque está cargado" : `${datos.duplicados.length} cheques están cargados`} dos veces: revisar y unir
        </button>
      )}
      {datos.sin_pago?.length > 0 && (
        <button type="button" onClick={() => setVerSinPago(true)}
          className="w-full mb-2 p-3 rounded-lg border border-gypi-amber/40 bg-gypi-amber/10 text-left text-[14px] font-semibold text-gypi-amber-ink cursor-pointer">
          ⚠ {datos.sin_pago.length === 1 ? "1 e-cheq no tiene" : `${datos.sin_pago.length} e-cheq no tienen`} cargado el pago al proveedor: revisar y registrar
        </button>
      )}
      {Math.abs(datos.cuenta_echeq?.diferencia || 0) >= 0.01 && (
        <button type="button" onClick={() => setVerCuenta(true)}
          className="w-full mb-2 p-3 rounded-lg border border-gypi-border bg-gypi-surface text-left text-[13px] text-gypi-text cursor-pointer">
          La cuenta E-cheq a pagar no coincide con tus e-cheq por debitar (diferencia {plata(Math.abs(datos.cuenta_echeq.diferencia), "ARS")}): revisar
        </button>
      )}
      {datos.repetidos?.length > 0 && (
        <button type="button" onClick={() => setVerRepetidos(true)}
          className="w-full mb-2 p-3 rounded-lg border border-gypi-red/40 bg-gypi-red/10 text-left text-[14px] font-semibold text-gypi-red cursor-pointer">
          ⚠ {datos.repetidos.length === 1 ? "1 cheque tiene" : `${datos.repetidos.length} cheques tienen`} el débito o el depósito dos veces en el banco: revisar y anular los repetidos
        </button>
      )}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Chip active={vista === "propios"} onClick={() => setVista("propios")}>Por debitar ({propios.length})</Chip>
        <Chip active={vista === "cartera"} onClick={() => setVista("cartera")}>En cartera ({cartera.length})</Chip>
        <Chip active={vista === "calendario"} onClick={() => setVista("calendario")}>Calendario</Chip>
        <Chip active={vista === "historial"} onClick={() => setVista("historial")}>Historial</Chip>
        <div className="ml-auto"><BotonesExportar nombre="el Flujo de cheques" informe={() => informeCheques({ calendario, cheques, hoy, quien })} /></div>
      </div>

      {vista === "calendario" ? (
        <table className="w-full text-[13px] border-collapse" aria-label="Calendario de cheques">
          <thead>
            <tr className="text-gypi-dim text-left">
              <th className="font-semibold py-1">Cuándo</th>
              <th className="font-semibold py-1 text-right">Se debita</th>
              <th className="font-semibold py-1 text-right">Se acredita (en cartera)</th>
            </tr>
          </thead>
          <tbody>
            {calendario.filter((t) => t.cantidad || (t.desde !== null && t.desde >= 0 && t.hasta !== null && t.hasta <= 28)).map((t) => (
              <tr key={t.etiqueta} className={`border-t border-gypi-border ${t.etiqueta === "Vencidos" && t.cantidad ? "text-gypi-red" : ""}`}>
                <td className="py-1">{t.etiqueta}</td>
                <td className="py-1 text-right font-mono">{t.debitar ? plata(t.debitar, "ARS") : "—"}</td>
                <td className="py-1 text-right font-mono">{t.cobrar ? plata(t.cobrar, "ARS") : "—"}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-gypi-border font-bold">
              <td className="py-1">Total</td>
              <td className="py-1 text-right font-mono">{plata(suma(propios), "ARS")}</td>
              <td className="py-1 text-right font-mono">{plata(suma(cartera), "ARS")}</td>
            </tr>
          </tbody>
        </table>
      ) : (
        <>
          <div className="mb-2">
            <FiltrosFinanzas valor={filtros} onChange={setFiltros} placeholder="Buscar por número, banco, proveedor o cliente" fechas="Vence" monto />
          </div>
          {vista !== "historial" && <p className="mb-2 text-[13px] text-gypi-dim">{lista.length} cheque{lista.length === 1 ? "" : "s"} · {plata(suma(lista), "ARS")}</p>}
          <ul className="list-none m-0 p-0 flex flex-col gap-1.5" aria-label="Cheques">
            {lista.slice(0, MAX_LISTA).map((c) => {
              const w = ESTADOS_CHEQUE[c.estado]?.vivo ? cuando(c.fecha_pago, hoy) : { texto: ESTADOS_CHEQUE[c.estado]?.nombre, clase: "text-gypi-dim" };
              return (
                <li key={c.id}>
                  <button type="button" onClick={() => setDetalle(c)} className={`w-full text-left min-h-[48px] px-3 py-2 rounded-lg border border-gypi-border bg-gypi-surface cursor-pointer ${c.estado === "anulado" ? "opacity-60" : ""}`}>
                    <span className="flex items-baseline gap-2 text-[14px] text-gypi-text">
                      <span className="text-gypi-dim font-mono text-[12px]">{fechaCorta(c.fecha_pago)}</span>
                      <span className="font-semibold flex-1 min-w-0 truncate">{quien(c)}</span>
                      <span className="font-mono font-semibold">{plata(c.importe, "ARS")}</span>
                    </span>
                    <span className="block text-[12px] text-gypi-dim truncate">
                      {TIPOS_CHEQUE[c.tipo]}{c.banco ? ` · ${c.banco}` : ""}{c.numero ? ` N° ${c.numero}` : ""} · <span className={w.clase}>{w.texto}</span>
                      {ESTADOS_CHEQUE[c.estado]?.vivo && fechaDebito(c.fecha_pago, feriados) && ` · se ${c.clase === "propio" ? "debita" : "acredita"} el ${fechaCorta(fechaDebito(c.fecha_pago, feriados))}`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {lista.length > MAX_LISTA && <p className="mt-2 text-[13px] text-gypi-dim">Hay {lista.length - MAX_LISTA} más: usá el buscador.</p>}
          {!lista.length && <p className="mt-2 text-[13px] text-gypi-dim">{cheques.length ? "No hay cheques acá." : "Todavía no hay cheques. Copiá los vivos del libro o cargá uno."}</p>}
        </>
      )}

      {detalle && <Detalle ch={detalle} datos={datos} onCerrar={() => setDetalle(null)} onCambiado={() => { setDetalle(null); cargar(); }} />}
      {verDuplicados && <ChequesDuplicados duplicados={datos.duplicados} onCerrar={() => setVerDuplicados(false)} onHecho={() => { setVerDuplicados(false); cargar(); }} />}
      {verSinPago && <ChequesSinPago lista={datos.sin_pago} proveedores={datos.proveedores} onCerrar={() => setVerSinPago(false)} onHecho={() => { setVerSinPago(false); cargar(); }} />}
      {verCuenta && <AjustarCuentaEcheq cuenta={datos.cuenta_echeq} onCerrar={() => setVerCuenta(false)} onHecho={() => { setVerCuenta(false); cargar(); }} />}
      {verRepetidos && <ChequesRepetidos repetidos={datos.repetidos} onCerrar={() => setVerRepetidos(false)} onHecho={() => { setVerRepetidos(false); cargar(); }} />}
      {listado && <ListadoEcheq onCerrar={() => setListado(false)} onAplicado={() => { setListado(false); cargar(); }} />}
      {copiar && <CopiarLibro datos={datos} onCerrar={() => setCopiar(false)} onCopiados={() => { setCopiar(false); cargar(); }} />}
    </div>
  );
}
