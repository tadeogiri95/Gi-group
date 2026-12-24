'use client';
// app/components/FinanzasPagosNueva.jsx — ➕ Nueva orden de pago
// (salió de FinanzasPagos.jsx en la auditoría 24/12, C1).
import { useMemo, useState } from "react";
import { hoyAr, numero, plata } from "../lib/finanzasOperaciones";
import { FORMAS_CON_TERCERO, FORMAS_PAGO, formasRepetidas, textoFormasRepetidas, cuentasParaPagar, diasPlazo, fechaCorta, venceElPlazo,
} from "../lib/finanzasPagos";
import { Modal, SelectBuscable } from "./ui";
import { useToast } from "./ui/Toast";
import ElegirProveedor from "./FinanzasElegirProveedor";

import Comprobantes from "./FinanzasComprobantes";
import RescateFci from "./RescateFci";
import AvisoSinDevengar from "./FinanzasAvisoSinDevengar";
import {
  DESTINO_ANTICIPO, DESTINO_YA_CARGADA, conceptoPropuesto, conceptosParaDevengar, destinoDe, erroresDevengar, gastoParaDevengar, notaAnticipo, pedidoReponer, sinDevengar,
} from "../lib/finanzasSinDevengar";
import SeleccionarTodos from "./ui/SeleccionarTodos";

import { devengarGasto, postPagos, mandarWhatsapp, campo, AvisoCliente, formaParaEditar, CampoTercero, terceroParaMandar, FORMA_VACIA } from "./FinanzasPagosComun";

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
