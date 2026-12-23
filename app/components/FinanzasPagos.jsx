'use client';
// app/components/FinanzasPagos.jsx — Finanzas → 💸 Pagos (parte F2b, 2;
// migración 175; /api/finanzas/pagos; reglas en app/lib/finanzasPagos.js).
//
// La Orden de Pago: desde la ficha del proveedor (botón 💸 Pagar) o desde
// acá se eligen las compras que se pagan y con qué (efectivo, transferencia,
// e-cheq Credicoop o cheques de la cartera). El dueño la paga cuando quiere
// (💸 Registrar pago: ahí se generan las operaciones y los cheques), sin
// esperar a nadie. Al CFO se le manda por WhatsApp solo para que sepa lo que
// tiene para firmar en el banco (/op/<token>, sin usuario; 13/11): puede
// apretar 👍 Visto. El PDF sale de la ventana de imprimir.
//
// 12/11 (migración 186): 📋 Resumen para el CFO junta varias órdenes, con el
// comprobante de cada una (foto, opcional) y la suma de lo inmediato
// (efectivo y transferencia) y de los cheques. Se lo invita al CFO por
// WhatsApp (/op/resumen/<token>, solo para mirar) o se exporta en PDF.
// 20/11: cada e-cheq puede llevar el plazo fijo nuevo que lo calza (🏦); la
// orden y el resumen muestran "A rescatar del FCI" (transferencias + plazos).
// 04/12: 🤝 "Lo paga un cliente": un cliente le paga directo al proveedor;
// baja lo que nos debe y lo que le debemos, sin caja ni banco.
// 20/12 (sugerencia P4 del manual): la orden nueva (desde acá o desde la
// ficha del proveedor) avisa si paga más de lo que se le debe, igual que
// ➕ Registrar → Pagos: es un gasto del mes (se devenga al guardar) o un
// anticipo hasta que llegue la factura.
// Solo el rol Dueño (la pantalla ni aparece para los demás).
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { hoyAr, numero, plata } from "../lib/finanzasOperaciones";
import { numeroWhatsapp } from "../lib/compras";
import {
  ESTADOS_ORDEN, FORMAS_CON_TERCERO, FORMAS_PAGO, SIN_PAGAR, accionesOrden, formasRepetidas, textoFormasRepetidas, adjuntosDe, comprobantesFactura, cuentasParaPagar, diasPlazo, fechaCorta, imprimirOrdenPago, mandadaAlCfo, sinRegistrar, sumasPagos, textoForma, textoPlazo, textoWhatsappCfo, venceElPlazo, vistaPorCfo,
} from "../lib/finanzasPagos";
import { Chip, Modal, SelectBuscable, Spinner } from "./ui";
import { useToast } from "./ui/Toast";
import ElegirProveedor from "./FinanzasElegirProveedor";
import { saldosPorOc } from "../lib/finanzasProveedores";
import {
  ESTADOS_RESUMEN, iconoClase, imprimirResumenPago, puedeEntrar, renglonesResumen, textoWhatsappResumen, totalesResumen,
} from "../lib/finanzasResumenPago";
import { fotoBase64, subirImagen } from "../lib/foto";
import Comprobantes from "./FinanzasComprobantes";
import RescateFci from "./RescateFci";
import AvisoSinDevengar from "./FinanzasAvisoSinDevengar";
import { conOpId, olvidarOp } from "../lib/operacionUnica";
import {
  DESTINO_ANTICIPO, DESTINO_YA_CARGADA, conceptoPropuesto, conceptosParaDevengar, destinoDe, erroresDevengar, gastoParaDevengar, notaAnticipo, pedidoReponer, sinDevengar,
} from "../lib/finanzasSinDevengar";
import SeleccionarTodos from "./ui/SeleccionarTodos";
import { AvisoContable, useContable } from "./FinanzasContable";
import { ACCIONES_CONTABLE, esperaAlDueno, ordenesParaAprobar } from "../lib/finanzasContable";

const normal = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** P4: el gasto sin factura que se devenga al guardar la orden (mismo pedido que ➕ Registrar → Pagos). */
async function devengarGasto(gasto) {
  const canal = "orden-devengar";
  const res = await apiFetch("/api/finanzas/operaciones", { method: "POST", body: JSON.stringify(conOpId(canal, { accion: "gasto", gasto })) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`No se pudo devengar el gasto: ${d.error || "error"}`);
  olvidarOp(canal);
}

async function postPagos(body) {
  const res = await apiFetch("/api/finanzas/pagos", { method: "POST", body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(d.error || "No se pudo guardar"), { datos: d });
  return d;
}

/** Abre WhatsApp con el link para el CFO. */
function mandarWhatsapp(orden, url, datos) {
  const texto = textoWhatsappCfo(orden, url, { empresa: datos.empresa?.nombre || "", cfo: datos.cfo?.nombre || "" });
  const tel = numeroWhatsapp(datos.cfo?.telefono);
  window.open(`https://wa.me/${tel || ""}?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
}

/** Abre WhatsApp invitando al CFO a ver el resumen. */
export function mandarWhatsappResumen(resumen, ordenes, url, datos) {
  const texto = textoWhatsappResumen(resumen, ordenes, url, { empresa: datos.empresa?.nombre || "", cfo: datos.cfo?.nombre || "" });
  const tel = numeroWhatsapp(datos.cfo?.telefono);
  window.open(`https://wa.me/${tel || ""}?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
}

/** Subir (o cambiar) la foto del comprobante: de la cámara o de la galería. */
function BotonComprobante({ url, etiqueta = "📎 Comprobante", onSubido, disabled }) {
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState(null);
  async function elegir(file) {
    if (!file) return;
    setSubiendo(true);
    setError(null);
    try {
      onSubido(await subirImagen(await fotoBase64(file)));
    } catch (e) {
      setError(e.message);
    }
    setSubiendo(false);
  }
  return (
    <span className="inline-flex flex-col gap-0.5">
      <label className={`g-btn g-btn-secondary text-[13px] cursor-pointer ${disabled ? "opacity-50" : ""}`}>
        {subiendo ? "Subiendo…" : url ? "📎 Cambiar comprobante" : etiqueta}
        <input type="file" accept="image/*" className="hidden" aria-label={url ? "Cambiar comprobante" : "Cargar comprobante"} disabled={disabled || subiendo} onChange={(e) => elegir(e.target.files?.[0])} />
      </label>
      {error && <span role="alert" className="text-[12px] text-gypi-red">{error}</span>}
    </span>
  );
}

function campo(label, input) {
  return <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-text">{label}{input}</label>;
}

/* ─── Nueva orden ────────────────────────────────────────────────────── */

/** 04/12: qué pasa con la cuenta del cliente que paga (y aviso si paga más de lo que debe). */
export function AvisoCliente({ cliente, importe }) {
  if (!cliente) return null;
  const saldo = cliente.saldo;
  const pasa = saldo != null && importe > 0 && importe - saldo >= 0.01;
  return (
    <p className={`order-last w-full m-0 text-[12px] ${pasa ? "text-gypi-amber-ink" : "text-gypi-dim"}`} data-testid="aviso-cliente">
      {pasa
        ? `⚠ ${cliente.nombre} debe ${plata(Math.max(0, saldo), "ARS")}: pagaría ${plata(importe - Math.max(0, saldo), "ARS")} de más, que quedan a su favor.`
        : "Baja lo que nos debe el cliente y lo que le debemos al proveedor. No pasa por la caja ni el banco."}
    </p>
  );
}

/** Una forma guardada en la orden, como la muestra el formulario (✏ Corregir, 06/12). */
export function formaParaEditar(f) {
  const texto = (n) => (n == null || n === "" ? "" : String(n).replace(".", ","));
  const base = { forma: f.forma, ...FORMA_VACIA[f.forma], ...terceroParaEditar(f.tercero) };
  if (f.forma === "cheque_tercero") return { ...base, cheque_id: String(f.cheque_id ?? "") };
  if (f.forma === "cliente") return { ...base, cliente_id: String(f.cliente_id ?? ""), importe: texto(f.importe) };
  if (f.forma === "echeq") {
    return {
      ...base, importe: texto(f.importe), fecha_pago: f.fecha_pago || "", numero: f.numero || "",
      ...(f.plazo_fijo ? { pf: true, pf_importe: texto(f.plazo_fijo.importe), pf_vence: f.plazo_fijo.vencimiento || "" } : {}),
    };
  }
  return { ...base, cuenta: f.cuenta || "", importe: texto(f.importe) };
}

/** 17/12: el tercero guardado (proveedor del proveedor), como lo muestra el formulario. */
const terceroParaEditar = (t) => (t?.nombre ? { ter: true, ter_nombre: t.nombre, ter_cuit: t.cuit || "", ter_cbu: t.cbu || "" } : {});

/**
 * 17/12: casilla "Se le paga a un proveedor de A" de una forma de pago, con a
 * quién (nombre, CUIT y CBU opcionales). Baja igual lo que le debemos a A.
 */
export function CampoTercero({ forma, proveedorNombre, onTildar, onCambiar }) {
  const de = proveedorNombre || "el proveedor";
  return (
    <div className="order-last w-full flex flex-col gap-2" data-testid="campo-tercero">
      <label className="flex items-center gap-2 text-[13px] min-h-[44px] cursor-pointer">
        <input type="checkbox" checked={!!forma.ter} onChange={onTildar} aria-label={`Se le paga a un proveedor de ${de}`} />
        👉 Se le paga a un proveedor de {de} (opcional)
      </label>
      {forma.ter && (
        <div className="flex flex-wrap items-end gap-2 pl-6">
          {campo("A quién se le paga", <input className="g-input flex-1 min-w-[180px]" aria-label="A quién se le paga" maxLength={120} placeholder="Nombre" value={forma.ter_nombre || ""} onChange={onCambiar("ter_nombre")} />)}
          {campo("CUIT (opcional)", <input className="g-input w-[140px] font-mono" inputMode="numeric" aria-label="CUIT del tercero" maxLength={13} value={forma.ter_cuit || ""} onChange={onCambiar("ter_cuit")} />)}
          {campo("CBU o alias (opcional)", <input className="g-input w-[200px] font-mono" aria-label="CBU o alias del tercero" maxLength={40} value={forma.ter_cbu || ""} onChange={onCambiar("ter_cbu")} />)}
          <p className="w-full m-0 text-[12px] text-gypi-dim">Sale de nuestra caja o banco y baja lo que le debemos a {de}. A quien se le paga no se le toca la cuenta.</p>
        </div>
      )}
    </div>
  );
}

/** 17/12: saca los campos del tercero del formulario y arma { tercero } para mandar. */
export function terceroParaMandar({ ter, ter_nombre: nombre, ter_cuit: cuit, ter_cbu: cbu, ...f }) {
  return { ...f, ...(ter && FORMAS_CON_TERCERO.includes(f.forma) ? { tercero: { activo: true, nombre: nombre || "", cuit: cuit || "", cbu: cbu || "" } } : {}) };
}

const FORMA_VACIA = { efectivo: { cuenta: "", importe: "" }, transferencia: { cuenta: "", importe: "" }, echeq: { importe: "", fecha_pago: "", numero: "", pf: false, pf_importe: "", pf_vence: "" }, cheque_tercero: { cheque_id: "" }, cliente: { cliente_id: "", importe: "" } };

/**
 * @param {{ datos: object, proveedorId?: number, pendientes?: { op: object, falta: number }[], onCerrar: Function, onGuardada: Function }} props
 *   pendientes: las compras sin pagar del proveedor (de la ficha), para elegir qué se paga.
 */
export function NuevaOrden({ datos: datosBase, proveedorId = null, pendientes = [], corregir = null, onCerrar, onGuardada }) {
  const toast = useToast();
  // ✏ Corregir (06/12): corregir = la orden con lo que se cargó. Sus cheques
  // de terceros (ya entregados si estaba pagada) se pueden volver a elegir.
  const datos = useMemo(() => {
    if (!corregir) return datosBase;
    const ids = new Set(datosBase.cheques.map((c) => String(c.id)));
    const propios = (corregir.formas || []).filter((f) => f.forma === "cheque_tercero" && !ids.has(String(f.cheque_id)))
      .map((f) => ({ id: f.cheque_id, importe: f.importe, banco: f.banco, numero: f.numero, fecha_pago: f.fecha_pago }));
    return propios.length ? { ...datosBase, cheques: [...datosBase.cheques, ...propios] } : datosBase;
  }, [datosBase, corregir]);
  const { cajas, bancos } = useMemo(() => cuentasParaPagar(datos.tesoreria), [datos.tesoreria]);
  const clientes = datos.clientes || [];
  const [proveedor, setProveedor] = useState(corregir ? String(corregir.proveedor_id) : proveedorId ? String(proveedorId) : "");
  const [fecha, setFecha] = useState(corregir?.fecha || hoyAr());
  const [elegidas, setElegidas] = useState(() => new Set());
  const [formas, setFormas] = useState(() => (corregir?.formas || []).map(formaParaEditar));
  const [notas, setNotas] = useState(corregir?.notas || "");
  // 19/11 (198): la factura o el presupuesto que se paga, en PDF o foto
  const [adjuntos, setAdjuntos] = useState(() => (Array.isArray(corregir?.adjuntos) ? corregir.adjuntos : []));
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);

  const usados = new Set(formas.filter((f) => f.forma === "cheque_tercero").map((f) => String(f.cheque_id)));
  const importeDe = (f) => (f.forma === "cheque_tercero" ? Number(datos.cheques.find((c) => String(c.id) === String(f.cheque_id))?.importe) || 0 : numero(f.importe) || 0);
  const total = formas.reduce((s, f) => s + importeDe(f), 0);
  const aPagar = pendientes.filter((p) => elegidas.has(p.op.id)).reduce((s, p) => s + p.falta, 0);
  const diferencia = Math.round((total - aPagar) * 100) / 100;
  // P4 (20/12): ¿la orden paga más de lo que se le debe al proveedor? Solo en una orden nueva
  const conceptos = useMemo(() => conceptosParaDevengar(datos.tipos || [], datos.tesoreria || []), [datos.tipos, datos.tesoreria]);
  const [dev, setDev] = useState(() => ({ dev_tipo: conceptoPropuesto((datos.proveedores || []).find((p) => String(p.id) === String(proveedorId)), conceptosParaDevengar(datos.tipos || [], datos.tesoreria || [])) }));
  const renglonDev = { ...dev, proveedor, importe: total };
  const aviso = !corregir && conceptos.length ? sinDevengar([renglonDev], { proveedores: datos.proveedores }).at(0) : null;
  const cambiarDev = (_i, cambio) => setDev((x) => ({ ...x, ...cambio }));
  const elegirProveedor = (id) => {
    setProveedor(id);
    // Otro proveedor: se propone el concepto que ya usó y se olvida lo devengado del anterior
    setDev((x) => ({ destino: x.destino, dev_tipo: conceptoPropuesto((datos.proveedores || []).find((p) => String(p.id) === String(id)), conceptos) }));
  };

  const agregar = (forma) => setFormas((x) => [...x, {
    forma, ...FORMA_VACIA[forma],
    ...(forma === "efectivo" && cajas.length === 1 ? { cuenta: cajas[0].cuenta } : {}),
    ...(forma === "transferencia" && bancos.length === 1 ? { cuenta: bancos[0].cuenta } : {}),
    // Lo que falta para llegar a lo elegido
    ...(forma !== "cheque_tercero" && aPagar - total > 0 ? { importe: String(Math.round((aPagar - total) * 100) / 100).replace(".", ",") } : {}),
  }]);
  // 27/11: el día que el banco debita el e-cheq (feriados, no laborables y bancarios)
  const feriados = useMemo(() => new Set(datos.feriados || []), [datos.feriados]);
  const debitoDe = (fecha) => (fecha ? venceElPlazo(fecha, feriados) : "");
  const cambiar = (i, k) => (e) => setFormas((x) => x.map((f, j) => {
    if (j !== i) return f;
    const nuevo = { ...f, [k]: e.target.value };
    // Si el plazo fijo vencía el día del débito, se mueve con la fecha del cheque
    if (k === "fecha_pago" && f.forma === "echeq" && (!f.pf_vence || f.pf_vence === debitoDe(f.fecha_pago))) nuevo.pf_vence = debitoDe(e.target.value);
    return nuevo;
  }));
  // 🏦 Plazo fijo que calza el e-cheq: al tildarlo propone el importe y el día que se debita el cheque
  const tildarPlazo = (i) => (e) => setFormas((x) => x.map((f, j) => (j !== i ? f : {
    ...f, pf: e.target.checked,
    ...(e.target.checked && !f.pf_importe ? { pf_importe: f.importe } : {}),
    ...(e.target.checked && !f.pf_vence ? { pf_vence: debitoDe(f.fecha_pago) } : {}),
  })));
  // 22/12 (T3): la misma plata dos veces (transferencia y e-cheq del mismo importe)
  const repetidas = formasRepetidas(formas.map((f) => ({ ...f, importe: numero(f.importe) })));
  const [sonDos, setSonDos] = useState(false);
  const plazosNuevos = formas.filter((f) => f.forma === "echeq" && f.pf).reduce((s, f) => s + (numero(f.pf_importe) || 0), 0);
  const transferencias = formas.filter((f) => f.forma === "transferencia").reduce((s, f) => s + (numero(f.importe) || 0), 0);
  const quitar = (i) => setFormas((x) => x.filter((_, j) => j !== i));
  const tildarTercero = (i) => (e) => setFormas((x) => x.map((f, j) => (j !== i ? f : { ...f, ter: e.target.checked })));
  const proveedorNombre = datos.proveedores?.find((p) => String(p.id) === String(proveedor))?.nombre || "";
  const elegir = (id) => setElegidas((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function guardar(mandar) {
    setError(null);
    const faltan = aviso ? erroresDevengar([renglonDev], [aviso], { tipos: conceptos }).map((e) => e.replace(/^Pago 1: /, "")) : [];
    if (faltan.length) { setError(faltan.join(" · ")); return; }
    setGuardando(true);
    try {
      // P4: primero el gasto del mes contra la deuda; después la orden lo paga
      const destino = destinoDe(dev, aviso);
      if (aviso && destino !== DESTINO_ANTICIPO && !dev.devengado) {
        // 23/12: la factura ya está cargada pero un ajuste la dejó en 0 → se repone la deuda
        if (destino === DESTINO_YA_CARGADA) {
          try { await postPagos(pedidoReponer(renglonDev, aviso, { fecha })); } catch (e) { throw new Error(`No se pudo reponer la factura: ${e.message}`); }
        } else await devengarGasto(gastoParaDevengar(renglonDev, aviso, { fecha, tipos: conceptos, descripcion: "Devengado al armar la orden de pago (llega sin factura)" }));
        setDev((x) => ({ ...x, devengado: true }));
      }
      const d = await postPagos({
        ...(corregir ? { accion: "corregir", id: corregir.id } : { accion: "crear", mandar }),
        ...(repetidas.length && sonDos ? { confirmar_doble: true } : {}),
        orden: {
          proveedor_id: proveedor ? Number(proveedor) : null, fecha, notas: notaAnticipo({ ...dev, nota: notas }, aviso),
          // Al corregir, lo que pagaba sigue igual
          facturas: corregir ? corregir.facturas || [] : pendientes.filter((p) => elegidas.has(p.op.id)).map((p) => ({ op_id: p.op.id, fecha: p.op.fecha, detalle: [p.op.tipo, p.op.descripcion].filter(Boolean).join(" · "), importe: p.falta })),
          formas: formas.map(terceroParaMandar).map(({ pf, pf_importe: pfImporte, pf_vence: pfVence, ...f }) => ({
            ...f, importe: f.forma === "cheque_tercero" ? undefined : numero(f.importe),
            ...(f.forma === "echeq" && pf ? { plazo_fijo: { importe: numero(pfImporte), vencimiento: pfVence } } : {}),
          })),
          ...(adjuntos.length ? { adjuntos } : {}),
        },
      });
      if (d.aviso) toast.info(d.aviso);
      if (corregir) {
        toast.success(d.pagar_de_nuevo ? `Orden N° ${d.orden.numero} corregida. Estaba pagada: se deshizo el pago y ahora se vuelve a pagar con lo corregido.` : `Orden N° ${d.orden.numero} corregida.`);
        onGuardada(d.orden, d);
        return;
      }
      if (mandar && d.url) mandarWhatsapp(d.orden, d.url, datos);
      toast.success(mandar ? `Orden N° ${d.orden.numero} guardada y mandada al CFO. Ya la podés pagar.` : `Orden N° ${d.orden.numero} guardada. Ya la podés pagar.`);
      onGuardada(d.orden);
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }

  return (
    <Modal open onClose={onCerrar} title={corregir ? `✏ Corregir la orden N° ${corregir.numero}` : "Orden de pago"} maxWidth={640}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <div className="flex flex-wrap gap-2">
          <div className="flex-1 min-w-[200px]">
            {campo("Proveedor", (
              <ElegirProveedor aria-label="Proveedor" vacio="Elegí…" value={proveedor} disabled={!!proveedorId || (!!corregir && (corregir.facturas || []).length > 0)} proveedores={datos.proveedores} onChange={(e) => elegirProveedor(e.target.value)} />
            ))}
          </div>
          {campo("Fecha", <input type="date" className="g-input" aria-label="Fecha de la orden" value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} />)}
        </div>

        {corregir && (
          <p className="m-0 text-[12px] text-gypi-dim">
            {corregir.estado === "pagada" && !corregir.generado?.sin_registro
              ? "Ya está pagada: al guardar se deshace lo que generó el pago (movimientos, e-cheq y cheques entregados) y se vuelve a pagar con lo corregido, con la misma fecha."
              : "Se corrige esta misma orden (mismo número y link del CFO)."}
            {(corregir.facturas || []).length > 0 && ` Sigue pagando ${(corregir.facturas || []).length === 1 ? "la misma compra" : `las mismas ${(corregir.facturas || []).length} compras`}.`}
          </p>
        )}
        {!corregir && pendientes.length > 0 && (
          <fieldset className="border border-gypi-border rounded-lg p-2 m-0">
            <legend className="text-[13px] font-semibold px-1">Qué se paga</legend>
            <SeleccionarTodos etiqueta="lo que se paga" total={pendientes.length} elegidos={pendientes.filter((p) => elegidas.has(p.op.id)).length}
              onTodos={() => setElegidas(new Set(pendientes.map((p) => p.op.id)))} onNinguno={() => setElegidas(new Set())} />
            <ul className="list-none m-0 p-0 flex flex-col gap-1 max-h-[30vh] overflow-y-auto">
              {pendientes.map((p) => (
                <li key={p.op.id}>
                  <label className="flex items-baseline gap-2 text-[13px] min-h-[44px] cursor-pointer">
                    <input type="checkbox" checked={elegidas.has(p.op.id)} onChange={() => elegir(p.op.id)} aria-label={`Pagar ${p.op.tipo} del ${fechaCorta(p.op.fecha)}`} />
                    <span className="font-mono text-[12px] text-gypi-dim">{fechaCorta(p.op.fecha)}</span>
                    <span className="flex-1 min-w-0 truncate">{p.op.tipo}{p.op.descripcion ? ` · ${p.op.descripcion}` : ""}</span>
                    <span className="font-mono font-semibold">{plata(p.falta, "ARS")}</span>
                  </label>
                </li>
              ))}
            </ul>
            <p className="m-0 mt-1 text-[12px] text-gypi-dim">Elegido: <b className="text-gypi-text">{plata(aPagar, "ARS")}</b></p>
          </fieldset>
        )}

        <div className="flex flex-col gap-2">
          <div className="text-[13px] font-semibold">Con qué se paga</div>
          {formas.map((f, i) => (
            <div key={i} className="flex flex-wrap items-end gap-2 p-2 rounded-lg border border-gypi-border bg-gypi-surface">
              <span className="w-full text-[13px] font-semibold">{FORMAS_PAGO[f.forma]}</span>
              {(f.forma === "efectivo" || f.forma === "transferencia") && (
                <SelectBuscable className="g-input flex-1 min-w-[160px]" aria-label={f.forma === "efectivo" ? "Caja" : "Banco"} value={f.cuenta} onChange={cambiar(i, "cuenta")}>
                  <option value="">{f.forma === "efectivo" ? "Elegí la caja" : "Elegí el banco"}</option>
                  {(f.forma === "efectivo" ? cajas : bancos).map((t) => <option key={t.cuenta} value={t.cuenta}>{t.nombre}</option>)}
                </SelectBuscable>
              )}
              {f.forma === "echeq" && (
                <>
                  {campo("Vence el", <input type="date" className="g-input" aria-label="Fecha de pago del e-cheq" value={f.fecha_pago} onChange={cambiar(i, "fecha_pago")} />)}
                  {f.fecha_pago && <span className="text-[12px] text-gypi-dim self-center" data-testid="debito-echeq">Se debita el {fechaCorta(debitoDe(f.fecha_pago))}</span>}
                  {campo("N° (si ya lo tenés)", <input className="g-input w-[130px]" aria-label="Número del e-cheq" value={f.numero} maxLength={40} onChange={cambiar(i, "numero")} />)}
                </>
              )}
              {f.forma === "echeq" && (
                <div className="order-last w-full flex flex-col gap-2">
                  <label className="flex items-center gap-2 text-[13px] min-h-[44px] cursor-pointer">
                    <input type="checkbox" checked={!!f.pf} onChange={tildarPlazo(i)} aria-label="Agregar el plazo fijo que calza este e-cheq" />
                    🏦 Plazo fijo que lo calza (opcional)
                  </label>
                  {f.pf && (
                    <div className="flex flex-wrap items-end gap-2 pl-6">
                      {campo("Monto a depositar", <input className="g-input w-[150px] text-right font-mono" inputMode="decimal" aria-label="Monto del plazo fijo" placeholder="Importe" value={f.pf_importe} onChange={cambiar(i, "pf_importe")} />)}
                      {campo("Vence el", <input type="date" className="g-input" aria-label="Vencimiento del plazo fijo" value={f.pf_vence} max={debitoDe(f.fecha_pago) || undefined} onChange={cambiar(i, "pf_vence")} />)}
                      {diasPlazo(fecha, f.pf_vence) && <span className="text-[12px] text-gypi-dim self-center" data-testid="dias-plazo">{diasPlazo(fecha, f.pf_vence)} {diasPlazo(fecha, f.pf_vence) === 1 ? "día" : "días"} de plazo</span>}
                    </div>
                  )}
                </div>
              )}
              {f.forma === "cliente" && (
                <>
                  <SelectBuscable className="g-input flex-1 min-w-[200px]" aria-label="Cliente que paga" value={f.cliente_id} onChange={cambiar(i, "cliente_id")}>
                    <option value="">Elegí el cliente que paga</option>
                    {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.saldo != null ? ` · debe ${plata(c.saldo, "ARS")}` : ""}</option>)}
                  </SelectBuscable>
                  <AvisoCliente cliente={clientes.find((c) => String(c.id) === String(f.cliente_id))} importe={numero(f.importe) || 0} />
                </>
              )}
              {f.forma === "cheque_tercero" ? (
                <SelectBuscable className="g-input flex-1 min-w-[220px]" aria-label="Cheque de la cartera" value={f.cheque_id} onChange={cambiar(i, "cheque_id")}>
                  <option value="">Elegí un cheque en cartera</option>
                  {datos.cheques.filter((c) => !usados.has(String(c.id)) || String(c.id) === String(f.cheque_id)).map((c) => (
                    <option key={c.id} value={c.id}>{plata(c.importe, "ARS")} · {c.banco || "Cheque"}{c.numero ? ` N° ${c.numero}` : ""} · vence {fechaCorta(c.fecha_pago)}</option>
                  ))}
                </SelectBuscable>
              ) : (
                <input className="g-input w-[150px] text-right font-mono" inputMode="decimal" aria-label={`Importe en ${FORMAS_PAGO[f.forma]}`} placeholder="Importe" value={f.importe} onChange={cambiar(i, "importe")} />
              )}
              <button type="button" className="g-btn g-btn-secondary min-h-[44px]" aria-label="Quitar esta forma de pago" onClick={() => quitar(i)}>✕</button>
              {FORMAS_CON_TERCERO.includes(f.forma) && <CampoTercero forma={f} proveedorNombre={proveedorNombre} onTildar={tildarTercero(i)} onCambiar={(k) => cambiar(i, k)} />}
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="g-btn g-btn-secondary" disabled={!cajas.length} onClick={() => agregar("efectivo")}>+ Efectivo</button>
            <button type="button" className="g-btn g-btn-secondary" disabled={!bancos.length} onClick={() => agregar("transferencia")}>+ Transferencia</button>
            <button type="button" className="g-btn g-btn-secondary" onClick={() => agregar("echeq")}>+ E-cheq Credicoop</button>
            <button type="button" className="g-btn g-btn-secondary" disabled={!datos.cheques.length} onClick={() => agregar("cheque_tercero")}>+ Cheque de la cartera</button>
            <button type="button" className="g-btn g-btn-secondary" disabled={!clientes.length} title="Un cliente que nos debe le paga directo al proveedor" onClick={() => agregar("cliente")}>+ Lo paga un cliente</button>
          </div>
        </div>

        <p className="m-0 text-[16px]">Total de la orden: <b className="font-mono">{plata(total, "ARS")}</b></p>
        {plazosNuevos > 0 && <RescateFci compacto transferencia={transferencias} plazos={plazosNuevos} cantidadPlazos={formas.filter((f) => f.forma === "echeq" && f.pf).length} rescatar={Math.round((transferencias + plazosNuevos) * 100) / 100} />}
        {pendientes.length > 0 && elegidas.size > 0 && Math.abs(diferencia) >= 0.01 && (
          <p className="m-0 text-[13px] text-gypi-amber-ink">
            {diferencia > 0 ? `Pagás ${plata(diferencia, "ARS")} más que lo elegido: queda a cuenta.` : `Faltan ${plata(-diferencia, "ARS")} para cubrir lo elegido: queda un pago parcial.`}
          </p>
        )}
        {repetidas.length > 0 && (
          <div role="alert" className="p-3 rounded-lg border border-gypi-red/40 bg-gypi-red/10 text-[13px] flex flex-col gap-2">
            <p className="m-0 font-semibold text-gypi-red">⚠ La misma plata está dos veces: {textoFormasRepetidas(repetidas)}.</p>
            <p className="m-0">Si es un solo pago, sacá una de las dos formas. Si se guarda así, sale dos veces del banco.</p>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={sonDos} onChange={(e) => setSonDos(e.target.checked)} />
              Sí, son dos pagos distintos
            </label>
          </div>
        )}
        {aviso && !dev.devengado && (
          <AvisoSinDevengar i={0} r={renglonDev} aviso={aviso} nombre={proveedorNombre} conceptos={conceptos} centros={datos.centros || []} fecha={fecha} cambiar={cambiarDev} disabled={guardando} />
        )}
        {campo("Nota (opcional, la ve el CFO)", <textarea className="g-input w-full min-h-[60px]" aria-label="Nota" value={notas} maxLength={500} onChange={(e) => setNotas(e.target.value)} />)}
        <Comprobantes titulo="Facturas o presupuestos (opcional, los ve el CFO)" lista={adjuntos} onCambio={setAdjuntos} disabled={guardando} />
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>Cancelar</button>
          {corregir ? (
            <button type="button" className="g-btn g-btn-primary" disabled={guardando || !formas.length || (repetidas.length > 0 && !sonDos)} onClick={() => guardar(false)}>{guardando ? "Guardando…" : "Guardar corrección"}</button>
          ) : (
            <>
              <button type="button" className="g-btn g-btn-secondary" disabled={guardando || !formas.length || (repetidas.length > 0 && !sonDos)} onClick={() => guardar(false)}>Guardar</button>
              <button type="button" className="g-btn g-btn-primary" disabled={guardando || !formas.length || (repetidas.length > 0 && !sonDos)} onClick={() => guardar(true)}>
                {guardando ? "Guardando…" : "Guardar y mandar al CFO"}
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

/* ─── Detalle de una orden ───────────────────────────────────────────── */

function Detalle({ orden, datos, url, onCerrar, onCambio, corregirAlAbrir = false }) {
  const resumen = orden.resumen_id ? (datos.resumenes || []).find((r) => r.id === orden.resumen_id) : null;
  const toast = useToast();
  const [fecha, setFecha] = useState(hoyAr());
  const [haciendo, setHaciendo] = useState(null);
  const [confirmarAnular, setConfirmarAnular] = useState(false);
  const [error, setError] = useState(null);
  // 19/11: varios movimientos del banco pueden ser este pago → cuál es
  const [elegir, setElegir] = useState(null);
  const [unir, setUnir] = useState({});
  const est = ESTADOS_ORDEN[orden.estado] || { nombre: orden.estado, icono: "" };
  // P1 parte 2 (20/12): Administración contable arma y manda; pagar, anular y corregir, el Dueño
  const contable = useContable();
  const acciones = accionesOrden(orden.estado, orden).filter((a) => !contable || ACCIONES_CONTABLE.pagos.includes(a));
  const marcada = sinRegistrar(orden);
  // ✏ Corregir (06/12): si estaba pagada, al guardar se vuelve a pagar con la misma fecha
  const [corrigiendo, setCorrigiendo] = useState(corregirAlAbrir);
  async function corregida(_o, d) {
    setCorrigiendo(false);
    onCambio();
    if (d?.pagar_de_nuevo) {
      if (d.fecha_pago) setFecha(d.fecha_pago);
      await hacer("pagar", { fecha: d.fecha_pago });
    }
  }

  async function hacer(accion, extra = {}) {
    setError(null);
    setHaciendo(accion);
    try {
      const d = await postPagos({ accion, id: orden.id, ...extra });
      if (accion === "mandar" && d.url) mandarWhatsapp(d.orden, d.url, datos);
      const pago = d.unidas
        ? `Pago registrado. ${d.unidas === 1 ? "Se unió con el movimiento que ya estaba en el banco" : `Se unió con ${d.unidas} movimientos que ya estaban en el banco`}: no quedó repetido`
        : "Pago registrado: se generaron las operaciones y los cheques";
      toast.success({ mandar: "Abrimos WhatsApp con el link para el CFO", pagar: pago, marcar_pagada: "Orden marcada pagada. No se registró nada: el movimiento entra con el extracto o la caja", anular: "Orden anulada", comprobante: extra.url ? "Comprobante guardado" : "Comprobante quitado", adjuntos: "Adjuntos guardados" }[accion]);
      setElegir(null);
      onCambio();
    } catch (e) {
      if (accion === "pagar" && Array.isArray(e.datos?.elegir)) {
        setElegir(e.datos.elegir);
        setUnir(Object.fromEntries(e.datos.elegir.map((x) => [String(x.i), String(x.opciones[0]?.id ?? "nueva")])));
      } else {
        setError(e.message);
      }
    } finally {
      setHaciendo(null);
    }
  }

  function pdf() {
    setError(null);
    try { imprimirOrdenPago({ empresa: datos.empresa, orden }); } catch (e) { setError(e.message); }
  }

  return (
    <Modal open onClose={onCerrar} title={`Orden de pago N° ${orden.numero}`} maxWidth={600}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <div>
          <div className="text-[17px] font-bold">{orden.proveedor_nombre}</div>
          <div className="text-[13px] text-gypi-dim">{est.icono} {est.nombre} · {fechaCorta(orden.fecha)}{orden.cargada_por_nombre ? ` · ${orden.cargada_por_nombre}` : ""}</div>
        </div>
        {esperaAlDueno(orden) && (
          <p className="m-0 text-[13px] font-semibold text-gypi-amber-ink">
            {contable ? "⏳ La armaste vos: espera que el Dueño la apruebe y la pague." : `✅ La armó ${orden.cargada_por_nombre || "Administración"} (Administración contable): espera tu aprobación. Registrá el pago para aprobarla.`}
          </p>
        )}
        <p className="m-0 text-[22px] font-bold font-mono">{plata(orden.total, "ARS")}</p>
        <ul className="list-none m-0 p-0 flex flex-col gap-1" aria-label="Formas de pago">
          {(orden.formas || []).map((f, i) => (
            <li key={i} className="flex flex-col text-[13px]">
              <div className="flex items-baseline gap-2">
                <span className="flex-1 min-w-0">{textoForma(f)}</span>
                <span className="font-mono font-semibold">{plata(f.importe, "ARS")}</span>
              </div>
              {f.plazo_fijo && (
                <div className="flex items-baseline gap-2 pl-4 text-gypi-dim">
                  <span className="flex-1 min-w-0">{textoPlazo(f, orden.fecha)}</span>
                  <span className="font-mono">{plata(f.plazo_fijo.importe, "ARS")}</span>
                </div>
              )}
            </li>
          ))}
        </ul>
        {sumasPagos([orden]).plazos > 0 && <RescateFci compacto {...sumasPagos([orden])} />}
        {(orden.facturas || []).length > 0 && (
          <div className="text-[13px] text-gypi-dim">
            Paga: {(orden.facturas || []).map((f) => `${fechaCorta(f.fecha)} ${f.detalle} (${plata(f.importe, "ARS")})`).join(" · ")}
            {/* 22/11: el PDF o la foto de cada factura (los ve también el CFO) */}
            {(orden.facturas || []).flatMap(comprobantesFactura).map((a) => (
              <a key={a.url} href={a.url} target="_blank" rel="noopener noreferrer" className="ml-2 text-gypi-cyan underline">{a.tipo === "pdf" ? "📄" : "🖼"} {a.nombre}</a>
            ))}
          </div>
        )}
        {orden.notas && <p className="m-0 text-[13px]">📝 {orden.notas}</p>}
        {vistaPorCfo(orden) ? (
          <p className="m-0 text-[13px] text-gypi-green">
            👍 {orden.decidida_por_nombre || "El CFO"} la vio el {fechaCorta(String(orden.decidida_at).slice(0, 10))}
          </p>
        ) : mandadaAlCfo(orden) ? (
          <p className="m-0 text-[13px] text-gypi-dim">📲 Mandada al CFO{orden.enviada_at ? ` el ${fechaCorta(String(orden.enviada_at).slice(0, 10))}` : ""}. Todavía no apretó 👍 Visto.</p>
        ) : null}
        {marcada && (
          <p className="m-0 text-[13px] text-gypi-amber-ink">
            ✓ Marcada pagada el {fechaCorta(orden.pagada_fecha)}{orden.pagada_por_nombre ? ` por ${orden.pagada_por_nombre}` : ""}, sin registrar. El movimiento entra con el extracto del banco o la planilla de caja: al subir el extracto, Gypi te ofrece unirlo con esta orden. Si hace falta, registralo ahora con 💸 Registrar pago.
          </p>
        )}
        {orden.estado === "pagada" && !marcada && (
          <p className="m-0 text-[13px] text-gypi-dim">
            💸 Pagada el {fechaCorta(orden.pagada_fecha)}{orden.pagada_por_nombre ? ` por ${orden.pagada_por_nombre}` : ""}. Las operaciones están en Movimientos y los cheques en Cheques.
          </p>
        )}
        {orden.estado !== "anulada" && url && (
          <p className="m-0 text-[12px] text-gypi-dim break-all">Link para el CFO: {url}</p>
        )}
        {resumen && <p className="m-0 text-[13px] text-gypi-dim">📋 Está en el resumen N° {resumen.numero}</p>}
        {/* 19/11 (198): facturas o presupuestos; se pueden sumar o quitar mientras no esté anulada */}
        {(orden.estado !== "anulada" || adjuntosDe(orden).length > 0) && (
          <Comprobantes titulo="Facturas o presupuestos" lista={adjuntosDe(orden)} disabled={!!haciendo || orden.estado === "anulada"}
            onCambio={(lista) => hacer("adjuntos", { lista })} />
        )}
        {orden.estado !== "anulada" && !datos.falta_186 && (
          <div className="flex flex-wrap items-center gap-2">
            {orden.comprobante_url && <a className="text-[13px] font-semibold text-gypi-amber-ink" href={orden.comprobante_url} target="_blank" rel="noopener noreferrer">📎 Ver comprobante</a>}
            <BotonComprobante url={orden.comprobante_url} etiqueta="📎 Cargar comprobante (opcional)" disabled={!!haciendo} onSubido={(u) => hacer("comprobante", { url: u })} />
            {orden.comprobante_url && <button type="button" className="g-btn g-btn-secondary text-[13px]" disabled={!!haciendo} onClick={() => hacer("comprobante", { url: null })}>Quitar</button>}
          </div>
        )}

        {acciones.includes("pagar") && (
          <div className="flex flex-wrap items-end gap-2 p-2 rounded-lg border border-gypi-border">
            {campo("Fecha del pago", <input type="date" className="g-input" aria-label="Fecha del pago" value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} />)}
            <button type="button" className="g-btn g-btn-primary flex-1" disabled={!!haciendo} onClick={() => hacer("pagar", { fecha, ...(elegir ? { unir } : {}) })}>
              {haciendo === "pagar" ? "Registrando…" : "💸 Registrar pago"}
            </button>
            {/* 23/11: pagada sin registrar; el movimiento llega con el extracto o la caja */}
            {acciones.includes("marcar_pagada") && (
              <button type="button" className="g-btn g-btn-secondary flex-1" disabled={!!haciendo} onClick={() => hacer("marcar_pagada", { fecha })}>
                {haciendo === "marcar_pagada" ? "Marcando…" : "✓ Marcar pagada (sin registrar)"}
              </button>
            )}
            {acciones.includes("marcar_pagada") && (
              <p className="basis-full m-0 text-[12px] text-gypi-dim">&quot;Marcar pagada&quot; no crea movimientos, ni e-cheq, ni entrega cheques de terceros: el pago se registra cuando subís el extracto del banco o la planilla de caja.</p>
            )}
            {elegir && (
              <div role="group" aria-label="Qué movimiento del banco es este pago" className="basis-full flex flex-col gap-2 p-2 rounded-lg bg-gypi-amber/10 border border-gypi-amber/40 text-[13px]">
                <p className="m-0">Este pago ya puede estar en el banco (por ejemplo, del extracto). Elegí cuál es, así no queda repetido, y apretá de nuevo 💸 Registrar pago.</p>
                {elegir.map((x) => (
                  <fieldset key={x.i} className="m-0 p-0 border-0 flex flex-col gap-1">
                    <legend className="font-semibold">{textoForma(orden.formas?.[x.i] || {})} · {plata(x.importe, "ARS")}</legend>
                    {x.opciones.map((o) => (
                      <label key={o.id} className="flex items-start gap-2">
                        <input type="radio" name={`unir-${x.i}`} checked={unir[String(x.i)] === String(o.id)} onChange={() => setUnir((u) => ({ ...u, [String(x.i)]: String(o.id) }))} />
                        <span>{fechaCorta(o.fecha)} · {[o.tipo, o.entidad || o.descripcion].filter(Boolean).join(" · ")}</span>
                      </label>
                    ))}
                    <label className="flex items-start gap-2">
                      <input type="radio" name={`unir-${x.i}`} checked={unir[String(x.i)] === "nueva"} onChange={() => setUnir((u) => ({ ...u, [String(x.i)]: "nueva" }))} />
                      <span>Ninguno: es otro pago, cargarlo nuevo</span>
                    </label>
                  </fieldset>
                ))}
              </div>
            )}
          </div>
        )}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        {confirmarAnular ? (
          <div className="flex flex-col gap-2 p-2 rounded-lg border border-gypi-red">
            <p className="m-0 text-[13px]">
              {orden.estado === "pagada" && marcada
                ? "¿Anular la orden? Estaba marcada pagada sin registrar, así que no hay movimientos para deshacer."
                : orden.estado === "pagada"
                ? "¿Anular la orden pagada? Se anulan sus operaciones, los e-cheq que emitió y los cheques de terceros vuelven a la cartera. Lo que se unió con el extracto del banco queda como estaba antes."
                : "¿Anular la orden? El link del CFO deja de servir."}
            </p>
            <div className="flex gap-2">
              <button type="button" className="g-btn g-btn-secondary flex-1" onClick={() => setConfirmarAnular(false)}>No</button>
              <button type="button" className="g-btn g-btn-danger flex-1" disabled={!!haciendo} onClick={() => hacer("anular")}>{haciendo === "anular" ? "Anulando…" : "Sí, anular"}</button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="g-btn g-btn-secondary flex-1" onClick={pdf}>📄 PDF</button>
            {acciones.includes("mandar") && (
              <button type="button" className="g-btn g-btn-secondary flex-1" disabled={!!haciendo} onClick={() => hacer("mandar")}>
                {url ? "📲 Mandar el link de nuevo" : "📲 Mandar al CFO"}
              </button>
            )}
            {acciones.includes("anular") && <button type="button" className="g-btn g-btn-secondary flex-1" disabled={!!haciendo} onClick={() => setCorrigiendo(true)}>✏ Corregir</button>}
            {acciones.includes("anular") && <button type="button" className="g-btn g-btn-secondary flex-1" onClick={() => setConfirmarAnular(true)}>🚫 Anular</button>}
          </div>
        )}
      </div>
      {corrigiendo && <NuevaOrden datos={datos} corregir={orden} onCerrar={() => setCorrigiendo(false)} onGuardada={corregida} />}
    </Modal>
  );
}

/* ─── Resumen de órdenes de pago (186) ───────────────────────────────── */

function Totales({ ordenes }) {
  const t = totalesResumen(ordenes);
  return (
    <div className="flex flex-col gap-1 p-3 rounded-lg border border-gypi-border bg-gypi-surface text-[14px]" aria-label="Totales del resumen">
      <div className="flex items-baseline gap-2"><span className="flex-1">⚡ Transferencia, efectivo o inmediato</span><b className="font-mono">{plata(t.inmediato, "ARS")}</b></div>
      <div className="flex items-baseline gap-2"><span className="flex-1">🧾 Cheques (e-cheq y de terceros)</span><b className="font-mono">{plata(t.cheques, "ARS")}</b></div>
      {t.cliente > 0 && <div className="flex items-baseline gap-2"><span className="flex-1">🤝 Lo pagan clientes directo al proveedor</span><b className="font-mono">{plata(t.cliente, "ARS")}</b></div>}
      <div className="flex items-baseline gap-2 border-t border-gypi-border pt-1 text-[16px]"><span className="flex-1 font-bold">Total · {t.ordenes} {t.ordenes === 1 ? "orden" : "órdenes"}</span><b className="font-mono">{plata(t.total, "ARS")}</b></div>
      <RescateFci compacto transferencia={t.porForma.transferencia} plazos={t.plazos} cantidadPlazos={t.cantidadPlazos} rescatar={t.rescatar} />
    </div>
  );
}

/** Tabla del resumen: fecha, proveedor, medio de pago, importe y comprobante. */
function TablaResumen({ ordenes }) {
  const filas = renglonesResumen(ordenes);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px] border-collapse" aria-label="Pagos del resumen">
        <thead>
          <tr className="text-gypi-dim text-left">
            <th className="font-semibold py-1 px-1.5">Fecha</th>
            <th className="font-semibold py-1 px-1.5">Proveedor</th>
            <th className="font-semibold py-1 px-1.5">Medio de pago</th>
            <th className="font-semibold py-1 px-1.5 text-right">Importe</th>
            <th className="font-semibold py-1 px-1.5">Comprobante</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((r, i) => (
            <tr key={`${r.orden_id}-${i}`} className="border-t border-gypi-border align-top">
              <td className="py-1 px-1.5 font-mono whitespace-nowrap">{fechaCorta(r.fecha)}</td>
              <td className="py-1 px-1.5">{r.proveedor} <span className="block text-[12px] text-gypi-dim">OP N° {r.numero}</span></td>
              <td className="py-1 px-1.5">{iconoClase(r.clase)} {r.medio}{r.plazo && <span className="block text-[12px] text-gypi-dim">{r.plazo.texto} · {plata(r.plazo.importe, "ARS")}</span>}</td>
              <td className="py-1 px-1.5 text-right font-mono whitespace-nowrap">{plata(r.importe, "ARS")}</td>
              <td className="py-1 px-1.5">{r.comprobante ? <a className="font-semibold text-gypi-amber-ink" href={r.comprobante} target="_blank" rel="noopener noreferrer">📎 Ver</a> : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NuevoResumen({ datos, onCerrar, onGuardado }) {
  const toast = useToast();
  const libres = useMemo(() => (datos.ordenes || []).filter(puedeEntrar), [datos.ordenes]);
  const [elegidas, setElegidas] = useState(() => new Set());
  const [comprobantes, setComprobantes] = useState({});
  const [fecha, setFecha] = useState(hoyAr());
  const [notas, setNotas] = useState("");
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);

  const elegir = (id) => setElegidas((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const seleccion = libres.filter((o) => elegidas.has(o.id)).map((o) => ({ ...o, comprobante_url: comprobantes[o.id] || o.comprobante_url || null }));

  async function guardar(mandar) {
    setError(null);
    setGuardando(true);
    try {
      const d = await postPagos({
        accion: "resumen_crear", mandar,
        resumen: { ordenes: [...elegidas], fecha, notas },
        comprobantes: Object.fromEntries(Object.entries(comprobantes).filter(([id]) => elegidas.has(Number(id)))),
      });
      if (mandar && d.url) mandarWhatsappResumen(d.resumen, seleccion, d.url, datos);
      toast.success(mandar ? `Resumen N° ${d.resumen.numero} listo: mandáselo al CFO por WhatsApp` : `Resumen N° ${d.resumen.numero} guardado`);
      if (d.afuera) toast.error(`${d.afuera} ${d.afuera === 1 ? "orden quedó" : "órdenes quedaron"} afuera: ya estaban en otro resumen`);
      onGuardado(d.resumen);
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }

  return (
    <Modal open onClose={onCerrar} title="Resumen de órdenes de pago" maxWidth={720}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0 text-[13px] text-gypi-dim">Elegí las órdenes sin pagar que van juntas. A cada una le podés cargar la foto del comprobante (no es obligatorio).</p>
        {libres.length ? (
          <fieldset className="border border-gypi-border rounded-lg p-2 m-0">
            <legend className="text-[13px] font-semibold px-1">Órdenes de pago</legend>
            <SeleccionarTodos etiqueta="las órdenes de pago" total={libres.length} elegidos={libres.filter((o) => elegidas.has(o.id)).length}
              onTodos={() => setElegidas(new Set(libres.map((o) => o.id)))} onNinguno={() => setElegidas(new Set())} />
            <ul className="list-none m-0 p-0 flex flex-col gap-1 max-h-[38vh] overflow-y-auto">
              {libres.map((o) => {
                const est = ESTADOS_ORDEN[o.estado] || { nombre: o.estado, icono: "" };
                const comp = comprobantes[o.id] || o.comprobante_url;
                return (
                  <li key={o.id} className="flex flex-wrap items-center gap-2 border-t border-gypi-border pt-1">
                    <label className="flex items-baseline gap-2 text-[13px] min-h-[44px] cursor-pointer flex-1 min-w-[220px]">
                      <input type="checkbox" checked={elegidas.has(o.id)} onChange={() => elegir(o.id)} aria-label={`Sumar la orden N° ${o.numero}`} />
                      <span className="font-mono text-[12px] text-gypi-dim">N° {o.numero} · {fechaCorta(o.fecha)}</span>
                      <span className="flex-1 min-w-0 truncate font-semibold">{o.proveedor_nombre}</span>
                      <span className="font-mono font-semibold">{plata(o.total, "ARS")}</span>
                      <span className="text-[12px] text-gypi-dim">{est.icono}</span>
                    </label>
                    {elegidas.has(o.id) && (
                      <span className="flex items-center gap-2">
                        {comp && <a className="text-[13px] font-semibold text-gypi-green" href={comp} target="_blank" rel="noopener noreferrer">✓ Comprobante</a>}
                        <BotonComprobante url={comp} onSubido={(u) => setComprobantes((c) => ({ ...c, [o.id]: u }))} />
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </fieldset>
        ) : (
          <p className="m-0 text-[13px] text-gypi-dim">No hay órdenes para juntar: solo entran las que todavía no están pagadas, y las que hay ya están en otro resumen. Armá órdenes con &quot;+ Orden de pago&quot;.</p>
        )}
        {seleccion.length > 0 && <Totales ordenes={seleccion} />}
        <div className="flex flex-wrap gap-2">
          {campo("Fecha del resumen", <input type="date" className="g-input" aria-label="Fecha del resumen" value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} />)}
          <div className="flex-1 min-w-[220px]">{campo("Nota para el CFO (opcional)", <input className="g-input w-full" aria-label="Nota del resumen" value={notas} maxLength={500} onChange={(e) => setNotas(e.target.value)} />)}</div>
        </div>
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="g-btn g-btn-secondary" disabled={guardando || !elegidas.size} onClick={() => guardar(false)}>Guardar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={guardando || !elegidas.size} onClick={() => guardar(true)}>
            {guardando ? "Guardando…" : "Guardar e invitar al CFO"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function DetalleResumen({ resumen, datos, url, onCerrar, onCambio, onAbrirOrden }) {
  const toast = useToast();
  const [haciendo, setHaciendo] = useState(null);
  const [confirmarAnular, setConfirmarAnular] = useState(false);
  const [error, setError] = useState(null);
  const ordenes = (datos.ordenes || []).filter((o) => o.resumen_id === resumen.id);
  const est = ESTADOS_RESUMEN[resumen.estado] || { nombre: resumen.estado, icono: "" };
  const t = totalesResumen(ordenes);

  async function hacer(accion) {
    setError(null);
    setHaciendo(accion);
    try {
      const d = await postPagos({ accion, id: resumen.id });
      if (accion === "resumen_mandar" && d.url) mandarWhatsappResumen(d.resumen, ordenes, d.url, datos);
      toast.success(accion === "resumen_mandar" ? "Abrimos WhatsApp con el link para el CFO" : "Resumen anulado: las órdenes siguen como estaban");
      onCambio();
      if (accion === "resumen_anular") onCerrar();
    } catch (e) {
      setError(e.message);
    } finally {
      setHaciendo(null);
    }
  }

  function pdf() {
    setError(null);
    try { imprimirResumenPago({ empresa: datos.empresa, resumen, ordenes }); } catch (e) { setError(e.message); }
  }

  return (
    <Modal open onClose={onCerrar} title={`Resumen de órdenes de pago N° ${resumen.numero}`} maxWidth={760}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <div className="text-[13px] text-gypi-dim">
          {est.icono} {est.nombre} · {fechaCorta(resumen.fecha)}{resumen.cargado_por_nombre ? ` · ${resumen.cargado_por_nombre}` : ""} · {t.pagadas} de {t.ordenes} pagadas · 👍 {t.vistas} vistas
        </div>
        <TablaResumen ordenes={ordenes} />
        <Totales ordenes={ordenes} />
        {resumen.notas && <p className="m-0 text-[13px]">📝 {resumen.notas}</p>}
        {url && <p className="m-0 text-[12px] text-gypi-dim break-all">Link para el CFO: {url}</p>}
        <div className="flex flex-wrap gap-1">
          {ordenes.filter((o) => o.estado !== "anulada").map((o) => (
            <button key={o.id} type="button" className="g-btn g-btn-secondary text-[12px]" onClick={() => onAbrirOrden(o.id)}>OP N° {o.numero} {o.comprobante_url ? "📎" : ""}</button>
          ))}
        </div>
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        {confirmarAnular ? (
          <div className="flex flex-col gap-2 p-2 rounded-lg border border-gypi-red">
            <p className="m-0 text-[13px]">¿Anular el resumen? Las órdenes no cambian y quedan libres para otro resumen. El link del resumen deja de servir.</p>
            <div className="flex gap-2">
              <button type="button" className="g-btn g-btn-secondary flex-1" onClick={() => setConfirmarAnular(false)}>No</button>
              <button type="button" className="g-btn g-btn-danger flex-1" disabled={!!haciendo} onClick={() => hacer("resumen_anular")}>{haciendo === "resumen_anular" ? "Anulando…" : "Sí, anular"}</button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="g-btn g-btn-secondary flex-1" onClick={pdf}>📄 PDF</button>
            <button type="button" className="g-btn g-btn-primary flex-1" disabled={!!haciendo || !t.ordenes} onClick={() => hacer("resumen_mandar")}>
              {haciendo === "resumen_mandar" ? "Abriendo…" : resumen.estado === "enviado" ? "📲 Mandar el link de nuevo" : "📲 Invitar al CFO"}
            </button>
            <button type="button" className="g-btn g-btn-secondary flex-1" onClick={() => setConfirmarAnular(true)}>🚫 Anular</button>
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ─── A quién se le manda ────────────────────────────────────────────── */

function DatosCfo({ cfo, onCerrar, onGuardado }) {
  const [nombre, setNombre] = useState(cfo?.nombre || "");
  const [telefono, setTelefono] = useState(cfo?.telefono || "");
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  async function guardar() {
    setGuardando(true);
    try {
      await postPagos({ accion: "cfo", nombre, telefono });
      onGuardado();
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }
  return (
    <Modal open onClose={onCerrar} title="¿Quién aprueba los pagos?" maxWidth={440}>
      <div className="flex flex-col gap-3">
        <p className="m-0 text-[13px] text-gypi-dim">El link de cada orden se le manda por WhatsApp a esta persona. No necesita usuario en Gypi.</p>
        {campo("Nombre", <input className="g-input w-full" aria-label="Nombre del CFO" value={nombre} maxLength={80} onChange={(e) => setNombre(e.target.value)} />)}
        {campo("WhatsApp", <input className="g-input w-full" aria-label="WhatsApp del CFO" inputMode="tel" placeholder="351 555 1234" value={telefono} maxLength={30} onChange={(e) => setTelefono(e.target.value)} />)}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={guardando} onClick={guardar}>{guardando ? "Guardando…" : "Guardar"}</button>
        </div>
      </div>
    </Modal>
  );
}

/* ─── Pantalla ───────────────────────────────────────────────────────── */

/** Lee lo que necesita la orden de pago (también lo usa la ficha del proveedor). */
export async function leerDatosPagos(anuladas = false) {
  const res = await apiFetch(`/api/finanzas/pagos${anuladas ? "?anuladas=1" : ""}`);
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || "No se pudieron cargar las órdenes de pago");
  return d;
}

/**
 * Cuánto se pagó de cada orden de compra (11/11, conexión del plan Finanzas
 * e Inventario): lo facturado de la OC, lo pagado y lo que falta.
 */
export function SaldoPorOc({ buscar = "" }) {
  const [filas, setFilas] = useState(null);
  const [error, setError] = useState(null);
  const [todas, setTodas] = useState(false);
  useEffect(() => {
    let vivo = true;
    apiFetch("/api/finanzas/proveedores")
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || "No se pudieron leer las compras");
        if (vivo) setFilas(saldosPorOc(d.operaciones || [], new Set(d.cuentas_proveedores || []), d.proveedores || []));
      })
      .catch((e) => { if (vivo) setError(e.message); });
    return () => { vivo = false; };
  }, []);
  if (error) return <p role="alert" className="m-0 text-[14px] text-gypi-red">⚠ {error}</p>;
  if (!filas) return <div className="py-6 flex justify-center"><Spinner /></div>;
  const b = normal(buscar);
  const visibles = filas.filter((x) => (todas || x.falta > 0.009) && (!b || normal(`${x.numero} ${x.proveedor}`).includes(b)));
  const falta = visibles.reduce((s, x) => s + x.falta, 0);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-2 text-[13px] text-gypi-dim">
        <span className="flex-1 min-w-[200px]">Lo facturado de cada orden de compra, lo pagado y lo que falta. Los pagos al proveedor se aplican a sus compras más viejas primero.</span>
        <label className="flex items-center gap-1"><input type="checkbox" checked={todas} onChange={(e) => setTodas(e.target.checked)} /> Ver también las pagadas</label>
      </div>
      {visibles.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] border-collapse" aria-label="Saldo por orden de compra">
            <thead>
              <tr className="text-gypi-dim text-left">
                <th className="font-semibold py-1">Orden de compra</th>
                <th className="font-semibold py-1 text-right">Facturado</th>
                <th className="font-semibold py-1 text-right">Pagado</th>
                <th className="font-semibold py-1 text-right">Falta</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((x) => (
                <tr key={`${x.clave}|${x.numero}`} className="border-t border-gypi-border">
                  <td className="py-1"><b>OC N° {x.numero}</b> · {x.proveedor} <span className="block text-[12px] text-gypi-dim">Factura del {fechaCorta(x.desde)}</span></td>
                  <td className="py-1 text-right font-mono">{plata(x.facturado, "ARS")}</td>
                  <td className="py-1 text-right font-mono">{plata(x.pagado, "ARS")}</td>
                  <td className={`py-1 text-right font-mono font-semibold ${x.falta > 0.009 ? "" : "text-gypi-green"}`}>{x.falta > 0.009 ? plata(x.falta, "ARS") : "✅ Pagada"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="m-0 mt-2 text-[13px]">Falta pagar: <b>{plata(falta, "ARS")}</b></p>
        </div>
      ) : (
        <p className="m-0 text-[13px] text-gypi-dim">{filas.length ? "Todas las órdenes de compra facturadas están pagadas." : "Todavía no hay facturas de órdenes de compra en Finanzas."}</p>
      )}
    </div>
  );
}

/**
 * ✏ Corregir un pago desde cualquier movimiento (06/12, pedido de Tadeo: que
 * no haga falta ir hasta Órdenes de pago). Abre la orden con el formulario de
 * corrección ya abierto; al cerrar queda la orden, con sus demás botones.
 */
export function CorregirOrdenPago({ ordenId, onCerrar, onCambio }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const cargar = useCallback(async () => {
    try {
      setDatos(await leerDatosPagos(false));
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  const orden = datos ? (datos.ordenes || []).find((o) => Number(o.id) === Number(ordenId)) : null;
  if (error || (datos && !orden)) {
    return (
      <Modal open onClose={onCerrar} title="Orden de pago" maxWidth={480}>
        <p role="alert" className="m-0 text-[14px] text-gypi-red">⚠ {error || "No encontré la orden de pago de este movimiento (¿está anulada?)."}</p>
      </Modal>
    );
  }
  if (!datos) return <Modal open onClose={onCerrar} title="Orden de pago" maxWidth={480}><div className="flex justify-center py-6"><Spinner /></div></Modal>;
  return <Detalle orden={orden} datos={datos} url={datos.links?.[orden.id]} corregirAlAbrir onCerrar={onCerrar} onCambio={() => { cargar(); onCambio?.(); }} />;
}

const FILTROS = {
  pendientes: { nombre: "Sin pagar", estados: SIN_PAGAR },
  pagada: { nombre: "Pagadas", estados: ["pagada"] },
  todas: { nombre: "Todas", estados: null },
};

/**
 * P1 parte 3 (20/12): las órdenes que armó Administración contable, arriba de
 * todo para el Dueño. ✅ Aprobar y pagar registra el pago con la fecha de hoy
 * (un toque). Si el pago se puede unir con algo que ya está en el banco, se
 * abre la orden para elegir.
 */
export function ParaAprobar({ ordenes, onAbrir, onCambio }) {
  const toast = useToast();
  const [haciendo, setHaciendo] = useState(null);
  const lista = ordenesParaAprobar(ordenes);
  if (!lista.length) return null;
  async function aprobar(o) {
    setHaciendo(o.id);
    try {
      await postPagos({ accion: "pagar", id: o.id, fecha: hoyAr() });
      toast.success(`OP N° ${o.numero} aprobada y pagada`);
      onCambio();
    } catch (e) {
      if (Array.isArray(e.datos?.elegir)) onAbrir(o.id);
      else toast.error(e.message);
    } finally {
      setHaciendo(null);
    }
  }
  return (
    <section aria-label="Para aprobar" className="mb-3 p-3 rounded-lg border border-gypi-amber/40 bg-gypi-amber/10">
      <div className="text-[14px] font-bold text-gypi-amber-ink mb-1.5">✅ {lista.length === 1 ? "1 orden armada por Administración" : `${lista.length} órdenes armadas por Administración`} para aprobar</div>
      <ul className="list-none m-0 p-0 flex flex-col gap-1.5">
        {lista.map((o) => (
          <li key={o.id} className="flex flex-wrap items-center gap-2 text-[13px]">
            <button type="button" className="flex-1 min-w-[180px] min-h-[44px] text-left bg-transparent border-none p-0 cursor-pointer text-gypi-text" onClick={() => onAbrir(o.id)}>
              <b>OP N° {o.numero}</b> · {o.proveedor_nombre || "Proveedor"} · <span className="font-mono">{plata(o.total, "ARS")}</span>
              {o.cargada_por_nombre && <span className="text-gypi-dim"> · armó {o.cargada_por_nombre}</span>}
            </button>
            <button type="button" className="g-btn g-btn-primary" disabled={haciendo !== null} onClick={() => aprobar(o)}>
              {haciendo === o.id ? "Pagando…" : "✅ Aprobar y pagar"}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function FinanzasPagos() {
  const contable = useContable();
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [filtro, setFiltro] = useState("pendientes");
  const [buscar, setBuscar] = useState("");
  const [anuladas, setAnuladas] = useState(false);
  const [nueva, setNueva] = useState(false);
  const [abierta, setAbierta] = useState(null);
  const [cfo, setCfo] = useState(false);
  const [porOc, setPorOc] = useState(false);
  const [verResumenes, setVerResumenes] = useState(false);
  const [nuevoResumen, setNuevoResumen] = useState(false);
  const [resumenAbierto, setResumenAbierto] = useState(null);

  const cargar = useCallback(async () => {
    try {
      setDatos(await leerDatosPagos(anuladas));
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, [anuladas]);
  useEffect(() => { cargar(); }, [cargar]);

  const lista = useMemo(() => {
    const b = normal(buscar);
    const est = FILTROS[filtro].estados;
    return (datos?.ordenes || []).filter((o) => (!est || est.includes(o.estado)) && (!b || normal(`${o.numero} ${o.proveedor_nombre}`).includes(b)));
  }, [datos, filtro, buscar]);

  if (error) return <p role="alert" className="m-[18px] text-[14px] text-gypi-red">⚠ {error}</p>;
  if (!datos) return <div className="flex-1 flex items-center justify-center py-10"><Spinner /></div>;
  const cuantas = (f) => (datos.ordenes || []).filter((o) => !FILTROS[f].estados || FILTROS[f].estados.includes(o.estado)).length;
  const orden = abierta ? datos.ordenes.find((o) => o.id === abierta) : null;
  const resumenes = datos.resumenes || [];
  const resumen = resumenAbierto ? resumenes.find((r) => r.id === resumenAbierto) : null;
  const otraVista = porOc || verResumenes;

  return (
    <div className="flex-1 overflow-y-auto px-[18px] pb-6">
      <AvisoContable />
      {!contable && <ParaAprobar ordenes={datos.ordenes || []} onAbrir={setAbierta} onCambio={cargar} />}
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <p className="m-0 text-[13px] text-gypi-dim flex-1 min-w-[200px]">
          CFO (solo le avisamos): <b className="text-gypi-text">{datos.cfo?.nombre || "sin cargar"}</b>{datos.cfo?.telefono ? ` · ${datos.cfo.telefono}` : ""}{" "}
          {!contable && <button type="button" className="bg-transparent border-none p-0 text-gypi-amber-ink font-semibold cursor-pointer" onClick={() => setCfo(true)}>Cambiar</button>}
        </p>
        {!datos.falta_186 && <button type="button" className="g-btn g-btn-secondary" onClick={() => setNuevoResumen(true)}>📋 Resumen para el CFO</button>}
        <button type="button" className="g-btn g-btn-primary" onClick={() => setNueva(true)}>+ Orden de pago</button>
      </div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        {Object.entries(FILTROS).map(([k, f]) => <Chip key={k} active={!otraVista && filtro === k} onClick={() => { setPorOc(false); setVerResumenes(false); setFiltro(k); }}>{f.nombre} ({cuantas(k)})</Chip>)}
        {!datos.falta_186 && <Chip active={verResumenes} onClick={() => { setPorOc(false); setVerResumenes(true); }}>📋 Resúmenes ({resumenes.length})</Chip>}
        <Chip active={porOc} onClick={() => { setVerResumenes(false); setPorOc(true); }}>📄 Saldo por orden de compra</Chip>
        <input className="g-input flex-1 min-w-[160px]" aria-label="Buscar orden" placeholder="Buscar proveedor o N°" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        {!otraVista && (
          <label className="flex items-center gap-1 text-[13px] text-gypi-dim">
            <input type="checkbox" checked={anuladas} onChange={(e) => setAnuladas(e.target.checked)} /> Ver anuladas
          </label>
        )}
      </div>
      {porOc ? <SaldoPorOc buscar={buscar} /> : verResumenes ? (
        <ul className="list-none m-0 p-0 flex flex-col gap-1.5" aria-label="Resúmenes de órdenes de pago">
          {resumenes.map((r) => {
            const de = (datos.ordenes || []).filter((o) => o.resumen_id === r.id);
            const t = totalesResumen(de);
            const est = ESTADOS_RESUMEN[r.estado] || { nombre: r.estado, icono: "" };
            return (
              <li key={r.id}>
                <button type="button" onClick={() => setResumenAbierto(r.id)}
                  className="w-full text-left min-h-[48px] px-3 py-2 rounded-lg border border-gypi-border bg-gypi-surface cursor-pointer">
                  <span className="flex items-baseline gap-2 text-[14px] text-gypi-text">
                    <span className="font-mono text-[12px] text-gypi-dim">N° {r.numero}</span>
                    <span className="font-semibold flex-1 min-w-0 truncate">Resumen · {t.ordenes} {t.ordenes === 1 ? "orden" : "órdenes"}</span>
                    <span className="font-mono font-semibold">{plata(t.total, "ARS")}</span>
                  </span>
                  <span className="block text-[12px] text-gypi-dim">
                    {est.icono} {est.nombre} · {fechaCorta(r.fecha)} · ⚡ {plata(t.inmediato, "ARS")} · 🧾 {plata(t.cheques, "ARS")}{t.rescatar > 0 ? ` · 💰 FCI ${plata(t.rescatar, "ARS")}` : ""} · {t.pagadas} de {t.ordenes} pagadas · 👍 {t.vistas} vistas
                  </span>
                </button>
              </li>
            );
          })}
          {!resumenes.length && <li className="text-[13px] text-gypi-dim">Todavía no hay resúmenes. Armá uno con &quot;📋 Resumen para el CFO&quot;.</li>}
        </ul>
      ) : (<>
      <ul className="list-none m-0 p-0 flex flex-col gap-1.5" aria-label="Órdenes de pago">
        {lista.map((o) => {
          const est = ESTADOS_ORDEN[o.estado] || { nombre: o.estado, icono: "" };
          return (
            <li key={o.id}>
              <button type="button" onClick={() => setAbierta(o.id)}
                className="w-full text-left min-h-[48px] px-3 py-2 rounded-lg border border-gypi-border bg-gypi-surface cursor-pointer">
                <span className="flex items-baseline gap-2 text-[14px] text-gypi-text">
                  <span className="font-mono text-[12px] text-gypi-dim">N° {o.numero}</span>
                  <span className="font-semibold flex-1 min-w-0 truncate">{o.proveedor_nombre}</span>
                  <span className="font-mono font-semibold">{plata(o.total, "ARS")}</span>
                </span>
                <span className={`block text-[12px] ${o.estado === "pagada" ? "text-gypi-green font-semibold" : "text-gypi-dim"}`}>
                  {est.icono} {est.nombre}{sinRegistrar(o) ? " · sin registrar" : ""}{o.estado === "pagada" && vistaPorCfo(o) ? " · 👍 vista por el CFO" : ""} · {fechaCorta(o.fecha)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {!lista.length && (
        <p className="mt-2 text-[13px] text-gypi-dim">
          {(datos.ordenes || []).length ? "Ninguna orden con ese filtro." : "Todavía no hay órdenes de pago. Armá la primera con \"+ Orden de pago\" o desde la ficha del proveedor (💸 Pagar)."}
        </p>
      )}
      </>)}

      {nueva && <NuevaOrden datos={datos} onCerrar={() => setNueva(false)} onGuardada={(o) => { setNueva(false); setAbierta(o.id); cargar(); }} />}
      {orden && <Detalle orden={orden} datos={datos} url={datos.links?.[orden.id]} onCerrar={() => setAbierta(null)} onCambio={cargar} />}
      {nuevoResumen && <NuevoResumen datos={datos} onCerrar={() => setNuevoResumen(false)} onGuardado={(r) => { setNuevoResumen(false); setVerResumenes(true); setPorOc(false); setResumenAbierto(r.id); cargar(); }} />}
      {resumen && !orden && <DetalleResumen resumen={resumen} datos={datos} url={datos.links_resumen?.[resumen.id]} onCerrar={() => setResumenAbierto(null)} onCambio={cargar} onAbrirOrden={setAbierta} />}
      {cfo && <DatosCfo cfo={datos.cfo} onCerrar={() => setCfo(false)} onGuardado={() => { setCfo(false); cargar(); }} />}
    </div>
  );
}
