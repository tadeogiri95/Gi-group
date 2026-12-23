'use client';
// app/components/MiCaja.jsx — "📱 Mi caja" (Finanzas, parte F3b; migración
// 176; /api/mi-caja; reglas en app/lib/finanzasMiCaja.js). Lo ve quien es
// responsable de una caja, en el Inicio del celular o en el Panel de la
// oficina: el saldo, lo último que se movió y dos botones, "Gasté" y
// "Recibí plata". Lo que carga entra a su caja en el momento y le queda al
// dueño para revisar. Mientras el dueño no lo revisó lo puede anular.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { conOpId, olvidarOp } from "../lib/operacionUnica";
import { numero, plata, separaIva } from "../lib/finanzasOperaciones";
import Modal from "./ui/Modal";
import SelectBuscable from "./ui/SelectBuscable";
import BotonFoto from "./BotonFoto";
import ExplicacionConcepto, { leyendaCorta } from "./ExplicacionConcepto";
import BotonNuevaPersona, { VentanaAltaPersona } from "./AltaPersona";
import { Chip } from "./ui";
import { entenderMiCaja, frecuentesMiCaja } from "../lib/miCajaTexto";
import { ayerDe, conceptosPorUso, detalleAlcanza } from "../lib/finanzasMiCaja";

const fechaCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : "");

/** El detalle de un movimiento sin repetir el concepto ni el nombre de la
 *  caja (lo que anotó el que lo cargó, o "De Caja Principal a …"). 10/11 */
export function detalleMovimiento(m, nombreCaja = "") {
  const fuera = new Set([String(m.concepto || "").trim(), String(nombreCaja || "").trim()]);
  return String(m.descripcion || "").split(" · ").map((x) => x.trim()).filter((x) => x && !fuera.has(x)).join(" · ");
}

/** Las cajas a cargo del empleado. Sin cajas devuelve una lista vacía. */
export function useMiCaja(activo = true) {
  const [datos, setDatos] = useState({ cajas: [] });
  const cargar = useCallback(async () => {
    if (!activo) return;
    try {
      const res = await apiFetch("/api/mi-caja");
      if (!res.ok) return;
      const d = await res.json().catch(() => null);
      if (Array.isArray(d?.cajas)) setDatos(d);
    } catch { /* sin señal: queda lo último */ }
  }, [activo]);
  useEffect(() => { cargar(); }, [cargar]);
  return { ...datos, cargar };
}

/** Texto corto para el botón: el saldo de cada caja y lo que tiene que confirmar. */
export function detalleMiCaja(cajas = [], paraConfirmar = []) {
  // El titular ve todas las cajas y bancos (11/11): con muchas, solo las suyas y cuántas hay
  const mias = cajas.filter((c) => c.propia !== false);
  const otras = cajas.length - mias.length;
  const saldos = [
    ...mias.map((c) => `${cajas.length > 1 ? `${c.nombre}: ` : "Saldo "}${plata(c.saldo, c.moneda)}`),
    ...(otras ? [`cargás en ${otras === 1 ? "1 caja o banco más" : `${otras} cajas y bancos más`}`] : []),
  ].join(" · ");
  const revisar = cajas.reduce((n, c) => n + c.para_revisar, 0);
  const n = paraConfirmar?.length || 0;
  return `${n ? `💸 ${n === 1 ? "1 pase" : `${n} pases`} para confirmar · ` : ""}${saldos}${revisar ? ` · ${revisar} sin revisar` : ""}`;
}

const PASES = {
  pasar: { titulo: "Le pasé plata a…", pregunta: "¿A quién?", etiqueta: "A quién", campo: "hacia", ejemplo: "Ej.: para gastos de la obra", canal: "mi-caja-pasar" },
  recibi: { titulo: "Recibí de otra caja", pregunta: "¿De qué caja vino?", etiqueta: "De qué caja", campo: "desde", ejemplo: "Ej.: reposición de caja chica", canal: "mi-caja-recibi" },
};

/** Lo que va a pasar al guardar, según quién tiene que confirmar. */
function explicacionPase(accion, caja, otra) {
  if (!otra) return "No cuenta como gasto ni como ingreso: sale de una caja y entra en la otra.";
  const [sale, entra] = accion === "pasar" ? [caja.nombre, otra.nombre] : [otra.nombre, caja.nombre];
  if (otra.directo) return `Se anota en el momento: sale de ${sale} y entra en ${entra}.`;
  if (accion === "recibi") return `A ${otra.persona} le llega un aviso. La plata entra en tu caja cuando confirme que te la pasó.`;
  return `A ${otra.persona} le llega un aviso. La plata sale de tu caja cuando ${otra.persona} confirme que ${otra.sin_responsable ? `entró en ${otra.nombre}` : "la recibió"}.`;
}

function avisoPase(accion, caja, otra) {
  if (otra?.directo) return `Listo: ${accion === "pasar" ? `salió de ${caja.nombre} y ya está en ${otra.nombre}` : `salió de ${otra.nombre} y ya está en ${caja.nombre}`}`;
  const quien = otra?.persona || "la otra persona";
  return accion === "pasar"
    ? `Listo: cuando ${quien} confirme que ${otra?.sin_responsable ? `entró en ${otra.nombre}` : "la recibió"}, sale de tu caja`
    : `Listo: cuando ${quien} confirme que te la pasó, entra en tu caja`;
}

/** Plata entre dos cajas: la que pasó (10/11) o la que recibió (K1, 22/12). No es un gasto ni un ingreso: es un pase. */
function PaseEntreCajas({ accion, caja, otras, hoy, inicial = {}, onCerrar, onHecho }) {
  const t = PASES[accion];
  const [f, setF] = useState({ [t.campo]: inicial.otra || (otras.length === 1 ? otras[0].cuenta : ""), importe: inicial.importe || "", fecha: inicial.fecha || hoy, descripcion: inicial.descripcion || "", tipo_cambio: "" });
  const [error, setError] = useState(null);
  const [parecido, setParecido] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const set = (k) => (e) => { setParecido(null); setF((x) => ({ ...x, [k]: e.target.value })); };
  const usd = caja.moneda === "USD";
  const otra = otras.find((o) => o.cuenta === f[t.campo]);

  async function guardar(igualConfirmado = false) {
    setError(null);
    setParecido(null);
    setGuardando(true);
    try {
      const pedido = conOpId(t.canal, { accion, cuenta: caja.cuenta, ...f, importe: numero(f.importe), tipo_cambio: usd ? numero(f.tipo_cambio) : null });
      const res = await apiFetch("/api/mi-caja", { method: "POST", body: JSON.stringify({ ...pedido, igual_confirmado: igualConfirmado || undefined }) });
      const d = await res.json().catch(() => ({}));
      if (res.status === 409 && d.parecido) { setParecido(d.error); setGuardando(false); return; }
      if (!res.ok) throw new Error(d.error || "No se pudo guardar");
      olvidarOp(t.canal);
      onHecho(otra);
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }

  const campo = (label, input) => <label className="flex flex-col gap-1 text-[14px] font-semibold text-gypi-text">{label}{input}</label>;
  return (
    <Modal open onClose={onCerrar} title={t.titulo} maxWidth={480}>
      <div className="flex flex-col gap-3">
        {campo(t.pregunta, (
          <SelectBuscable className="g-input w-full" aria-label={t.etiqueta} value={f[t.campo]} onChange={set(t.campo)}>
            <option value="">Elegí…</option>
            {otras.map((o) => <option key={o.cuenta} value={o.cuenta}>{o.etiqueta || o.nombre}</option>)}
          </SelectBuscable>
        ))}
        <div className="flex flex-wrap gap-2">
          {campo(usd ? "Importe (USD)" : "Importe", <input className="g-input w-[160px] text-right font-mono" inputMode="decimal" aria-label="Importe" value={f.importe} onChange={set("importe")} />)}
          {campo("Fecha", <input type="date" className="g-input" aria-label="Fecha" max={hoy} value={f.fecha} onChange={set("fecha")} />)}
          {usd && campo("Tipo de cambio", <input className="g-input w-[120px]" inputMode="decimal" aria-label="Tipo de cambio" value={f.tipo_cambio} onChange={set("tipo_cambio")} />)}
        </div>
        {campo("Detalle (opcional)", <input className="g-input w-full" aria-label="Detalle" maxLength={200} placeholder={t.ejemplo} value={f.descripcion} onChange={set("descripcion")} />)}
        <p className="m-0 text-[13px] text-gypi-dim">{explicacionPase(accion, caja, otra)}</p>
        {parecido && (
          <div role="alert" className="p-2.5 rounded-lg bg-gypi-amber/10 border border-gypi-amber/30 flex flex-col gap-2 text-[14px]">
            <span>{parecido}</span>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>No, es la misma</button>
              <button type="button" className="g-btn g-btn-primary" onClick={() => guardar(true)}>Sí, es otra</button>
            </div>
          </div>
        )}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        {!parecido && (
          <div className="flex justify-end gap-2">
            <button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>Cancelar</button>
            <button type="button" className="g-btn g-btn-primary" disabled={guardando || !otra || !f.importe} onClick={() => guardar()}>{guardando ? "Guardando…" : "Guardar"}</button>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Un pase que espera su sí: el que le hicieron o el que otro dice que recibió de su caja. */
function PaseParaConfirmar({ p, cajas, ocupado, anotado, onResolver }) {
  const de = cajas.length > 1 && !p.sin_responsable ? ` · a ${cajas.find((c) => c.cuenta === p.hacia)?.nombre || "tu caja"}` : "";
  const monto = plata(p.importe, p.moneda);
  // Tres casos: dice que recibió de su caja, pasó a la Caja Fuerte (confirma el titular) o le pasó a él
  const [titulo, pregunta, si, no] = p.pedido ? [`📥 ${p.para_nombre} anotó que recibió ${monto} de ${p.desde_nombre}`, "¿Se la pasaste?", "✓ Sí, se la pasé", "No se la pasé"]
    : p.sin_responsable ? [`💸 ${p.de_nombre} anotó que pasó ${monto} a ${p.hacia_nombre}`, "¿Entró en la caja?", "✓ Sí, entró", "No entró"]
      : [`💸 ${p.de_nombre} te pasó ${monto}`, "¿La recibiste?", "✓ Sí, la recibí", "No la recibí"];
  return (
    <section aria-label="Pase para confirmar" className="p-3 rounded-[14px] bg-gypi-amber/10 border border-gypi-amber/30 flex flex-col gap-2">
      <p className="m-0 text-[15px] font-bold">{titulo}</p>
      <p className="m-0 text-[13px] text-gypi-dim">El {fechaCorta(p.fecha)}{p.pedido ? "" : de}{p.nota ? ` · ${p.nota}` : ""}. {pregunta}</p>
      {anotado ? (
        <div role="alert" className="flex flex-col gap-2 text-[14px]">
          <span>⚠ {anotado.texto} ¿Es la misma plata?</span>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="g-btn g-btn-primary min-h-[48px]" disabled={ocupado} onClick={() => onResolver(p, "recibir", { misma_op: anotado.op_id })}>Sí, es la misma</button>
            <button type="button" className="g-btn g-btn-secondary min-h-[48px]" disabled={ocupado} onClick={() => onResolver(p, "recibir", { igual_confirmado: true })}>No, es otra: anotarla</button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="g-btn g-btn-primary min-h-[48px]" disabled={ocupado} onClick={() => onResolver(p, "recibir")}>{si}</button>
          <button type="button" className="g-btn g-btn-secondary min-h-[48px]" disabled={ocupado} onClick={() => onResolver(p, "rechazar")}>{no}</button>
        </div>
      )}
    </section>
  );
}

function avisoResuelto(p, accion, extra) {
  if (accion === "cancelar") return "Cancelaste el pase";
  if (accion === "rechazar") return p.pedido ? "Avisamos que no se la pasaste: no se anotó nada" : p.sin_responsable ? "Avisamos que no entró: no se anotó nada" : "Avisamos que no la recibiste: no se anotó nada";
  if (extra?.misma_op) return "Listo: queda el que ya estaba anotado";
  if (p.sin_responsable) return `Listo: la plata ya está en ${p.hacia_nombre}`;
  return p.pedido ? `Listo: salió de ${p.desde_nombre} y entró en la caja de ${p.para_nombre}` : "Listo: la plata ya está en tu caja";
}

const MAX_CHIPS = 8;
const LETRAS_TICKET = ["A", "B", "C", "M", "E", "X"];

/** Comercio, CUIT y número de la factura: lo llena la foto y se puede corregir. */
function DatosTicket({ f, setF, abierto, onAbrir, separa = true }) {
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value, ...(k === "comercio" || k === "cuit" ? { proveedor_id: "" } : {}) }));
  const iva = numero(f.iva);
  return (
    <details open={abierto} onToggle={(e) => onAbrir(e.currentTarget.open)} className="rounded-lg border border-gypi-border p-2">
      <summary className="cursor-pointer text-[14px] font-semibold text-gypi-text">🧾 Comercio y número de factura{f.comercio ? `: ${f.comercio}` : " (opcional)"}</summary>
      <div className="flex flex-col gap-2 mt-2">
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-text">Comercio o proveedor
          <input className="g-input w-full" aria-label="Comercio" maxLength={120} placeholder="Ej.: YPF, Ferretería Centro" value={f.comercio} onChange={set("comercio")} />
        </label>
        {f.proveedor_id && <span className="text-[12px] text-gypi-green-ink">✓ Está en la lista de proveedores</span>}
        {!f.proveedor_id && f.comercio.trim() && (
          <BotonNuevaPersona rol="proveedor" nombre={f.comercio.trim()} cuit={f.cuit} className="self-start"
            onCreada={(p) => setF((x) => ({ ...x, proveedor_id: String(p.proveedor_id), comercio: p.nombre, cuit: x.cuit || p.cuit || "" }))}>
            ➕ Dar de alta como proveedor
          </BotonNuevaPersona>
        )}
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-text">CUIT
          <input className="g-input w-[180px]" aria-label="CUIT" inputMode="numeric" maxLength={13} placeholder="30-12345678-9" value={f.cuit} onChange={set("cuit")} />
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-text">Factura
            <select className="g-input w-[110px]" aria-label="Letra" value={f.letra} onChange={set("letra")}>
              <option value="">Ticket</option>
              {LETRAS_TICKET.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-text">Punto de venta
            <input className="g-input w-[90px]" aria-label="Punto de venta" inputMode="numeric" maxLength={5} value={f.punto_venta} onChange={set("punto_venta")} />
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-text">Número
            <input className="g-input w-[130px]" aria-label="Número" inputMode="numeric" maxLength={8} value={f.numero} onChange={set("numero")} />
          </label>
        </div>
        {separa && iva > 0 && <span className="text-[12px] text-gypi-dim">IVA discriminado: $ {iva.toLocaleString("es-AR", { minimumFractionDigits: 2 })}</span>}
      </div>
    </details>
  );
}

/** La lista larga, por grupo ("Gastos", "Compras", "Inversión"…), cada grupo en el orden de la lista. */
function porGrupo(lista) {
  const grupos = new Map();
  for (const c of lista) {
    const g = c.grupo || "Otros";
    if (!grupos.has(g)) grupos.set(g, []);
    grupos.get(g).push(c);
  }
  return [...grupos.entries()];
}

/**
 * Anticipos de sueldo del dueño (14/11): por mes, lo que lleva por cargas de
 * combustible y lo que queda del sueldo fijo para liquidar.
 */
export function AnticiposSueldo({ resumen }) {
  return (
    <section aria-label="Anticipos de sueldo" className="rounded-lg border border-gypi-border p-2.5 flex flex-col gap-2">
      {resumen.meses.map((m) => (
        <div key={m.mes} className="flex flex-col gap-0.5 text-[14px]">
          {m.lineas.length ? m.lineas.map((l) => (
            <div key={l.nombre} className="flex items-baseline gap-2">
              <span className="flex-1 min-w-0">{l.nombre}</span>
              <span className="font-mono">{plata(l.importe)}</span>
            </div>
          )) : (
            <div className="flex items-baseline gap-2 text-gypi-dim">
              <span className="flex-1 min-w-0">Anticipos de sueldo por cargas de combustible - {m.nombre}</span>
              <span className="font-mono">{plata(0)}</span>
            </div>
          )}
          <div className="flex items-baseline gap-2 font-semibold">
            <span className="flex-1 min-w-0">Sueldo {m.nombre} a liquidar</span>
            <span className={`font-mono ${m.a_liquidar < 0 ? "text-gypi-red" : ""}`}>{plata(m.a_liquidar)}</span>
          </div>
        </div>
      ))}
      <span className="text-[12px] text-gypi-dim">Sueldo fijo {plata(resumen.sueldo)}. Al pagar el sueldo del mes, los anticipos se descuentan.</span>
    </section>
  );
}

/** Gasté / Recibí plata (parte 10 del 11/11: muy fácil). Primero la foto del
 *  ticket (Gypi lee importe, fecha y concepto), los conceptos en botones con
 *  los más usados primero y la fecha en Hoy / Ayer / Otro día. */
function Cargar({ caja, clase, conceptos, hoy, conStock = false, clientes: clientesLista = [], proyectos = [], proveedores = [], inicial = {}, onOtraCaja = null, onCerrar, onHecho }) {
  const gasto = clase === "gasto";
  // 19/11: el cliente nuevo se da de alta acá mismo y queda elegido
  const [clientesNuevos, setClientesNuevos] = useState([]);
  const [altaCliente, setAltaCliente] = useState(null);
  const clientes = [...clientesLista, ...clientesNuevos.filter((n) => !clientesLista.some((c) => String(c.id) === String(n.id)))];
  const lista = conceptosPorUso(gasto ? conceptos.gastos : conceptos.ingresos, caja.movimientos);
  const [f, setF] = useState({
    concepto: lista.length === 1 ? lista[0].codigo : "", importe: "", fecha: hoy, descripcion: "", tipo_cambio: "", comprobante_url: "",
    comercio: "", cuit: "", proveedor_id: "", letra: "", punto_venta: "", numero: "", neto: "", iva: "", otros_impuestos: "",
    cliente_id: "", proyecto_id: "",
    // 19/11 (punto 14): con proveedor, el gasto y el pago quedan en su cuenta; sin tildar, solo la deuda
    pagado: true,
    // U4 (23/12): lo que se entendió de "¿Qué pasó?"
    ...inicial,
  });
  const [cambiando, setCambiando] = useState(false);
  const [noEsDeOtraCaja, setNoEsDeOtraCaja] = useState(false);
  const [verDatos, setVerDatos] = useState(false);
  const [repetido, setRepetido] = useState(null);
  const [parecido, setParecido] = useState(null);
  const [otroDia, setOtroDia] = useState(false);
  const [leyendo, setLeyendo] = useState(false);
  const [lectura, setLectura] = useState(null);
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  // Ticket de materiales: además del gasto, los materiales van al stock para revisar (11/11)
  const [alStock, setAlStock] = useState(false);
  const [guardado, setGuardado] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const usd = caja.moneda === "USD";
  const ayer = ayerDe(hoy);
  const chips = lista.length > MAX_CHIPS ? lista.slice(0, MAX_CHIPS - 1) : lista;
  const resto = lista.length > MAX_CHIPS ? lista.slice(MAX_CHIPS - 1) : [];
  const elegido = lista.find((c) => c.codigo === f.concepto);
  // 13/11: el cobro a un cliente dice de qué cliente es (y, si se quiere, la OT)
  const pideCliente = !gasto && !!elegido?.pide_cliente;
  // 22/12 (K3): la devolución dice de qué proveedor es
  const pideProveedor = !gasto && !!elegido?.pide_proveedor;
  // 22/12 (K5): antes de "Otros ingresos" se pregunta si vino de otra caja, y el detalle es obligatorio
  const pideDetalle = !gasto && !!elegido?.pide_detalle;
  const preguntaCaja = pideDetalle && !!onOtraCaja && !noEsDeOtraCaja;
  const faltaDetalle = pideDetalle && !detalleAlcanza(f.descripcion);
  // U4 (23/12): de a una pregunta. Primero la foto o en qué; con eso contestado, el resto
  const elegirConcepto = (codigo) => { setCambiando(false); setF((x) => ({ ...x, concepto: codigo })); };
  const seguir = !!f.concepto || !!f.comprobante_url;
  const resumido = !!elegido && !cambiando && lista.length > 1;
  const otsDelCliente = f.cliente_id ? proyectos.filter((p) => String(p.cliente_id) === String(f.cliente_id)) : [];
  const otrasOt = proyectos.filter((p) => !otsDelCliente.includes(p));
  const otDeOtro = (id, cliente) => { const p = id ? proyectos.find((x) => String(x.id) === String(id)) : null; return !!p?.cliente_id && String(p.cliente_id) !== String(cliente); };
  const nombreOt = (p) => [p.ot, p.cliente, p.obra || p.descripcion].filter(Boolean).join(" · ");

  async function conFoto(url) {
    setF((x) => ({ ...x, comprobante_url: url }));
    if (!gasto) return;
    setLeyendo(true);
    setLectura(null);
    try {
      const res = await apiFetch("/api/mi-caja", { method: "POST", body: JSON.stringify({ accion: "leer_ticket", cuenta: caja.cuenta, comprobante_url: url }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudo leer el ticket");
      const texto = (v) => (v == null ? "" : String(v));
      setF((x) => ({
        ...x,
        importe: x.importe || (d.importe ? String(d.importe).replace(".", ",") : ""),
        fecha: d.fecha && x.fecha === hoy ? d.fecha : x.fecha,
        concepto: x.concepto || d.concepto || "",
        descripcion: x.descripcion || d.descripcion || "",
        comercio: x.comercio || texto(d.comercio),
        cuit: x.cuit || texto(d.cuit),
        proveedor_id: x.comercio ? x.proveedor_id : texto(d.proveedor_id),
        letra: x.numero ? x.letra : texto(d.letra),
        punto_venta: x.numero ? x.punto_venta : texto(d.punto_venta),
        numero: x.numero || texto(d.numero),
        neto: texto(d.neto), iva: texto(d.iva), otros_impuestos: texto(d.otros_impuestos),
      }));
      if (d.fecha && d.fecha !== hoy && d.fecha !== ayer) setOtroDia(true);
      if (d.comercio || d.numero) setVerDatos(true);
      setRepetido(d.repetido || null);
      setLectura(d.importe || d.fecha || d.concepto || d.comercio ? "✓ Leí el ticket: revisá que esté bien." : "No pude leer el ticket: completalo a mano.");
    } catch (e) {
      setLectura(`${e.message}`);
    }
    setLeyendo(false);
  }

  async function guardar(igualConfirmado = false) {
    setError(null);
    setParecido(null);
    setGuardando(true);
    try {
      // H2c (07/12): con número de operación, si se corta la señal y se toca de nuevo no se carga dos veces
      const pedido = conOpId("mi-caja", {
        accion: "cargar", cuenta: caja.cuenta, clase, ...f,
        cliente_id: pideCliente && f.cliente_id ? Number(f.cliente_id) : null, proyecto_id: pideCliente && f.proyecto_id ? Number(f.proyecto_id) : null,
        ...(gasto ? {} : { proveedor_id: pideProveedor && f.proveedor_id ? Number(f.proveedor_id) : null }), importe: numero(f.importe), tipo_cambio: usd ? numero(f.tipo_cambio) : null,
        neto: numero(f.neto), iva: numero(f.iva), otros_impuestos: numero(f.otros_impuestos),
      });
      const res = await apiFetch("/api/mi-caja", {
        method: "POST",
        body: JSON.stringify({ ...pedido, igual_confirmado: igualConfirmado || undefined }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.status === 409 && d.parecido) { setParecido(d.error); setGuardando(false); return; }
      if (!res.ok) throw new Error(d.error || "No se pudo guardar");
      olvidarOp("mi-caja");
      if (gasto && alStock && f.comprobante_url) {
        setGuardado(true);
        const r = await apiFetch("/api/stock/remitos", {
          method: "POST",
          body: JSON.stringify({
            accion: "ticket", foto_url: f.comprobante_url, proveedor: f.comercio || null,
            numero: [f.punto_venta, f.numero].filter(Boolean).join("-") || null, fecha: f.fecha || null,
          }),
        }).catch(() => null);
        const t = r ? await r.json().catch(() => ({})) : {};
        if (!r?.ok || !t.ok) {
          setError(`El gasto se guardó, pero los materiales no fueron al stock: ${t.error || "revisá la conexión"} `);
          setGuardando(false);
          return;
        }
      }
      onHecho();
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }

  const campo = (label, input) => <label className="flex flex-col gap-1 text-[14px] font-semibold text-gypi-text">{label}{input}</label>;
  const titulo = (t) => <span className="block mb-1 text-[14px] font-semibold text-gypi-text">{t}</span>;
  return (
    <Modal open onClose={onCerrar} title={gasto ? "Cargar un gasto" : "Plata que recibí"} maxWidth={480}>
      <div className="flex flex-col gap-3">
        {!lista.length ? (
          <p className="m-0 text-[14px] text-gypi-text">Todavía no hay nada para elegir: pedile al dueño que lo arme en Finanzas → Cajas y bancos → ⚙ Mi caja.</p>
        ) : (
          <>
            {f.comprobante_url ? (
              <div className="flex items-center gap-2">
                <img src={f.comprobante_url} alt="Foto del ticket" className="w-16 h-16 object-cover rounded-lg border border-gypi-border" />
                <span className="flex-1 text-[13px] text-gypi-dim" role="status">{leyendo ? "Leyendo el ticket…" : lectura}</span>
                <button type="button" className="g-btn g-btn-secondary" onClick={() => { setF((x) => ({ ...x, comprobante_url: "" })); setLectura(null); setRepetido(null); }}>Sacar la foto</button>
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                <BotonFoto label={gasto ? "📷 Sacar foto del ticket" : "📷 Foto del comprobante (opcional)"} onFoto={conFoto} />
                {gasto && <span className="text-[12px] text-gypi-dim">Gypi lee el importe, la fecha, el comercio y el número de factura. Si no tenés ticket, completá abajo.</span>}
              </div>
            )}
            <div role="group" aria-label="Concepto">
              {titulo(gasto ? "¿En qué?" : "¿De dónde vino?")}
              {resumido && (
                <div className="flex items-center gap-2">
                  <b className="flex-1 min-w-0 text-[16px] text-gypi-text">{elegido.nombre}</b>
                  <button type="button" className="g-btn g-btn-secondary" onClick={() => setCambiando(true)}>Cambiar</button>
                </div>
              )}
              {!resumido && onOtraCaja && <button type="button" className="g-btn g-btn-secondary w-full mb-1.5" onClick={onOtraCaja}>📥 Vino de la Caja Fuerte o de otra caja</button>}
              {!resumido && <div className="flex flex-wrap gap-1.5">
                {chips.map((c) => (
                  <Chip key={c.codigo} type="button" active={f.concepto === c.codigo} onClick={() => elegirConcepto(c.codigo)}>{c.nombre}</Chip>
                ))}
              </div>}
              {!resumido && resto.length > 0 && (
                <SelectBuscable className="g-input w-full mt-1.5" aria-label="Otro concepto" value={resto.some((c) => c.codigo === f.concepto) ? f.concepto : ""} onChange={(e) => elegirConcepto(e.target.value)}>
                  <option value="">Otro…</option>
                  {porGrupo(resto).map(([g, cs]) => (
                    <optgroup key={g} label={g}>
                      {cs.map((c) => <option key={c.codigo} value={c.codigo} data-detalle={leyendaCorta(c.leyenda)}>{c.nombre}</option>)}
                    </optgroup>
                  ))}
                </SelectBuscable>
              )}
              {elegido?.leyenda && <div className="mt-2"><ExplicacionConcepto texto={elegido.leyenda} nombre={elegido.nombre} /></div>}
            </div>
            {preguntaCaja && (
              <div role="group" aria-label="¿Vino de otra caja?" className="flex flex-col gap-2 p-2.5 rounded-lg border border-gypi-border">
                <p className="m-0 text-[14px] font-semibold text-gypi-text">¿Esta plata vino de la Caja Fuerte o de otra caja de la empresa?</p>
                <span className="text-[12px] text-gypi-dim">Si vino de otra caja no es un ingreso: es plata que ya era de la empresa y cambió de lugar.</span>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="g-btn g-btn-primary" onClick={onOtraCaja}>Sí, de otra caja</button>
                  <button type="button" className="g-btn g-btn-secondary" onClick={() => setNoEsDeOtraCaja(true)}>No, vino de afuera</button>
                </div>
              </div>
            )}
            {pideCliente && (
              <div className="flex flex-col gap-2">
                {campo("¿De qué cliente?", (
                  <SelectBuscable className="g-input w-full" aria-label="Cliente" value={f.cliente_id}
                    nuevo={{ etiqueta: "Nuevo cliente", onElegir: (nombre) => setAltaCliente({ nombre }) }}
                    onChange={(e) => { const v = e.target.value; setF((x) => ({ ...x, cliente_id: v, proyecto_id: otDeOtro(x.proyecto_id, v) ? "" : x.proyecto_id })); }}>
                    <option value="">Elegí el cliente…</option>
                    {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                  </SelectBuscable>
                ))}
                <VentanaAltaPersona abierta={!!altaCliente} onCerrar={() => setAltaCliente(null)} rol="cliente" nombre={altaCliente?.nombre || ""}
                  onCreada={(p) => {
                    if (!p.cliente_id) return;
                    setClientesNuevos((x) => [...x.filter((c) => String(c.id) !== String(p.cliente_id)), { id: p.cliente_id, nombre: p.nombre }]);
                    setF((x) => ({ ...x, cliente_id: String(p.cliente_id), proyecto_id: otDeOtro(x.proyecto_id, String(p.cliente_id)) ? "" : x.proyecto_id }));
                  }} />
                {clientes.length > 0 && proyectos.length > 0 && campo("¿De qué OT? (opcional)", (
                  <SelectBuscable className="g-input w-full" aria-label="OT" value={f.proyecto_id}
                    onChange={(e) => { const v = e.target.value; const p = proyectos.find((x) => String(x.id) === v); setF((x) => ({ ...x, proyecto_id: v, cliente_id: p?.cliente_id ? String(p.cliente_id) : x.cliente_id })); }}>
                    <option value="">Sin OT</option>
                    {otsDelCliente.length > 0 && <optgroup label="De este cliente">{otsDelCliente.map((p) => <option key={p.id} value={p.id}>{nombreOt(p)}</option>)}</optgroup>}
                    <optgroup label={otsDelCliente.length ? "Otras OT" : "Todas las OT"}>{otrasOt.map((p) => <option key={p.id} value={p.id}>{nombreOt(p)}</option>)}</optgroup>
                  </SelectBuscable>
                ))}
                <span className="text-[12px] text-gypi-dim">Así el cobro queda en la cuenta del cliente en el momento.</span>
              </div>
            )}
            {pideProveedor && (
              <div className="flex flex-col gap-2">
                {campo("¿Qué proveedor la devolvió?", (
                  <SelectBuscable className="g-input w-full" aria-label="Proveedor" value={f.proveedor_id} onChange={set("proveedor_id")}>
                    <option value="">Elegí el proveedor…</option>
                    {proveedores.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                  </SelectBuscable>
                ))}
                <span className="text-[12px] text-gypi-dim">Así la devolución queda en la cuenta del proveedor en el momento.</span>
              </div>
            )}
            {seguir && <>
            <div className="flex flex-wrap gap-2">
              {campo(usd ? "Importe (USD)" : "Importe", <input className="g-input w-[180px] text-right font-mono text-[18px]" inputMode="decimal" aria-label="Importe" placeholder="0" value={f.importe} onChange={set("importe")} />)}
              {usd && campo("Tipo de cambio", <input className="g-input w-[120px]" inputMode="decimal" aria-label="Tipo de cambio" value={f.tipo_cambio} onChange={set("tipo_cambio")} />)}
            </div>
            <div role="group" aria-label="Fecha">
              {titulo("¿Cuándo?")}
              <div className="flex flex-wrap items-center gap-1.5">
                <Chip type="button" active={!otroDia && f.fecha === hoy} onClick={() => { setOtroDia(false); setF((x) => ({ ...x, fecha: hoy })); }}>Hoy</Chip>
                <Chip type="button" active={!otroDia && f.fecha === ayer} onClick={() => { setOtroDia(false); setF((x) => ({ ...x, fecha: ayer })); }}>Ayer</Chip>
                <Chip type="button" active={otroDia} onClick={() => setOtroDia(true)}>Otro día</Chip>
                {otroDia && <input type="date" className="g-input" aria-label="Fecha del movimiento" max={hoy} value={f.fecha} onChange={set("fecha")} />}
              </div>
            </div>
            {campo(gasto ? "Qué compraste (opcional)" : pideDetalle ? "Detalle (obligatorio)" : "Detalle (opcional)", <input className="g-input w-full" aria-label="Detalle" maxLength={300} placeholder={gasto ? "Ej.: nafta camioneta" : pideDetalle ? "Ej.: el municipio devolvió una tasa" : "Ej.: pagó la mitad en efectivo"} value={f.descripcion} onChange={set("descripcion")} />)}
            {gasto && <DatosTicket f={f} setF={setF} abierto={verDatos} onAbrir={setVerDatos} separa={separaIva(elegido ? { grupo: elegido.grupo_tipo || elegido.grupo } : null)} />}
            </>}
          </>
        )}
        {gasto && (f.proveedor_id || f.comercio.trim()) && (
          <label className="flex items-start gap-2 text-[13px] text-gypi-text cursor-pointer">
            <input type="checkbox" className="mt-0.5" checked={f.pagado} onChange={(e) => setF((x) => ({ ...x, pagado: e.target.checked }))} />
            <span>
              <b>Lo pagué ahora</b> con esta caja.{" "}
              <span className="text-gypi-dim">{f.pagado
                ? "Queda en la cuenta del proveedor la factura y el pago."
                : "Queda solo la deuda con el proveedor, para pagarla después: no sale de tu caja."}</span>
            </span>
          </label>
        )}
        {repetido && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {repetido} No lo cargues de nuevo.</p>}
        {parecido && (
          <div role="alert" className="flex flex-col gap-2 p-2.5 rounded-lg border border-gypi-border">
            <p className="m-0 text-[13px] text-gypi-text">⚠ {parecido}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="g-btn g-btn-secondary" onClick={() => setParecido(null)}>No, es el mismo</button>
              <button type="button" className="g-btn g-btn-primary" disabled={guardando} onClick={() => guardar(true)}>Sí, es otro: guardar</button>
            </div>
          </div>
        )}
        {gasto && conStock && f.comprobante_url && !guardado && (
          <label className="flex items-start gap-2 text-[13px] text-gypi-text cursor-pointer">
            <input type="checkbox" className="mt-0.5" checked={alStock} onChange={(e) => setAlStock(e.target.checked)} />
            <span>📦 Son materiales para el stock: Gypi lee los artículos del ticket y quedan para revisar en Stock → Movimientos.</span>
          </label>
        )}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex justify-end gap-2">
          {guardado ? (
            <button type="button" className="g-btn g-btn-primary" disabled={guardando} onClick={onHecho}>{guardando ? "Mandando al stock…" : "Listo"}</button>
          ) : (<>
            <button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>Cancelar</button>
            {lista.length > 0 && seguir && <button type="button" className="g-btn g-btn-primary" disabled={guardando || leyendo || !f.concepto || !f.importe || preguntaCaja || faltaDetalle} onClick={() => guardar()}>{guardando ? (alStock ? "Guardando y mandando al stock…" : "Guardando…") : "Guardar"}</button>}
          </>)}
        </div>
      </div>
    </Modal>
  );
}

/** U4 (23/12): "¿Qué pasó?" — contarlo con las palabras de uno, como en ➕ Registrar, o lo que más se carga. */
function QuePaso({ caja, datos, onAbrir }) {
  const [texto, setTexto] = useState("");
  const conceptos = datos.conceptos || {};
  const escrito = texto.trim().length >= 3;
  const entendido = escrito ? entenderMiCaja(texto, {
    gastos: conceptos.gastos, ingresos: conceptos.ingresos, destinos: caja.destinos, origenes: caja.origenes,
    clientes: datos.clientes, proveedores: datos.proveedores, hoy: datos.hoy, usd: caja.moneda === "USD",
  }) : null;
  const frecuentes = frecuentesMiCaja(caja.movimientos, conceptos);
  const abrir = (que, inicial) => { setTexto(""); onAbrir(que, inicial); };
  return (
    <section aria-label="¿Qué pasó?" className="flex flex-col gap-2">
      <h3 className="m-0 text-[16px] font-bold">¿Qué pasó?</h3>
      <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-text">
        Contalo con tus palabras
        <input type="search" className="g-input min-h-[48px] text-[15px]" aria-label="Qué pasó, con tus palabras" autoComplete="off"
          placeholder="Ej.: gasté 5.000 en nafta" value={texto} onChange={(e) => setTexto(e.target.value)} />
      </label>
      {entendido && (
        <div role="group" aria-label="Lo que entendí" className="rounded-xl border border-gypi-violet/40 bg-gypi-violet/10 p-3 flex flex-col gap-2">
          <span className="text-[12px] font-semibold text-gypi-dim">Entendí:</span>
          <span className="text-[15px] font-bold">{entendido.resumen.join(" · ")}</span>
          <button type="button" className="g-btn g-btn-primary min-h-[48px]" onClick={() => abrir(entendido.que, entendido.inicial)}>Seguir con esto</button>
        </div>
      )}
      {escrito && !entendido && <p className="m-0 text-[13px] text-gypi-dim">No lo entendí. Probá con “gasté…” o “cobré…”, o elegí abajo.</p>}
      {frecuentes.length > 0 && !escrito && (
        <div role="group" aria-label="Lo que más cargás" className="flex flex-col gap-1">
          <span className="text-[12px] font-semibold text-gypi-dim">Lo que más cargás</span>
          <div className="flex flex-wrap gap-2">
            {frecuentes.map((x) => (
              <button key={`${x.que}:${x.concepto}`} type="button" className="g-btn g-btn-secondary min-h-[44px]" onClick={() => abrir(x.que, { concepto: x.concepto })}>{x.que === "gasto" ? "−" : "+"} {x.nombre}</button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/** La pantalla de Mi caja: saldo, Gasté / Recibí plata y los últimos movimientos. */
export default function MiCaja({ datos, onClose, onCambio }) {
  const [elegida, setElegida] = useState(datos.cajas[0]?.cuenta || "");
  const [cargar, setCargar] = useState(null);
  const [pase, setPase] = useState(null); // "pasar" o "recibi"
  const [inicial, setInicial] = useState({}); // lo que se entendió de "¿Qué pasó?"
  const [anotado, setAnotado] = useState(null);
  const [resolviendo, setResolviendo] = useState(null);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const caja = datos.cajas.find((c) => c.cuenta === elegida) || datos.cajas[0];
  if (!caja) return null;

  function abrir(que, datosPuestos = {}) {
    setAviso(null);
    setInicial(datosPuestos);
    if (que === "pasar" || que === "recibi") setPase(que);
    else setCargar(que);
  }

  async function anular(id) {
    setError(null);
    try {
      const res = await apiFetch("/api/mi-caja", { method: "POST", body: JSON.stringify({ accion: "anular", id }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudo anular");
      setAviso("Listo: lo anulaste");
      onCambio();
    } catch (e) {
      setError(e.message);
    }
  }

  async function resolver(p, accion, extra = {}) {
    const { id } = p;
    setError(null);
    setAviso(null);
    setResolviendo(id);
    try {
      const res = await apiFetch("/api/mi-caja", { method: "POST", body: JSON.stringify({ accion, id, ...extra }) });
      const d = await res.json().catch(() => ({}));
      if (res.status === 409 && d.parecido) { setAnotado({ id, texto: d.error, op_id: d.op_id }); return; }
      if (!res.ok) throw new Error(d.error || "No se pudo guardar");
      setAnotado(null);
      setAviso(avisoResuelto(p, accion, extra));
      onCambio();
    } catch (e) {
      setError(e.message);
    } finally {
      setResolviendo(null);
    }
  }

  const paraConfirmar = datos.para_confirmar || [];
  const esperando = (datos.esperando || []).filter((p) => (p.pedido ? p.hacia : p.desde) === caja.cuenta);
  const destinos = caja.destinos || [];
  const origenes = caja.origenes || [];

  return (
    <Modal open onClose={onClose} title="📱 Mi caja" maxWidth={520}>
      <div className="flex flex-col gap-3 text-gypi-text">
        {paraConfirmar.map((p) => (
          <PaseParaConfirmar key={p.id} p={p} cajas={datos.cajas} ocupado={resolviendo === p.id} anotado={anotado?.id === p.id ? anotado : null} onResolver={resolver} />
        ))}
        {datos.cajas.length > 1 && (
          <div className="flex flex-col gap-1">
            {datos.titular && <span className="text-[13px] text-gypi-dim">Como titular cargás en cualquier caja o banco: elegí cuál.</span>}
            <SelectBuscable className="g-input w-full" aria-label="Caja" value={caja.cuenta} onChange={(e) => setElegida(e.target.value)}>
              {datos.titular ? (
                <>
                  {datos.cajas.some((c) => c.propia !== false) && (
                    <optgroup label="A tu cargo">
                      {datos.cajas.filter((c) => c.propia !== false).map((c) => <option key={c.cuenta} value={c.cuenta}>{c.nombre}</option>)}
                    </optgroup>
                  )}
                  <optgroup label="Cajas y bancos de la empresa">
                    {datos.cajas.filter((c) => c.propia === false).map((c) => <option key={c.cuenta} value={c.cuenta}>{c.nombre}{c.moneda === "USD" ? " (USD)" : ""}</option>)}
                  </optgroup>
                </>
              ) : datos.cajas.map((c) => <option key={c.cuenta} value={c.cuenta}>{c.nombre}</option>)}
            </SelectBuscable>
          </div>
        )}
        <div>
          <div className="text-[14px] text-gypi-dim">{caja.nombre}</div>
          <div className={`text-[30px] font-extrabold font-mono ${caja.saldo < 0 ? "text-gypi-red" : ""}`}>{plata(caja.saldo, caja.moneda)}</div>
        </div>
        {caja.propia !== false && datos.anticipos_sueldo?.meses?.length > 0 && <AnticiposSueldo resumen={datos.anticipos_sueldo} />}
        <QuePaso key={caja.cuenta} caja={caja} datos={datos} onAbrir={abrir} />
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="g-btn g-btn-primary min-h-[56px] text-[16px]" onClick={() => abrir("gasto")}>➖ Gasté</button>
          <button type="button" className="g-btn g-btn-secondary min-h-[56px] text-[16px]" onClick={() => abrir("ingreso")}>➕ Recibí plata</button>
          {origenes.length > 0 && (
            <button type="button" className="g-btn g-btn-secondary min-h-[48px] text-[15px] col-span-2" onClick={() => abrir("recibi")}>📥 Recibí de otra caja</button>
          )}
          {destinos.length > 0 && (
            <button type="button" className="g-btn g-btn-secondary min-h-[48px] text-[15px] col-span-2" onClick={() => abrir("pasar")}>⇄ Le pasé plata a…</button>
          )}
        </div>
        {esperando.map((p) => (
          <p key={p.id} className="m-0 text-[13px] text-gypi-amber-ink font-semibold">
            ⏳ Esperando que {p.pedido ? p.de_nombre : p.para_nombre} confirme {plata(p.importe, p.moneda)}{p.pedido ? ` de ${p.desde_nombre}` : p.sin_responsable ? ` a ${p.hacia_nombre}` : ""} ({fechaCorta(p.fecha)}){" "}
            <button type="button" className="ml-1 text-[12px] text-gypi-red underline bg-transparent border-none p-0 cursor-pointer" disabled={resolviendo === p.id} onClick={() => resolver(p, "cancelar")}>Cancelar</button>
          </p>
        ))}
        {aviso && <p role="status" className="m-0 text-[14px] text-gypi-green-ink font-semibold">✓ {aviso}</p>}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <h3 className="m-0 mt-1 text-[14px] font-bold text-gypi-dim">Últimos movimientos</h3>
        {caja.movimientos.length ? (
          <ul className="list-none m-0 p-0 flex flex-col" aria-label="Movimientos de mi caja">
            {caja.movimientos.map((m) => (
              <li key={m.id} className="py-2 border-b border-gypi-border last:border-b-0 flex items-start gap-2 text-[14px]">
                <span className="font-mono text-[12px] text-gypi-dim pt-0.5">{fechaCorta(m.fecha)}</span>
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold">{m.concepto}</span>
                  {detalleMovimiento(m, caja.nombre) && <span className="block text-[13px] text-gypi-dim break-words">{detalleMovimiento(m, caja.nombre)}</span>}
                  {m.estado === "para_revisar" && <span className="block text-[12px] text-gypi-amber-ink font-semibold">Falta que el dueño lo revise</span>}
                  {m.comprobante_url && <a href={m.comprobante_url} target="_blank" rel="noopener noreferrer" className="text-[12px] text-gypi-cyan underline">🧾 Ticket</a>}
                  {m.propia && m.estado === "para_revisar" && (
                    <button type="button" className="ml-2 text-[12px] text-gypi-red underline bg-transparent border-none p-0 cursor-pointer" onClick={() => anular(m.id)}>Anular</button>
                  )}
                </span>
                <span className={`font-mono font-semibold ${m.sale ? "text-gypi-red" : "text-gypi-green-ink"}`}>{m.sale ? `−${plata(m.sale, caja.moneda)}` : `+${plata(m.entra, caja.moneda)}`}</span>
              </li>
            ))}
          </ul>
        ) : <p className="m-0 text-[14px] text-gypi-dim">Todavía no hay movimientos.</p>}
      </div>
      {pase && (
        <PaseEntreCajas key={pase} accion={pase} caja={caja} otras={pase === "pasar" ? destinos : origenes} hoy={datos.hoy} inicial={inicial}
          onCerrar={() => setPase(null)}
          onHecho={(otra) => { setPase(null); setAviso(avisoPase(pase, caja, otra)); onCambio(); }} />
      )}
      {cargar && (
        <Cargar caja={caja} clase={cargar} conceptos={datos.conceptos || { gastos: [], ingresos: [] }} hoy={datos.hoy} conStock={Boolean(datos.con_stock)} clientes={datos.clientes || []} proyectos={datos.proyectos || []} proveedores={datos.proveedores || []} inicial={inicial}
          onOtraCaja={cargar === "ingreso" && origenes.length ? () => { setCargar(null); setInicial({}); setPase("recibi"); } : null}
          onCerrar={() => setCargar(null)}
          onHecho={() => { setCargar(null); setAviso(`${cargar === "gasto" ? "Gasto cargado" : "Plata recibida cargada"}${caja.propia === false ? ` en ${caja.nombre}: ya está confirmado` : ": ya cuenta en tu saldo y el dueño lo va a revisar"}`); onCambio(); }} />
      )}
    </Modal>
  );
}
