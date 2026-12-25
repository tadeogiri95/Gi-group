'use client';
// app/components/FinanzasCargar.jsx — el botón ➕ Cargar de Finanzas (etapa 3
// de la auditoría de Finanzas integrada, 14/11).
//
// Antes cada pantalla tenía su propio formulario para lo mismo (una factura se
// cargaba por 8 caminos, un pago por 7, un cobro por 6). Ahora el mismo botón
// aparece en el Inicio de Finanzas, en Tesorería (con la caja elegida), en la
// ficha de cada proveedor y de cada cliente, y abre siempre el mismo
// formulario de cada documento, ya completado con lo que se sabe:
//   🧾 Factura o gasto → FinanzasCargarGasto (con o sin factura)
//   💸 Pagos → varios a la vez, pagados ya o en una orden de pago para el CFO
//      (FinanzasPagosVarios, 19/11; antes "Pago a un proveedor")
//   💵 Cobro de un cliente → Cobrar (FinanzasClientes)
//   ⇄ Entre cajas → Pasar plata entre cajas (FinanzasTransferir)
//   💱 Dólares → Comprar o vender dólares, con la diferencia de cotización (FinanzasDolares, 14/11)
//   🏠 Cobro del Desarrollismo → el formulario general con el tipo, la caja y la obra (15/11)
//   🏦 Cheque propio / recibido → el formulario de Cheques (NuevoCheque, C1 07/12)
//   📒 Asiento de registro o de ajuste → el del Mayor (NuevoAsiento, C3 07/12)
//   💳 Consumos de tarjeta → la planilla de consumos de una tarjeta (FinanzasTarjeta, 16/12)
//   A5 (17/12): 🏦 Plazos fijos del banco, 📈 Títulos o bonos, 📊 Rendimiento de un FCI,
//      👷 Liquidación de sueldos y 👷 Sueldos de una liquidación (pagarla): los mismos
//      formularios de sus pantallas, que ahora quedan para consultar
//   Otra operación → el formulario general (FinanzasNuevaOperacion)
//
// A4 de la auditoría del 17/12: el botón se llama ➕ Registrar y pregunta
// "¿Qué pasó?" con seis respuestas grandes (Pagué algo, Cobré algo, Llegó una
// factura, Moví plata, Cheque, Ajuste contable; app/lib/registrarTexto.js),
// "Lo que más cargás" (en este equipo) y un buscador que entiende "pagué la
// luz de EDENOR 85.000" y abre el formulario con todo puesto. Desde una
// pantalla con su propia lista (Cheques, Clientes) sigue la lista corta.
import { useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { useApagado } from "../hooks/useApagado";
import { hoyAr } from "../lib/finanzasOperaciones";
import CargarGasto from "./FinanzasCargarGasto";
import { NuevaOperacion } from "./FinanzasNuevaOperacion";
import Transferir from "./FinanzasTransferir";
import Dolares from "./FinanzasDolares";
import { leerDatosPagos } from "./FinanzasPagos";
import PagosVarios from "./FinanzasPagosVarios";
import { Cobrar } from "./FinanzasClientes";
import { NuevoCheque } from "./FinanzasCheques";
import { NuevoAsiento } from "./FinanzasMayor";
import ConsumosTarjeta from "./FinanzasTarjeta";
import { RegistrarPlazoFijo } from "./FinanzasPlazosFijos";
import { RegistrarFci, RegistrarTitulo } from "./FinanzasInversiones";
import { RegistrarLiquidacion, RegistrarPagoSueldos } from "./FinanzasSueldos";
import { VentanaAltaPersona } from "./AltaPersona";
import { TIPO_COBRO_DESARROLLISMO } from "../lib/finanzasDesarrollismo";
import { Modal, SelectBuscable, Spinner } from "./ui";
import { VentanaCargarFactura } from "./CargarFactura";
import { caminosFactura, pedirFacturaEnCompras } from "../lib/cargarFactura";
import { CLAVE_USO, PREGUNTAS, entenderTexto, masUsadas, sumarUso } from "../lib/registrarTexto";

/** Lo que se puede cargar, en el orden en que se muestra. */
export const DOCUMENTOS = [
  { id: "gasto", icono: "🧾", nombre: "Factura o gasto", detalle: "Una compra o un gasto, con factura o sin factura. Si ya se pagó, también el pago." },
  { id: "pago", icono: "💸", nombre: "Pagos", detalle: "Uno o varios, con su comprobante. Se pagan ya o van en una orden de pago para que el CFO firme." },
  { id: "cobro", icono: "💵", nombre: "Cobro de un cliente", detalle: "Efectivo, transferencia, dólares o cheque. Suma en su cuenta corriente." },
  { id: "cheque_propio", icono: "🏦", nombre: "Cheque propio a un proveedor", detalle: "Un cheque o e-cheq que firmamos. Baja la deuda con el proveedor y queda para debitar del banco." },
  { id: "cheque_tercero", icono: "🏦", nombre: "Cheque recibido", detalle: "Un cheque que nos dieron. Queda en cartera para depositar o entregar." },
  { id: "cajas", icono: "⇄", nombre: "Entre cajas y bancos", detalle: "Pasar plata de una caja o banco a otro." },
  { id: "desarrollismo", icono: "🏠", nombre: "Cobro del Desarrollismo", detalle: "Seña o cuota por la venta de una unidad. Va a Anticipo de Clientes, imputada a su obra." },
  { id: "tarjeta", icono: "💳", nombre: "Consumos de tarjeta", detalle: "Subí la planilla de consumos de una tarjeta de crédito. Cada consumo va a su cuenta contra «Tarjeta … a pagar»." },
  { id: "dolares", icono: "💱", nombre: "Comprar o vender dólares", detalle: "Pesos por dólares o al revés. En una venta, Gypi calcula la ganancia o la pérdida por diferencia de cotización." },
  // A5 (17/12): lo que antes tenía su formulario solo en su pantalla
  { id: "plazo_fijo", icono: "🏦", nombre: "Plazos fijos del banco", detalle: "Importá la planilla del banco: se cargan los nuevos sin repetir y el interés va aparte." },
  { id: "titulo", icono: "📈", nombre: "Títulos o bonos", detalle: "Un título público o privado nuevo, comprado o que ya teníamos, con sus láminas." },
  { id: "fci", icono: "📊", nombre: "Rendimiento de un FCI", detalle: "Actualizá el fondo con su saldo real: la diferencia es la ganancia o la pérdida." },
  { id: "sueldos", icono: "👷", nombre: "Liquidación de sueldos", detalle: "La liquidación del período: va al libro como sueldos y después se marca lo pagado." },
  { id: "sueldos_pago", icono: "👷", nombre: "Sueldos de una liquidación", detalle: "Lo que falta pagar de una liquidación confirmada, empleado por empleado." },
];
/** A5: los que leen sus propios datos (no las listas de Finanzas). */
const CON_DATOS_PROPIOS = new Set(["tarjeta", "plazo_fijo", "titulo", "fci", "sueldos", "sueldos_pago"]);

async function leer(url, error) {
  const res = await apiFetch(url);
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || error);
  return d;
}
// Las listas de Finanzas (tipos, cuentas, cajas, proveedores, OT): con un solo día alcanza
const leerListas = () => { const h = hoyAr(); return leer(`/api/finanzas/operaciones?desde=${h}&hasta=${h}`, "No se pudieron cargar las listas de Finanzas"); };
const leerClientes = () => leer("/api/finanzas/clientes", "No se pudieron cargar los clientes");
const leerCheques = () => leer("/api/finanzas/cheques", "No se pudieron cargar los cheques");
const esCheque = (id) => id === "cheque_propio" || id === "cheque_tercero";

/** Primero el cliente (si no vino elegido), después el cobro. */
function ElegirClienteCobro({ datos, onElegido, onCerrar }) {
  const [id, setId] = useState("");
  const [alta, setAlta] = useState(null);
  const lista = (datos.clientes || []).filter((c) => c.activo !== false && !c.unido_a);
  return (
    <Modal open onClose={onCerrar} title="Cobro de un cliente" maxWidth={480}>
      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-text">
          ¿Quién pagó?
          <SelectBuscable className="g-input w-full" aria-label="Cliente que pagó" value={id} onChange={(e) => setId(e.target.value)}
            nuevo={{ etiqueta: "Nuevo cliente", onElegir: (nombre) => setAlta({ nombre }) }}>
            <option value="">Elegí el cliente</option>
            {lista.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </SelectBuscable>
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={!id} onClick={() => onElegido(lista.find((c) => String(c.id) === String(id)))}>Seguir</button>
        </div>
      </div>
      <VentanaAltaPersona abierta={!!alta} onCerrar={() => setAlta(null)} nombre={alta?.nombre || ""} rol="cliente"
        onCreada={(p) => { if (p?.cliente_id) onElegido({ id: p.cliente_id, nombre: p.nombre, activo: true }); }} />
    </Modal>
  );
}


/** Lo que más se carga, guardado en este equipo (nunca falla). */
function leerUso() {
  try { return JSON.parse(globalThis.localStorage?.getItem(CLAVE_USO) || "{}") || {}; } catch { return {}; }
}
function guardarUso(clave) {
  try { globalThis.localStorage?.setItem(CLAVE_USO, JSON.stringify(sumarUso(leerUso(), clave))); } catch { /* sin lugar: no pasa nada */ }
}

/** Un renglón grande con el nombre y el detalle. */
function BotonOpcion({ op, disabled, onClick }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick}
      className="w-full min-h-[60px] text-left px-3 py-2 rounded-xl border border-gypi-border bg-gypi-surface cursor-pointer disabled:opacity-60">
      <span className="block text-[15px] font-bold text-gypi-text">{op.icono} {op.nombre}</span>
      <span className="block text-[12px] text-gypi-dim">{op.detalle}</span>
    </button>
  );
}

/**
 * A4: ➕ Registrar — "¿Qué pasó?". Seis preguntas, lo que más se carga y el
 * buscador. Elegir una respuesta llama onElegir(opcion, entendido?).
 */
function Registrar({ cargando, error, onElegir, onCerrar }) {
  const [pregunta, setPregunta] = useState(null);
  const [texto, setTexto] = useState("");
  const [listas, setListas] = useState(null);
  const [frecuentes] = useState(() => masUsadas(leerUso()));
  // Las listas (proveedores, clientes, cuentas, cajas) se leen al empezar a escribir
  useEffect(() => {
    if (!texto.trim() || listas) return;
    let vivo = true;
    leerListas().then((d) => { if (vivo) setListas(d); }).catch(() => { if (vivo) setListas({}); });
    return () => { vivo = false; };
  }, [texto, listas]);
  const entendido = texto.trim().length >= 3 ? entenderTexto(texto, listas || {}) : null;
  const abierta = PREGUNTAS.find((p) => p.id === pregunta);

  return (
    <Modal open onClose={onCerrar} title="➕ Registrar: ¿qué pasó?" maxWidth={600}>
      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-text">
          Contalo con tus palabras
          <input type="search" className="g-input min-h-[48px] text-[15px]" aria-label="Qué pasó, con tus palabras" autoComplete="off"
            placeholder="Por ejemplo: pagué la luz de EDENOR 85.000" value={texto} onChange={(e) => setTexto(e.target.value)} />
        </label>
        {texto.trim().length >= 3 && (
          entendido ? (
            <section aria-label="Lo que entendí" className="rounded-xl border border-gypi-violet/40 bg-gypi-violet/10 p-3 flex flex-col gap-2">
              <span className="text-[12px] font-semibold text-gypi-dim">Entendí:</span>
              <span className="text-[15px] font-bold text-gypi-text">{entendido.resumen.join(" · ")}</span>
              {!listas && <span className="text-[12px] text-gypi-dim">Buscando proveedores y cuentas…</span>}
              <button type="button" className="g-btn g-btn-primary min-h-[48px]" disabled={cargando} onClick={() => onElegir(entendido.opcion, entendido)}>Seguir con esto</button>
            </section>
          ) : (
            <p className="m-0 text-[13px] text-gypi-dim">No lo entendí. Probá con “pagué…”, “cobré…”, “llegó la factura de…” o elegí abajo.</p>
          )
        )}
        {!abierta && frecuentes.length > 0 && (
          <section aria-label="Lo que más cargás" className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-gypi-dim">Lo que más cargás</span>
            <div className="flex flex-wrap gap-2">
              {frecuentes.map((op) => (
                <button key={op.clave} type="button" className="g-btn g-btn-secondary min-h-[44px]" disabled={cargando} onClick={() => onElegir(op)}>{op.icono} {op.nombre}</button>
              ))}
            </div>
          </section>
        )}
        {abierta ? (
          <section aria-label={abierta.nombre} className="flex flex-col gap-2">
            <button type="button" className="self-start min-h-[44px] px-1 bg-transparent border-none text-[13px] font-semibold text-gypi-violet underline cursor-pointer" onClick={() => setPregunta(null)}>← Otra pregunta</button>
            <b className="text-[16px]">{abierta.icono} {abierta.nombre}</b>
            {abierta.opciones.map((op) => <BotonOpcion key={op.clave} op={op} disabled={cargando} onClick={() => onElegir(op)} />)}
          </section>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {PREGUNTAS.map((p) => (
              <button key={p.id} type="button" disabled={cargando} onClick={() => setPregunta(p.id)}
                className="min-h-[80px] flex flex-col items-center justify-center gap-1 px-2 py-3 rounded-xl border border-gypi-border bg-gypi-surface cursor-pointer text-[15px] font-bold text-gypi-text disabled:opacity-60">
                <span aria-hidden="true" className="text-[24px]">{p.icono}</span>
                {p.nombre}
              </button>
            ))}
          </div>
        )}
        {cargando && <div className="flex justify-center py-2"><Spinner /></div>}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
      </div>
    </Modal>
  );
}

/**
 * La ventana de ➕ Registrar (antes ➕ Cargar): elegir qué se carga y abrir su formulario.
 * @param {{ contexto?: { proveedorId?, cliente?: { id, nombre }, caja?, hacia?, cuenta?, proyectoId?, cuentaGasto? }, documentos?: string[],
 *   onPago?: () => void, onCerrar: () => void, onHecho?: (doc: string) => void }} props
 *   onPago: la ficha del proveedor abre su propio pago (con las facturas pendientes para elegir).
 *   onIr + conCompras (D2, 28/11): "🧾 Factura o gasto" pregunta primero de qué proveedor es; si es de una
 *   orden de compra o son materiales sin orden, sigue en Compras (app/lib/cargarFactura.js).
 */
export function VentanaCargar({ contexto: contextoInicial = {}, documentos = null, onPago = null, onCerrar, onHecho, onIr = null, conCompras = false }) {
  const sinOrdenes = useApagado("ordenes_compra");
  const [doc, setDoc] = useState(null);
  // A4 (17/12): lo que se sabe crece con lo que se escribió en el buscador (proveedor, caja)
  const [contexto, setContexto] = useState(contextoInicial);
  const [datos, setDatos] = useState(null);
  const [cliente, setCliente] = useState(contexto.cliente || null);
  // A2 (17/12): lo que trae "otra operación" al pasarla a 🧾 Factura o gasto;
  // A4: también "Un gasto que ya pagué" y lo que entendió el buscador
  const [desdeOtra, setDesdeOtra] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState(null);
  const opciones = DOCUMENTOS.filter((d) => !documentos || documentos.includes(d.id));
  // Con un solo documento (por ejemplo "🧾 Factura o gasto" en la ficha del proveedor) se abre directo
  const directo = documentos?.length === 1 ? documentos[0] : null;
  useEffect(() => { if (directo) elegir(directo); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // D2: sin proveedor ya elegido, la factura pasa antes por 🧾 Cargar factura
  const preguntarFactura = Boolean(onIr && conCompras && !directo && !contexto.proveedorId);
  async function elegir(id, deFactura = false) {
    if (id === "pago" && onPago) { onCerrar(); onPago(); return; }
    if (id === "gasto" && preguntarFactura && !deFactura) { setError(null); setDoc("factura"); return; }
    // La planilla de la tarjeta, los plazos fijos, las inversiones y los sueldos traen sus propios datos
    if (CON_DATOS_PROPIOS.has(id)) { setError(null); setDoc(id); return; }
    setError(null);
    setCargando(true);
    try {
      const d = id === "pago" ? await leerDatosPagos() : id === "cobro" ? await leerClientes() : esCheque(id) ? await leerCheques() : await leerListas();
      if (id === "desarrollismo" && d.tipos?.length && !d.tipos.some((t) => t.codigo === TIPO_COBRO_DESARROLLISMO && t.activo !== false)) {
        throw new Error("Falta el tipo «Desarrollismo: cobros por ventas»: pasá los tipos nuevos en Finanzas → Configuración → 🏷 Tipos de operación nuevos.");
      }
      if (id !== "pago" && id !== "cobro" && !esCheque(id) && !d.tipos?.length) throw new Error("Primero copiá el libro en Finanzas → Configuración: sin tipos de operación no se puede cargar.");
      setDatos(d);
      setDoc(id);
    } catch (e) {
      setError(e.message);
    } finally {
      setCargando(false);
    }
  }
  /** A4: una respuesta de ➕ Registrar (o lo que entendió el buscador). */
  function elegirOpcion(op, entendido = null) {
    guardarUso(op.clave);
    const inicial = { ...(op.inicial || {}), ...(entendido?.inicial || {}) };
    setDesdeOtra(Object.keys(inicial).length ? inicial : null);
    if (entendido?.contexto) setContexto((c) => ({ ...c, ...entendido.contexto }));
    if (entendido?.cliente) setCliente(entendido.cliente);
    // Un gasto ya pagado (luz, honorarios) o con el proveedor ya nombrado no pasa por "¿de qué proveedor es?"
    const sinPreguntar = op.clave === "gasto_pagado" || Boolean(entendido?.contexto?.proveedorId);
    elegir(op.doc, sinPreguntar);
  }
  const hecho = () => { onHecho?.(doc); onCerrar(); };

  if (doc === "factura") {
    return (
      <VentanaCargarFactura caminos={caminosFactura({ comprador: true, oficina: true, finanzas: true, ordenes: !sinOrdenes })} onCerrar={onCerrar}
        onElegir={(e) => {
          if (e.camino === "gasto") { setDoc(null); elegir("gasto", true); return; }
          pedirFacturaEnCompras(e);
          onCerrar();
          onIr("inventario:compras");
        }} />
    );
  }
  if (doc === "gasto") {
    const inicial = {
      ...(contexto.proveedorId ? { proveedor_id: String(contexto.proveedorId) } : {}),
      ...(contexto.proyectoId ? { proyecto_id: String(contexto.proyectoId) } : {}),
      ...(contexto.caja ? { cuenta_caja: contexto.caja } : {}),
      ...(contexto.cuentaGasto ? { cuenta_gasto: contexto.cuentaGasto } : {}),
      ...(desdeOtra || {}),
    };
    return <CargarGasto datos={datos} inicial={inicial} onCerrar={onCerrar} onGuardada={hecho} />;
  }
  if (doc === "pago") {
    return <PagosVarios datos={datos} proveedorId={contexto.proveedorId || null} onCerrar={onCerrar} onHecho={hecho} />;
  }
  if (doc === "cobro") {
    if (!cliente) return <ElegirClienteCobro datos={datos} onElegido={setCliente} onCerrar={onCerrar} />;
    return <Cobrar datos={datos} cliente={cliente} proyectoId={contexto.proyectoId || ""} cajaInicial={contexto.caja || ""} onCerrar={onCerrar} onHecho={hecho} />;
  }
  if (esCheque(doc)) {
    const inicial = {
      ...(contexto.proveedorId ? { proveedor_id: contexto.proveedorId } : {}),
      ...(contexto.cliente?.id ? { cliente_id: contexto.cliente.id } : {}),
      ...(contexto.caja ? { cuenta_banco: contexto.caja } : {}),
    };
    return <NuevoCheque clase={doc === "cheque_propio" ? "propio" : "tercero"} datos={datos} inicial={inicial} onCerrar={onCerrar} onGuardado={hecho} />;
  }
  if (doc === "cajas") return <Transferir datos={datos} desdeInicial={contexto.caja || ""} haciaInicial={contexto.hacia || ""} onCerrar={onCerrar} onHecho={hecho} />;
  if (doc === "tarjeta") return <ConsumosTarjeta cuentaInicial={contexto.cuenta || ""} onCerrar={onCerrar} onImportado={hecho} />;
  // A5 (17/12): los mismos formularios de Plazos fijos, Inversiones y Sueldos
  if (doc === "plazo_fijo") return <RegistrarPlazoFijo onCerrar={onCerrar} onHecho={hecho} />;
  if (doc === "titulo") return <RegistrarTitulo onCerrar={onCerrar} onHecho={hecho} />;
  if (doc === "fci") return <RegistrarFci cuenta={contexto.caja || ""} onCerrar={onCerrar} onHecho={hecho} />;
  if (doc === "sueldos") return <RegistrarLiquidacion onCerrar={onCerrar} onHecho={hecho} />;
  if (doc === "sueldos_pago") return <RegistrarPagoSueldos onCerrar={onCerrar} onHecho={hecho} />;
  if (doc === "dolares") return <Dolares datos={datos} cajaInicial={contexto.caja || ""} onCerrar={onCerrar} onHecho={hecho} />;
  // 15/11: la seña o la cuota de un comprador, imputada a la obra (finanzasDesarrollismo.js)
  if (doc === "desarrollismo") {
    return <NuevaOperacion datos={datos} cajaInicial={contexto.caja || ""} inicial={{ tipo: TIPO_COBRO_DESARROLLISMO }} titulo="🏠 Cobro del Desarrollismo" onCerrar={onCerrar} onGuardada={hecho} />;
  }
  // C3 (07/12): el mismo asiento del Mayor y de Devengamiento; desde una cuenta, en el debe
  if (doc === "asiento") {
    const inicial = { fecha: hoyAr(), tipo: "", cuenta_debe: contexto.cuenta || "", cuenta_haber: "", importe: "", descripcion: "" };
    return <NuevoAsiento datos={datos} inicial={inicial} onCerrar={onCerrar} onGuardado={hecho} />;
  }
  if (doc === "otra") {
    const inicial = {
      ...(contexto.proveedorId ? { proveedor_id: contexto.proveedorId } : {}),
      ...(contexto.proyectoId ? { proyecto_id: contexto.proyectoId } : {}),
    };
    return <NuevaOperacion datos={datos} cajaInicial={contexto.caja || ""} inicial={inicial} onCerrar={onCerrar} onGuardada={hecho}
      onPasarAGasto={(g) => { setDesdeOtra(g); setDoc("gasto"); }} />;
  }

  if (directo && !error) return cargando ? <Modal open onClose={onCerrar} title="Cargando…" maxWidth={360}><div className="flex justify-center py-4"><Spinner /></div></Modal> : null;

  // Desde una pantalla con su lista (Cheques, Clientes): la lista corta de siempre
  if (documentos) {
    return (
      <Modal open onClose={onCerrar} title="¿Qué querés cargar?" maxWidth={560}>
        <div className="flex flex-col gap-2">
          {opciones.map((d) => <BotonOpcion key={d.id} op={d} disabled={cargando} onClick={() => elegir(d.id)} />)}
          {cargando && <div className="flex justify-center py-2"><Spinner /></div>}
          {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        </div>
      </Modal>
    );
  }
  return <Registrar cargando={cargando} error={error} onElegir={elegirOpcion} onCerrar={onCerrar} />;
}
/**
 * El botón ➕ Registrar (A4; antes ➕ Cargar).
 * @param {{ contexto?: object, documentos?: string[], onPago?: () => void, onHecho?: (doc: string) => void, onIr?: (destino: string) => void, conCompras?: boolean, className?: string, children?: any }} props
 */
export default function BotonCargar({ contexto, documentos, onPago, onHecho, onIr, conCompras, className = "g-btn g-btn-primary", children }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setAbierta(true)}>{children || "➕ Registrar"}</button>
      {abierta && <VentanaCargar contexto={contexto} documentos={documentos} onPago={onPago} onIr={onIr} conCompras={conCompras} onCerrar={() => setAbierta(false)} onHecho={onHecho} />}
    </>
  );
}
