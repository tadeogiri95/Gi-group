'use client';
// app/components/FinanzasPagosVarios.jsx — Finanzas → ➕ Cargar → 💸 Pagos
// (pedido de Tadeo del 19/11; reglas en app/lib/finanzasPagosVarios.js).
//
// Varios pagos a la vez: a quién, con qué (caja, banco, e-cheq, un cheque
// de la cartera o, desde el 11/12, lo paga un cliente directo al proveedor), el importe y el comprobante de cada uno (foto o PDF).
//   💸 Guardar pagos → quedan asentados ya (una orden de pago pagada por
//      renglón, como si se apretara 💸 Registrar pago).
//   📋 Armar orden de pago para el CFO → las órdenes quedan sin pagar,
//      juntas en un resumen con el comprobante de cada una, y se le manda al
//      CFO por WhatsApp para que sepa qué tiene que firmar en el banco. Se
//      pagan después, desde 💸 Órdenes de pago.
//   17/12 (A1, auditoría): si un pago pasa lo que se le debe al proveedor,
//      avisa que no tiene factura devengada y pregunta si es un gasto (se
//      devenga en el mismo registro, antes del pago) o un anticipo
//      (FinanzasAvisoSinDevengar, app/lib/finanzasSinDevengar.js).
import { useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { hoyAr, numero, plata } from "../lib/finanzasOperaciones";
import { FORMAS_CON_TERCERO, FORMAS_PAGO, cuentasParaPagar, fechaCorta } from "../lib/finanzasPagos";
import {
  MAX_PAGOS_VARIOS, erroresPagos, ordenesDePagos, renglonPagoVacio, textoResultadoPagos, totalPagos,
} from "../lib/finanzasPagosVarios";
import { Modal, SelectBuscable } from "./ui";
import { useToast } from "./ui/Toast";
import ElegirProveedor from "./FinanzasElegirProveedor";
import Comprobantes from "./FinanzasComprobantes";
import { AvisoCliente, CampoTercero, mandarWhatsappResumen } from "./FinanzasPagos";
import AvisoSinDevengar from "./FinanzasAvisoSinDevengar";
import { conOpId, olvidarOp } from "../lib/operacionUnica";
import {
  DESTINO_ANTICIPO, DESTINO_YA_CARGADA, conceptoPropuesto, conceptosParaDevengar, destinoDe, erroresDevengar, gastoParaDevengar, notaAnticipo, pedidoReponer, sinDevengar,
} from "../lib/finanzasSinDevengar";

/** A1: graba el gasto sin factura del renglón (Gasto a Proveedores), antes del pago. */
async function devengar(gasto, i) {
  const canal = `pago-devengar-${i}`;
  const res = await apiFetch("/api/finanzas/operaciones", { method: "POST", body: JSON.stringify(conOpId(canal, { accion: "gasto", gasto })) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`no se pudo devengar el gasto: ${d.error || "error"}`);
  olvidarOp(canal);
}

async function postPagos(body) {
  const res = await apiFetch("/api/finanzas/pagos", { method: "POST", body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(d.error || "No se pudo guardar"), { status: res.status, datos: d });
  return d;
}

function Campo({ label, children, className = "" }) {
  return (
    <label className={`flex flex-col gap-1 text-[12px] font-semibold text-gypi-dim ${className}`}>
      {label}
      {children}
    </label>
  );
}

/** Un pago: proveedor, con qué, importe y comprobante. */
function RenglonPago({ i, r, datos, cajas, bancos, usados, cambiar, quitar, solo, deshabilitado, aviso = null, conceptos = [], fecha = "" }) {
  const set = (k) => (e) => cambiar(i, { [k]: e.target.value });
  return (
    <fieldset className="m-0 p-2 rounded-lg border border-gypi-border bg-gypi-surface flex flex-col gap-2" aria-label={`Pago ${i + 1}`} disabled={deshabilitado}>
      <div className="flex items-center gap-2">
        <span className="text-[13px] font-bold text-gypi-text flex-1">Pago {i + 1}</span>
        {!solo && <button type="button" className="g-btn g-btn-secondary min-h-[44px]" aria-label={`Quitar el pago ${i + 1}`} onClick={() => quitar(i)}>✕ Quitar</button>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Campo label="A quién" className="flex-1 min-w-[200px]">
          <ElegirProveedor aria-label={`Proveedor del pago ${i + 1}`} vacio="Elegí el proveedor" value={r.proveedor} proveedores={datos.proveedores} onChange={set("proveedor")} />
        </Campo>
        <Campo label="Con qué" className="min-w-[170px]">
          <select className="g-input" aria-label={`Con qué se paga el pago ${i + 1}`} value={r.forma}
            onChange={(e) => cambiar(i, { forma: e.target.value, cuenta: e.target.value === "efectivo" && cajas.length === 1 ? cajas[0].cuenta : e.target.value === "transferencia" && bancos.length === 1 ? bancos[0].cuenta : "", cheque_id: "", cliente_id: "" })}>
            {Object.entries(FORMAS_PAGO).filter(([k]) => k !== "cliente" || (datos.clientes || []).length).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Campo>
      </div>
      <div className="flex flex-wrap gap-2 items-end">
        {(r.forma === "efectivo" || r.forma === "transferencia") && (
          <Campo label={r.forma === "efectivo" ? "Caja" : "Banco"} className="flex-1 min-w-[170px]">
            <SelectBuscable className="g-input" aria-label={`${r.forma === "efectivo" ? "Caja" : "Banco"} del pago ${i + 1}`} value={r.cuenta} onChange={set("cuenta")}>
              <option value="">{r.forma === "efectivo" ? "Elegí la caja" : "Elegí el banco"}</option>
              {(r.forma === "efectivo" ? cajas : bancos).map((t) => <option key={t.cuenta} value={t.cuenta}>{t.nombre}</option>)}
            </SelectBuscable>
          </Campo>
        )}
        {r.forma === "cliente" && (
          <Campo label="Cliente que paga" className="flex-1 min-w-[200px]">
            <SelectBuscable className="g-input" aria-label={`Cliente que paga el pago ${i + 1}`} value={r.cliente_id} onChange={set("cliente_id")}>
              <option value="">Elegí el cliente que paga</option>
              {(datos.clientes || []).map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.saldo != null ? ` · debe ${plata(c.saldo, "ARS")}` : ""}</option>)}
            </SelectBuscable>
          </Campo>
        )}
        {r.forma === "echeq" && (
          <>
            <Campo label="Vence el"><input type="date" className="g-input" aria-label={`Vencimiento del e-cheq del pago ${i + 1}`} value={r.fecha_pago} onChange={set("fecha_pago")} /></Campo>
            <Campo label="N° (si ya lo tenés)"><input className="g-input w-[130px]" aria-label={`Número del e-cheq del pago ${i + 1}`} value={r.numero} maxLength={40} onChange={set("numero")} /></Campo>
          </>
        )}
        {r.forma === "cheque_tercero" ? (
          <Campo label="Cheque de la cartera" className="flex-1 min-w-[220px]">
            <SelectBuscable className="g-input" aria-label={`Cheque de la cartera del pago ${i + 1}`} value={r.cheque_id} onChange={set("cheque_id")}>
              <option value="">Elegí un cheque en cartera</option>
              {datos.cheques.filter((c) => !usados.has(String(c.id)) || String(c.id) === String(r.cheque_id)).map((c) => (
                <option key={c.id} value={c.id}>{plata(c.importe, "ARS")} · {c.banco || "Cheque"}{c.numero ? ` N° ${c.numero}` : ""} · vence {fechaCorta(c.fecha_pago)}</option>
              ))}
            </SelectBuscable>
          </Campo>
        ) : (
          <Campo label="Importe">
            <input className="g-input w-[150px] text-right font-mono" inputMode="decimal" aria-label={`Importe del pago ${i + 1}`} placeholder="0,00" value={r.importe} onChange={set("importe")} />
          </Campo>
        )}
      </div>
      {FORMAS_CON_TERCERO.includes(r.forma) && (
        <CampoTercero forma={r} proveedorNombre={(datos.proveedores || []).find((p) => String(p.id) === String(r.proveedor))?.nombre || ""}
          onTildar={(e) => cambiar(i, { ter: e.target.checked })} onCambiar={set} />
      )}
      {r.forma === "cliente" && <AvisoCliente cliente={(datos.clientes || []).find((c) => String(c.id) === String(r.cliente_id))} importe={numero(r.importe) || 0} />}
      <AvisoSinDevengar i={i} r={r} aviso={aviso} conceptos={conceptos} centros={datos.centros || []} fecha={fecha} cambiar={cambiar} disabled={deshabilitado}
        nombre={(datos.proveedores || []).find((p) => String(p.id) === String(r.proveedor))?.nombre || ""} />
      <Campo label="Detalle (opcional)">
        <input className="g-input" aria-label={`Detalle del pago ${i + 1}`} value={r.nota} maxLength={200} placeholder="Ej.: factura A 0003-1234" onChange={set("nota")} />
      </Campo>
      <Comprobantes titulo={`Comprobante del pago ${i + 1}`} lista={r.comprobantes} onCambio={(lista) => cambiar(i, { comprobantes: lista })} disabled={deshabilitado} />
    </fieldset>
  );
}

/**
 * @param {{ datos: object, proveedorId?: number|null, onCerrar: Function, onHecho: Function }} props
 *   datos: lo de GET /api/finanzas/pagos (proveedores, cheques, tesoreria, cfo, empresa).
 */
export default function PagosVarios({ datos, proveedorId = null, onCerrar, onHecho }) {
  const toast = useToast();
  const { cajas, bancos } = useMemo(() => cuentasParaPagar(datos.tesoreria), [datos.tesoreria]);
  const [fecha, setFecha] = useState(hoyAr());
  const [renglones, setRenglones] = useState(() => {
    const prov = proveedorId ? (datos.proveedores || []).find((p) => String(p.id) === String(proveedorId)) : null;
    return [{ ...renglonPagoVacio({ proveedorId, cajas, bancos }), dev_tipo: conceptoPropuesto(prov, conceptosParaDevengar(datos.tipos || [], datos.tesoreria || [])) }];
  });
  const [notas, setNotas] = useState("");
  const [haciendo, setHaciendo] = useState(null);
  const [error, setError] = useState(null);

  const usados = new Set(renglones.filter((r) => r.forma === "cheque_tercero" && r.cheque_id).map((r) => String(r.cheque_id)));
  const total = totalPagos(renglones, datos.cheques);
  const conceptos = useMemo(() => conceptosParaDevengar(datos.tipos || [], datos.tesoreria || []), [datos.tipos, datos.tesoreria]);
  // A1: sin conceptos de gasto (no se pudieron leer) no se avisa: no habría cómo devengar
  const avisos = conceptos.length ? sinDevengar(renglones, { proveedores: datos.proveedores, cheques: datos.cheques }) : renglones.map(() => null);
  const cambiar = (i, cambio) => setRenglones((x) => x.map((r, j) => {
    if (j !== i) return r;
    // Otro proveedor: se propone el concepto que ya usó y se olvida lo devengado del anterior
    if (cambio.proveedor !== undefined && cambio.proveedor !== r.proveedor) {
      const prov = (datos.proveedores || []).find((p) => String(p.id) === String(cambio.proveedor));
      return { ...r, ...cambio, dev_tipo: conceptoPropuesto(prov, conceptos), dev_centro: "", devengado: false };
    }
    return { ...r, ...cambio };
  }));
  const quitar = (i) => setRenglones((x) => x.filter((_, j) => j !== i));
  const agregar = () => setRenglones((x) => [...x, renglonPagoVacio({ cajas, bancos })]);

  function revisar() {
    const errores = [...erroresPagos(renglones, { cheques: datos.cheques, fecha }), ...erroresDevengar(renglones, avisos, { tipos: conceptos })];
    if (errores.length) { setError(errores.join(" · ")); return false; }
    setError(null);
    return true;
  }

  /**
   * A1: antes del pago, el gasto sin factura del renglón (si es un gasto y no se devengó ya).
   * 23/12: si la factura ya está cargada (tapada por un ajuste), se repone la deuda en vez del gasto.
   */
  async function devengarSiFalta(i) {
    const r = renglones[i];
    const aviso = avisos[i];
    const destino = destinoDe(r, aviso);
    if (!aviso || destino === DESTINO_ANTICIPO || r.devengado) return false;
    if (destino === DESTINO_YA_CARGADA) {
      try { await postPagos(pedidoReponer(r, aviso, { fecha })); } catch (e) { throw new Error(`no se pudo reponer la factura: ${e.message}`); }
      return true;
    }
    await devengar(gastoParaDevengar(r, aviso, { fecha, tipos: conceptos }), i);
    return true;
  }
  // El anticipo lleva su nota, para que se entienda en el libro
  const paraOrdenes = () => renglones.map((r, i) => ({ ...r, nota: notaAnticipo(r, avisos[i]) }));

  /** 💸 Guardar pagos: cada renglón, una orden pagada en el momento. */
  async function guardarPagos() {
    if (!revisar()) return;
    setHaciendo("pagar");
    const ordenes = ordenesDePagos(paraOrdenes(), { fecha, notas });
    const quedan = [];
    let devengados = 0;
    const aElegir = [];
    const errores = [];
    let pagados = 0;
    for (const [i, orden] of ordenes.entries()) {
      let creada = null;
      let yaDevengado = renglones[i].devengado;
      try {
        if (await devengarSiFalta(i)) { devengados += 1; yaDevengado = true; }
        creada = (await postPagos({ accion: "crear", orden })).orden;
        await postPagos({ accion: "pagar", id: creada.id, fecha });
        pagados += 1;
      } catch (e) {
        // Si el pago ya puede estar en el banco (409), la orden queda para elegir en Órdenes de pago
        if (creada && e.status === 409 && e.datos?.elegir) aElegir.push(creada.numero);
        else if (creada) errores.push(`Pago ${i + 1}: la orden N° ${creada.numero} quedó sin pagar (${e.message})`);
        else { errores.push(`Pago ${i + 1}: ${e.message}`); quedan.push({ ...renglones[i], devengado: yaDevengado }); }
      }
    }
    setHaciendo(null);
    const texto = [textoResultadoPagos({ pagados, aElegir, errores }), devengados ? (devengados === 1 ? "1 gasto devengado" : `${devengados} gastos devengados`) : ""].filter(Boolean).join(" · ");
    if (!errores.length && !aElegir.length) { toast.success(texto); onHecho(); return; }
    if (pagados) toast.success(pagados === 1 ? "1 pago guardado" : `${pagados} pagos guardados`);
    if (!quedan.length) { toast.info(texto); onHecho(); return; }
    // Quedan en la ventana solo los que no se pudieron crear, para corregirlos
    setRenglones(quedan);
    setError(texto);
  }

  /** 📋 Armar orden de pago para el CFO: órdenes sin pagar, juntas en un resumen. */
  async function armarOrden() {
    if (!revisar()) return;
    setHaciendo("orden");
    const creadas = [];
    try {
      for (const [i, orden] of ordenesDePagos(paraOrdenes(), { fecha, notas }).entries()) {
        if (await devengarSiFalta(i)) setRenglones((x) => x.map((r, j) => (j === i ? { ...r, devengado: true } : r)));
        creadas.push((await postPagos({ accion: "crear", orden })).orden);
      }
      const d = await postPagos({ accion: "resumen_crear", mandar: true, resumen: { ordenes: creadas.map((o) => o.id), fecha, notas } });
      if (d.url) mandarWhatsappResumen(d.resumen, creadas, d.url, datos);
      toast.success(`Orden de pago lista (resumen N° ${d.resumen?.numero}): mandásela al CFO por WhatsApp. Cuando la firme, pagala desde 💸 Órdenes de pago.`);
      onHecho();
    } catch (e) {
      setHaciendo(null);
      setError(creadas.length
        ? `${e.message}. Se guardaron ${creadas.length} ${creadas.length === 1 ? "orden" : "órdenes"} (N° ${creadas.map((o) => o.numero).join(", ")}) sin pagar: juntalas en un resumen desde 💸 Órdenes de pago.`
        : e.message);
      if (creadas.length) setRenglones((x) => x.slice(creadas.length));
    }
  }

  const ocupado = !!haciendo;
  return (
    <Modal open onClose={ocupado ? () => {} : onCerrar} title="💸 Pagos" maxWidth={760}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0 text-[13px] text-gypi-dim">
          Cargá uno o varios pagos, cada uno con su comprobante. Si se pagan ya, apretá 💸 Guardar pagos. Si los tiene que firmar el CFO en el banco, armá la orden de pago y mandásela: se pagan cuando la firme.
        </p>
        <Campo label="Fecha de los pagos" className="self-start">
          <input type="date" className="g-input" aria-label="Fecha de los pagos" value={fecha} disabled={ocupado} onChange={(e) => e.target.value && setFecha(e.target.value)} />
        </Campo>
        <div className="flex flex-col gap-2">
          {renglones.map((r, i) => (
            <RenglonPago key={i} i={i} r={r} datos={datos} cajas={cajas} bancos={bancos} usados={usados} cambiar={cambiar} quitar={quitar} solo={renglones.length === 1} deshabilitado={ocupado}
              aviso={avisos[i]} conceptos={conceptos} fecha={fecha} />
          ))}
        </div>
        <button type="button" className="g-btn g-btn-secondary self-start" disabled={ocupado || renglones.length >= MAX_PAGOS_VARIOS} onClick={agregar}>＋ Otro pago</button>
        <p className="m-0 text-[16px]">
          Total: <b className="font-mono">{plata(total, "ARS")}</b>
          <span className="text-[13px] text-gypi-dim"> · {renglones.length === 1 ? "1 pago" : `${renglones.length} pagos`}</span>
        </p>
        <Campo label="Nota para el CFO (opcional)">
          <textarea className="g-input w-full min-h-[50px]" aria-label="Nota para el CFO" value={notas} maxLength={300} disabled={ocupado} onChange={(e) => setNotas(e.target.value)} />
        </Campo>
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" disabled={ocupado} onClick={onCerrar}>Cancelar</button>
          <button type="button" className="g-btn g-btn-secondary" disabled={ocupado} onClick={armarOrden}>
            {haciendo === "orden" ? "Armando…" : "📋 Armar orden de pago para el CFO"}
          </button>
          <button type="button" className="g-btn g-btn-primary" disabled={ocupado} onClick={guardarPagos}>
            {haciendo === "pagar" ? "Guardando…" : "💸 Guardar pagos"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
