'use client';
// app/components/OrdenesCompra.jsx — Inventario → Compras → Órdenes (Compras,
// parte 21; ítem 41). Las OC armadas en "A comprar": se revisan cantidades,
// precios sin IVA, moneda y fecha prometida, se mandan al proveedor (PDF +
// WhatsApp o email) y se marcan enviadas. Una enviada que pasó la fecha
// prometida aparece atrasada. Lo que llega se recibe en Compras → Recibir y
// la factura, que puede llegar después, se carga acá (parte 22). Una orden
// "A cotizar" (sin proveedor) se manda a cotizar a varios proveedores, se
// anota lo que contestó cada uno y se elige al ganador (125).
import { useCallback, useEffect, useMemo, useState } from "react";
import { sb, sbGetAll, apiFetch } from "../lib/supabase";
import { leerCantidadMovimiento } from "../lib/movimientosStock";
import { faltaTabla, numeroWhatsapp } from "../lib/compras";
import {
  ESTADOS_OC, ESTADOS_OC_ABIERTA, ESTADOS_OC_CERRABLE, faltaFacturaOc, MONEDAS, pendienteItem, importeTexto, leerImporte, imprimirOrdenCompra, ocAtrasada, textoOrdenCompra, totalOrden,
  ALICUOTAS_IVA, IVA_POR_DEFECTO, TOLERANCIA_PRECIO_FACTURA, cantidadFacturaInicial, diferenciasFactura, renglonFactura, totalesFactura, faltaFacturar,
  ocACotizar, estadoOcVisible, cotizacionMasBarata, textoCotizacion,
  factorItem, convertirUnidad, equivalenciaStock,
} from "../lib/ordenesCompra";
import { AVISO_MIGRACION_114 } from "./AComprar";
import UnidadCompra from "./UnidadCompra";
import { OPCION_NUEVA, VentanaAltaPersona } from "./AltaPersona";
import AvisoFacturaRepetida from "./AvisoFacturaRepetida";
import { useOts } from "../hooks/useOts";
import { otCompleta, textoOt } from "../lib/nombreOt";
import SeleccionarTodos from "./ui/SeleccionarTodos";
import { Modal } from "./ui";
import LinkProducto from "./ui/LinkProducto";

const numTexto = (n) => (n === null || n === undefined ? "" : String(n).replace(".", ","));
const fechaCorta = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "");

async function postCompras(body) {
  const res = await apiFetch("/api/compras", { method: "POST", body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw Object.assign(new Error(data.error || "No se pudo guardar"), { repetida: !!data.repetida });
  return data;
}

/**
 * Factura de la OC (parte 22; con IVA y otros impuestos, migración 122): puede
 * llegar después del material. Por renglón se carga cantidad, precio sin IVA e
 * IVA %; neto, IVA y total los calcula Gypi. Otros impuestos van una sola vez
 * para toda la factura. Si cambia el precio, los ingresos de stock se reemplazan.
 * 20/12 (P5 del manual): si cobra más de un 2 % sobre el precio de la OC, o más
 * cantidad que la recibida o la pedida, avisa y pide el motivo (queda en las
 * notas de la orden).
 */
function FacturaOrden({ oc, items, onGuardada, enfocar = false }) {
  // D2 (28/11): llegando desde 🧾 Cargar factura, el cursor va al N° de factura
  useEffect(() => {
    if (!enfocar || oc.factura_numero) return;
    const campo = document.getElementById("fac-numero");
    campo?.scrollIntoView?.({ block: "center" });
    campo?.focus();
  }, [enfocar, oc.factura_numero]);
  const [numero, setNumero] = useState(oc.factura_numero || "");
  const [fecha, setFecha] = useState(oc.factura_fecha || "");
  const [tc, setTc] = useState(numTexto(oc.tipo_cambio));
  const [otros, setOtros] = useState(numTexto(oc.factura_otros_impuestos));
  const [renglones, setRenglones] = useState(() => Object.fromEntries(items.map((it) => [it.id, {
    cantidad: numTexto(cantidadFacturaInicial(it)),
    precio: numTexto(it.precio_unitario),
    iva: String(it.iva_alicuota === null || it.iva_alicuota === undefined ? IVA_POR_DEFECTO : Number(it.iva_alicuota)),
  }])));
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [repetida, setRepetida] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const usd = oc.moneda === "USD";
  const plata = (n) => importeTexto(n, oc.moneda);
  const cambiar = (id, campo, valor) => setRenglones((r) => ({ ...r, [id]: { ...r[id], [campo]: valor } }));

  // Lo que se ve calculado mientras se escribe
  const leidos = items.map((it) => {
    const r = renglones[it.id];
    return { it, cantidad: leerCantidadMovimiento(r.cantidad), precio: r.precio.trim() ? leerImporte(r.precio) : null, iva: Number(r.iva) };
  });
  const totales = totalesFactura(leidos, leerImporte(otros) || 0);
  const [motivo, setMotivo] = useState("");
  const diferencias = diferenciasFactura(leidos);

  const guardar = async (forzar = false) => {
    setError(null);
    setAviso(null);
    setRepetida(null);
    if (diferencias.length && !motivo.trim()) { setError("La factura cobra más que la orden o que lo recibido: escribí el motivo para guardarla."); return; }
    const cambios = [];
    const numeroO = (v) => (v === null || v === undefined ? null : Number(v));
    for (const { it, cantidad, precio, iva } of leidos) {
      const r = renglones[it.id];
      if (r.precio.trim() && precio === null) { setError(`Revisá el precio de ${it.descripcion}`); return; }
      if (r.cantidad.trim() && cantidad === null) { setError(`Revisá la cantidad de ${it.descripcion}`); return; }
      const nuevo = { precio_unitario: precio, cantidad_facturada: r.cantidad.trim() ? cantidad : null, iva_alicuota: iva };
      const difiere = Object.keys(nuevo).filter((k) => numeroO(it[k]) !== nuevo[k]);
      if (difiere.length) cambios.push({ item_id: it.id, ...Object.fromEntries(difiere.map((k) => [k, nuevo[k]])) });
    }
    const tipoCambio = usd && tc.trim() ? leerImporte(tc) : null;
    if (usd && tc.trim() && !tipoCambio) { setError("Revisá el tipo de cambio"); return; }
    const otrosImp = otros.trim() ? leerImporte(otros) : null;
    if (otros.trim() && otrosImp === null) { setError("Revisá otros impuestos"); return; }
    setEnviando(true);
    try {
      const data = await postCompras({
        accion: "oc_factura", id: oc.id, factura_numero: numero.trim() || null, factura_fecha: fecha || null,
        tipo_cambio: tipoCambio, otros_impuestos: otrosImp, ...(cambios.length ? { renglones: cambios } : {}), ...(forzar ? { forzar: true } : {}),
        ...(diferencias.length ? { motivo_diferencia: motivo.trim(), diferencias: diferencias.map((x) => x.texto) } : {}),
      });
      setAviso(`Factura guardada${data.reemplazados ? `. Corregí ${data.reemplazados} ingreso${data.reemplazados === 1 ? "" : "s"} de stock con el precio nuevo` : ""}.`);
      await onGuardada();
    } catch (e) {
      if (e.repetida) setRepetida(e.message);
      else setError(e.message);
    }
    setEnviando(false);
  };

  return (
    <div className="p-3 mb-3 rounded-[10px] border border-gypi-border bg-gypi-surface">
      <div className="text-[14px] font-bold mb-2">🧾 Factura</div>
      <div className="flex gap-2">
        <div className="flex-1">
          <label className="g-label" htmlFor="fac-numero">N° de factura</label>
          <input id="fac-numero" className="g-input w-full mb-2" value={numero} onChange={(e) => setNumero(e.target.value)} maxLength={60} placeholder="Ej: A-0003-00001234" />
        </div>
        <div className="flex-1">
          <label className="g-label" htmlFor="fac-fecha">Fecha de factura</label>
          <input id="fac-fecha" type="date" className="g-input w-full mb-2" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </div>
      </div>
      {usd && (
        <>
          <label className="g-label" htmlFor="fac-tc">Tipo de cambio (pesos por dólar)</label>
          <input id="fac-tc" className="g-input w-full mb-2" inputMode="decimal" value={tc} onChange={(e) => setTc(e.target.value)} placeholder="Ej: 1.050" />
        </>
      )}
      <div className="text-[12px] text-gypi-dim mb-2">Precio unitario sin IVA{usd ? " en dólares" : ""}. Si cambia, el ingreso de stock se corrige solo.</div>
      {leidos.map(({ it, cantidad, precio, iva }) => {
        const r = renglones[it.id];
        const calc = renglonFactura({ cantidad, precio, iva });
        return (
          <div key={it.id} className="py-2 border-t border-gypi-border">
            <div className="text-[13px] font-semibold mb-1">{it.descripcion}</div>
            <div className="flex gap-2 items-end">
              <div className="flex-1 min-w-0">
                <label className="g-label" htmlFor={`fac-cant-${it.id}`}>Cantidad{it.unidad ? ` (${it.unidad})` : ""}</label>
                <input id={`fac-cant-${it.id}`} aria-label={`Cantidad en la factura de ${it.descripcion}`} className="g-input w-full" inputMode="decimal"
                  value={r.cantidad} onChange={(e) => cambiar(it.id, "cantidad", e.target.value)} />
              </div>
              <div className="flex-1 min-w-0">
                <label className="g-label" htmlFor={`fac-precio-${it.id}`}>Precio s/IVA</label>
                <input id={`fac-precio-${it.id}`} aria-label={`Precio en la factura de ${it.descripcion}`} className="g-input w-full" inputMode="decimal"
                  value={r.precio} onChange={(e) => cambiar(it.id, "precio", e.target.value)} />
              </div>
              <div className="w-[86px] shrink-0">
                <label className="g-label" htmlFor={`fac-iva-${it.id}`}>IVA</label>
                <select id={`fac-iva-${it.id}`} aria-label={`IVA de ${it.descripcion}`} className="g-input w-full" value={r.iva} onChange={(e) => cambiar(it.id, "iva", e.target.value)}>
                  {ALICUOTAS_IVA.map((a) => <option key={a} value={String(a)}>{numTexto(a)}%</option>)}
                </select>
              </div>
            </div>
            <div className="text-[12px] text-gypi-dim mt-1">
              {calc ? `Neto ${plata(calc.neto)} · IVA ${plata(calc.iva)} · Total ${plata(calc.total)}` : "Falta cantidad o precio"}
            </div>
          </div>
        );
      })}
      <div className="pt-2 border-t border-gypi-border text-[13px]">
        <div className="flex justify-between mb-1"><span>Subtotal neto</span><span>{plata(totales.neto)}</span></div>
        <div className="flex justify-between mb-1"><span>IVA</span><span>{plata(totales.iva)}</span></div>
        <div className="flex items-center gap-2 mb-1">
          <label className="flex-1" htmlFor="fac-otros">Otros impuestos (percepciones, internos)</label>
          <div className="w-[120px] shrink-0">
            <input id="fac-otros" className="g-input w-full text-right" inputMode="decimal" value={otros} onChange={(e) => setOtros(e.target.value)} placeholder="0" />
          </div>
        </div>
        <div className="flex justify-between font-bold text-[14px]"><span>Total de la factura</span><span>{plata(totales.total)}</span></div>
        <div className="text-[12px] text-gypi-dim mt-1">Comparalo con el total del papel. Al stock entra el precio sin IVA.</div>
      </div>
      {diferencias.length > 0 && (
        <div role="group" aria-label="Diferencias con la orden" className="mt-2 p-2.5 rounded-[10px] border-[1.5px] border-gypi-amber/40 bg-gypi-amber/10 text-[13px]">
          <div className="font-bold text-gypi-amber-ink mb-1">⚠️ La factura cobra más de lo pactado</div>
          <ul className="list-disc pl-5 m-0 mb-2">
            {diferencias.map((x) => <li key={`${x.item_id}-${x.tipo}`}>{x.texto}</li>)}
          </ul>
          <div className="text-[12px] text-gypi-dim mb-1">Avisa si el precio pasa en más de {TOLERANCIA_PRECIO_FACTURA} % el de la orden, o si facturan más de lo que llegó. Antes de pagar, reclamale al proveedor o anotá por qué se acepta.</div>
          <label className="g-label" htmlFor="fac-motivo">Motivo (queda en las notas de la orden)</label>
          <input id="fac-motivo" className="g-input w-full" maxLength={300} placeholder="Ej.: aumento avisado por el proveedor el 15/12" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        </div>
      )}
      <button onClick={() => guardar()} disabled={enviando} className="g-btn g-btn-secondary w-full mt-2">{enviando ? "Guardando…" : "Guardar factura"}</button>
      <AvisoFacturaRepetida mensaje={repetida} enviando={enviando} onCargarIgual={() => guardar(true)}
        onRevisar={() => { setRepetida(null); document.getElementById("fac-numero")?.focus(); }} />
      {aviso && <div role="status" className="text-[13px] mt-2">✅ {aviso}</div>}
      {error && <div role="alert" className="text-[13px] text-gypi-red mt-2">{error}</div>}
    </div>
  );
}

const AVISO_MIGRACION_173 = "Para cargar otra factura de la orden falta correr la migración 173 en Supabase.";

/**
 * Otras facturas de la OC (173): lo que facturó otro proveedor, o una segunda
 * factura. Por renglón de la orden: si va, cantidad, precio sin IVA e IVA %.
 * Cada una es su propia compra en Finanzas. No cambia el stock.
 */
function OtraFacturaForm({ oc, items, otras, factura, proveedores, onCerrar, onGuardada }) {
  const usd = oc.moneda === "USD";
  const plata = (n) => importeTexto(n, oc.moneda);
  const [proveedorId, setProveedorId] = useState(factura ? String(factura.proveedor_id || "") : "");
  const [nuevos, setNuevos] = useState([]);
  const [alta, setAlta] = useState(false);
  const lista = [...proveedores, ...nuevos.filter((n) => !proveedores.some((p) => p.id === n.id))];
  const [numero, setNumero] = useState(factura?.numero || "");
  const [fecha, setFecha] = useState(factura?.fecha || "");
  const [tc, setTc] = useState(numTexto(factura?.tipo_cambio));
  const [otros, setOtros] = useState(factura && Number(factura.otros_impuestos) ? numTexto(factura.otros_impuestos) : "");
  const [renglones, setRenglones] = useState(() => Object.fromEntries(items.map((it) => {
    const r = (factura?.renglones || []).find((x) => Number(x.item_id) === it.id);
    return [it.id, r
      ? { va: true, cantidad: numTexto(r.cantidad), precio: numTexto(r.precio), iva: String(r.iva ?? IVA_POR_DEFECTO) }
      : { va: false, cantidad: numTexto(faltaFacturar(it, oc, otras, factura?.id ?? null)), precio: numTexto(it.precio_unitario), iva: String(it.iva_alicuota ?? IVA_POR_DEFECTO) }];
  })));
  const [error, setError] = useState(null);
  const [repetida, setRepetida] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const cambiar = (id, campo, valor) => setRenglones((r) => ({ ...r, [id]: { ...r[id], [campo]: valor } }));
  const leidos = items.filter((it) => renglones[it.id].va).map((it) => {
    const r = renglones[it.id];
    return { it, cantidad: leerCantidadMovimiento(r.cantidad), precio: r.precio.trim() ? leerImporte(r.precio) : null, iva: Number(r.iva) };
  });
  const totales = totalesFactura(leidos, leerImporte(otros) || 0);

  const guardar = async (forzar = false) => {
    setError(null);
    setRepetida(null);
    if (!proveedorId) { setError("Elegí el proveedor que facturó"); return; }
    if (!fecha) { setError("Falta la fecha de la factura"); return; }
    if (!leidos.length) { setError("Marcá al menos un renglón que vaya en esta factura"); return; }
    for (const { it, cantidad, precio } of leidos) {
      if (!(cantidad > 0)) { setError(`Revisá la cantidad de ${it.descripcion}`); return; }
      if (precio === null) { setError(`Revisá el precio de ${it.descripcion}`); return; }
    }
    const tipoCambio = usd && tc.trim() ? leerImporte(tc) : null;
    if (usd && tc.trim() && !tipoCambio) { setError("Revisá el tipo de cambio"); return; }
    const otrosImp = otros.trim() ? leerImporte(otros) : 0;
    if (otrosImp === null) { setError("Revisá otros impuestos"); return; }
    setEnviando(true);
    try {
      await postCompras({
        accion: "oc_otra_factura_guardar", id: oc.id, factura_id: factura?.id ?? null, proveedor_id: Number(proveedorId),
        numero: numero.trim() || null, fecha, tipo_cambio: tipoCambio, otros_impuestos: otrosImp,
        renglones: leidos.map(({ it, cantidad, precio, iva }) => ({ item_id: it.id, cantidad, precio, iva })),
        ...(forzar ? { forzar: true } : {}),
      });
      await onGuardada(factura ? "Factura corregida." : "Factura guardada.");
    } catch (e) {
      if (e.repetida) setRepetida(e.message);
      else setError(e.message);
      setEnviando(false);
    }
  };

  return (
    <div className="pt-2 mt-2 border-t border-gypi-border">
      <div className="text-[13px] font-semibold mb-1">{factura ? "Corregir factura" : "Otra factura"}</div>
      <label className="g-label" htmlFor="otra-prov">Proveedor que facturó</label>
      <select id="otra-prov" className="g-input w-full mb-2" value={proveedorId} onChange={(e) => (e.target.value === OPCION_NUEVA ? setAlta(true) : setProveedorId(e.target.value))}>
        <option value="">Elegí el proveedor</option>
        {lista.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        <option value={OPCION_NUEVA}>➕ Nuevo proveedor…</option>
      </select>
      <VentanaAltaPersona abierta={alta} onCerrar={() => setAlta(false)} rol="proveedor"
        onCreada={(p) => { setNuevos((x) => [...x, { id: p.proveedor_id, nombre: p.nombre }]); setProveedorId(String(p.proveedor_id)); }} />
      <div className="flex gap-2">
        <div className="flex-1">
          <label className="g-label" htmlFor="otra-numero">N° de factura</label>
          <input id="otra-numero" className="g-input w-full mb-2" value={numero} maxLength={60} onChange={(e) => setNumero(e.target.value)} placeholder="Ej: A-0003-00001234" />
        </div>
        <div className="flex-1">
          <label className="g-label" htmlFor="otra-fecha">Fecha de factura</label>
          <input id="otra-fecha" type="date" className="g-input w-full mb-2" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </div>
      </div>
      {usd && (
        <>
          <label className="g-label" htmlFor="otra-tc">Tipo de cambio (pesos por dólar)</label>
          <input id="otra-tc" className="g-input w-full mb-2" inputMode="decimal" value={tc} onChange={(e) => setTc(e.target.value)} placeholder="Ej: 1.050" />
        </>
      )}
      <div className="text-[12px] text-gypi-dim mb-1">Marcá lo que va en esta factura. Precio unitario sin IVA{usd ? " en dólares" : ""}.</div>
      <SeleccionarTodos etiqueta="lo que va en esta factura" total={items.length} elegidos={items.filter((it) => renglones[it.id]?.va).length}
        onTodos={() => setRenglones((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, { ...v, va: true }])))}
        onNinguno={() => setRenglones((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, { ...v, va: false }])))} />
      {items.map((it) => {
        const r = renglones[it.id];
        const calc = r.va ? renglonFactura({ cantidad: leerCantidadMovimiento(r.cantidad), precio: r.precio.trim() ? leerImporte(r.precio) : null, iva: Number(r.iva) }) : null;
        return (
          <div key={it.id} className="py-2 border-t border-gypi-border">
            <label className="flex items-center gap-2 text-[13px] font-semibold cursor-pointer">
              <input type="checkbox" checked={r.va} aria-label={`${it.descripcion} va en esta factura`} onChange={(e) => cambiar(it.id, "va", e.target.checked)} />
              {it.descripcion}
            </label>
            {r.va && (
              <>
                <div className="flex gap-2 items-end mt-1">
                  <div className="flex-1 min-w-0">
                    <label className="g-label" htmlFor={`otra-cant-${it.id}`}>Cantidad{it.unidad ? ` (${it.unidad})` : ""}</label>
                    <input id={`otra-cant-${it.id}`} aria-label={`Cantidad de ${it.descripcion} en la otra factura`} className="g-input w-full" inputMode="decimal"
                      value={r.cantidad} onChange={(e) => cambiar(it.id, "cantidad", e.target.value)} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <label className="g-label" htmlFor={`otra-precio-${it.id}`}>Precio s/IVA</label>
                    <input id={`otra-precio-${it.id}`} aria-label={`Precio de ${it.descripcion} en la otra factura`} className="g-input w-full" inputMode="decimal"
                      value={r.precio} onChange={(e) => cambiar(it.id, "precio", e.target.value)} />
                  </div>
                  <div className="w-[86px] shrink-0">
                    <label className="g-label" htmlFor={`otra-iva-${it.id}`}>IVA</label>
                    <select id={`otra-iva-${it.id}`} className="g-input w-full" value={r.iva} onChange={(e) => cambiar(it.id, "iva", e.target.value)}>
                      {ALICUOTAS_IVA.map((a) => <option key={a} value={String(a)}>{numTexto(a)}%</option>)}
                    </select>
                  </div>
                </div>
                <div className="text-[12px] text-gypi-dim mt-1">{calc ? `Neto ${plata(calc.neto)} · IVA ${plata(calc.iva)} · Total ${plata(calc.total)}` : "Falta cantidad o precio"}</div>
              </>
            )}
          </div>
        );
      })}
      <div className="pt-2 border-t border-gypi-border text-[13px]">
        <div className="flex justify-between mb-1"><span>Subtotal neto</span><span>{plata(totales.neto)}</span></div>
        <div className="flex justify-between mb-1"><span>IVA</span><span>{plata(totales.iva)}</span></div>
        <div className="flex items-center gap-2 mb-1">
          <label className="flex-1" htmlFor="otra-otros">Otros impuestos (percepciones, internos)</label>
          <div className="w-[120px] shrink-0">
            <input id="otra-otros" className="g-input w-full text-right" inputMode="decimal" value={otros} onChange={(e) => setOtros(e.target.value)} placeholder="0" />
          </div>
        </div>
        <div className="flex justify-between font-bold text-[14px]"><span>Total de la factura</span><span>{plata(totales.total)}</span></div>
      </div>
      <div className="flex gap-2 mt-2">
        <button onClick={onCerrar} disabled={enviando} className="g-btn g-btn-secondary flex-1">Cancelar</button>
        <button onClick={() => guardar()} disabled={enviando} className="g-btn g-btn-primary flex-1">{enviando ? "Guardando…" : "Guardar factura"}</button>
      </div>
      <AvisoFacturaRepetida mensaje={repetida} enviando={enviando} onCargarIgual={() => guardar(true)}
        onRevisar={() => { setRepetida(null); document.getElementById("otra-numero")?.focus(); }} />
      {error && <div role="alert" className="text-[13px] text-gypi-red mt-2">{error}</div>}
    </div>
  );
}

function OtrasFacturas({ oc, items }) {
  const [otras, setOtras] = useState(null);
  const [proveedores, setProveedores] = useState([]);
  const [sinMigracion, setSinMigracion] = useState(false);
  const [editando, setEditando] = useState(null); // "nueva" o la factura
  const [anulando, setAnulando] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [error, setError] = useState(null);
  const plata = (n) => importeTexto(n, oc.moneda);

  const cargar = useCallback(async () => {
    try {
      const filas = await sb.get(`ordenes_compra_facturas?orden_id=eq.${oc.id}&anulada_at=is.null&order=id.asc`);
      setOtras(filas || []);
    } catch (e) {
      if (faltaTabla(e, "ordenes_compra_facturas")) setSinMigracion(true);
      setOtras([]);
    }
  }, [oc.id]);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => {
    if (!editando || proveedores.length) return;
    sbGetAll("proveedores?activo=eq.true&select=id,nombre&order=nombre.asc", { maxFilas: 5000 }).then((r) => setProveedores(r.data || [])).catch(() => {});
  }, [editando, proveedores.length]);

  const anular = async (f) => {
    setError(null);
    try {
      await postCompras({ accion: "oc_otra_factura_anular", factura_id: f.id });
      setAnulando(null);
      setAviso("Factura anulada.");
      await cargar();
    } catch (e) {
      setError(e.message);
    }
  };
  const totalDe = (f) => totalesFactura((f.renglones || []).map((r) => ({ cantidad: r.cantidad, precio: r.precio, iva: r.iva })), Number(f.otros_impuestos) || 0).total;

  if (otras === null) return null;
  return (
    <div className="p-3 mb-3 rounded-[10px] border border-gypi-border bg-gypi-surface">
      <div className="text-[14px] font-bold mb-1">🧾 Otras facturas de esta orden</div>
      <div className="text-[12px] text-gypi-dim mb-2">
        Si otro proveedor facturó parte de la orden, o llegó una segunda factura, cargala acá. En la factura de arriba dejá solo lo que facturó {oc.proveedor_nombre || "el proveedor de la orden"}.
      </div>
      {otras.length > 0 && (
        <ul aria-label="Otras facturas" className="list-none m-0 p-0 mb-2">
          {otras.map((f) => (
            <li key={f.id} className="py-2 border-t border-gypi-border text-[13px]">
              <div className="flex items-baseline gap-2">
                <span className="font-semibold flex-1 min-w-0 truncate">{f.proveedor_nombre}{f.numero ? ` · ${f.numero}` : ""}</span>
                <span className="font-semibold">{plata(totalDe(f))}</span>
              </div>
              <div className="text-[12px] text-gypi-dim">{fechaCorta(f.fecha)} · {(f.renglones || []).map((r) => r.descripcion).join(", ")}</div>
              {anulando === f.id ? (
                <div className="flex gap-2 mt-1">
                  <button onClick={() => setAnulando(null)} className="g-btn g-btn-secondary flex-1">No</button>
                  <button onClick={() => anular(f)} className="g-btn g-btn-primary flex-1">Sí, anular</button>
                </div>
              ) : (
                <div className="flex gap-2 mt-1">
                  <button onClick={() => { setEditando(f); setAviso(null); }} className="g-btn g-btn-secondary flex-1">✏ Corregir</button>
                  <button onClick={() => { setAnulando(f.id); setAviso(null); }} className="g-btn g-btn-secondary flex-1">Anular</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editando ? (
        <OtraFacturaForm key={editando === "nueva" ? "nueva" : editando.id} oc={oc} items={items} otras={otras} factura={editando === "nueva" ? null : editando} proveedores={proveedores}
          onCerrar={() => setEditando(null)} onGuardada={async (msg) => { setEditando(null); setAviso(msg); await cargar(); }} />
      ) : (
        <button onClick={() => { if (sinMigracion) { setError(AVISO_MIGRACION_173); return; } setEditando("nueva"); setAviso(null); setError(null); }} className="g-btn g-btn-secondary w-full">＋ Otra factura</button>
      )}
      {aviso && <div role="status" className="text-[13px] mt-2">✅ {aviso}</div>}
      {error && <div role="alert" className="text-[13px] text-gypi-red mt-2">{error}</div>}
    </div>
  );
}

const AVISO_MIGRACION_125 = "Para pedir cotizaciones falta correr la migración 125 en Supabase.";
const formCotizacion = (c) => ({ total: numTexto(c.total), plazo: c.plazo_dias === null || c.plazo_dias === undefined ? "" : String(c.plazo_dias), nota: c.nota || "" });

/**
 * Orden "A cotizar" (125): se elige a qué proveedores pedirle precio, a cada
 * uno se le manda el pedido de cotización (PDF, WhatsApp o email, sin
 * precios), se anota lo que contestó (total sin IVA, plazo y nota) y al
 * elegir al ganador la orden pasa a ser suya.
 */
function CotizacionesOrden({ oc, ocVista, items, empresa, onCambio }) {
  const [cotizaciones, setCotizaciones] = useState(null);
  const [proveedores, setProveedores] = useState([]);
  const [forms, setForms] = useState({});
  const [elegido, setElegido] = useState("");
  const [alta, setAlta] = useState(false);
  const [faltaMigracion, setFaltaMigracion] = useState(false);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const nombreEmpresa = empresa?.nombre || empresa?.nombre_corto || "";

  const cargar = useCallback(async () => {
    try {
      const [cots, provs] = await Promise.all([
        sb.get(`ordenes_compra_cotizaciones?orden_id=eq.${oc.id}&order=id.asc`).catch((e) => {
          if (faltaTabla(e, "ordenes_compra_cotizaciones")) { setFaltaMigracion(true); return []; }
          throw e;
        }),
        sbGetAll("proveedores?activo=eq.true&select=id,nombre,contacto,whatsapp,email,cuit,condicion_pago&order=nombre.asc", { maxFilas: 5000 }).then((r) => r.data || []),
      ]);
      setCotizaciones(cots || []);
      setProveedores(provs);
      setForms(Object.fromEntries((cots || []).map((c) => [c.id, formCotizacion(c)])));
    } catch {
      setCotizaciones([]);
      setError("No se pudieron leer las cotizaciones");
    }
  }, [oc.id]);
  useEffect(() => { cargar(); }, [cargar]);

  const hacer = async (body, mensaje, { recargarOrden = false } = {}) => {
    setError(null);
    setAviso(null);
    setEnviando(true);
    try {
      await postCompras(body);
      setAviso(mensaje);
      if (recargarOrden) await onCambio();
      else await cargar();
    } catch (e) {
      setError(e.message);
    }
    setEnviando(false);
  };

  const agregar = () => {
    if (!elegido) { setError("Elegí el proveedor al que le querés pedir cotización"); return; }
    setElegido("");
    hacer({ accion: "oc_cotizacion_pedir", id: oc.id, proveedores: [Number(elegido)] }, "Proveedor agregado. Mandale el pedido por WhatsApp, email o PDF.");
  };

  const guardar = (c) => {
    const f = forms[c.id];
    const total = f.total.trim() ? leerImporte(f.total) : null;
    if (f.total.trim() && total === null) { setError(`Revisá el total de ${c.proveedor_nombre}`); return; }
    const plazo = f.plazo.trim() ? Number(f.plazo.trim()) : null;
    if (f.plazo.trim() && !(Number.isInteger(plazo) && plazo >= 0 && plazo <= 3650)) { setError(`El plazo de ${c.proveedor_nombre} va en días`); return; }
    hacer({ accion: "oc_cotizacion_guardar", id: c.id, total, plazo_dias: plazo, nota: f.nota.trim() || null }, `Cotización de ${c.proveedor_nombre} guardada.`);
  };

  const pdf = (prov) => {
    setError(null);
    try {
      imprimirOrdenCompra({ empresa, oc: ocVista, items, proveedor: prov, cotizacion: true });
    } catch (e) {
      setError(e.message);
    }
  };

  const cambiar = (id, campo, valor) => setForms((f) => ({ ...f, [id]: { ...f[id], [campo]: valor } }));
  const pedidos = new Set((cotizaciones || []).map((c) => c.proveedor_id));
  const masBarata = cotizacionMasBarata(cotizaciones);

  return (
    <div className="p-3 mb-3 rounded-[10px] border border-gypi-border bg-gypi-surface">
      <div className="text-[14px] font-bold mb-1">📨 Pedir cotización</div>
      <div className="text-[13px] text-gypi-dim mb-2">
        Agregá los proveedores a los que les vas a pedir precio y mandale a cada uno el pedido (sale sin precios).
        Cuando contesten, anotá el total y el plazo, y elegí con quién comprás.
      </div>
      {faltaMigracion ? (
        <div role="alert" className="text-[13px] text-gypi-red">{AVISO_MIGRACION_125}</div>
      ) : cotizaciones === null ? (
        <div className="text-[14px] text-gypi-dim" role="status">Cargando…</div>
      ) : (
        <>
          <div className="flex gap-2 mb-2">
            <select aria-label="Proveedor para pedir cotización" className="g-input flex-1 min-w-0" value={elegido} onChange={(e) => (e.target.value === OPCION_NUEVA ? setAlta(true) : setElegido(e.target.value))}>
              <option value="">Elegí proveedor…</option>
              {proveedores.filter((p) => !pedidos.has(p.id)).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              <option value={OPCION_NUEVA}>➕ Nuevo proveedor…</option>
            </select>
            <VentanaAltaPersona abierta={alta} onCerrar={() => setAlta(false)} rol="proveedor"
              onCreada={(p) => {
                setProveedores((x) => (x.some((q) => q.id === p.proveedor_id) ? x : [...x, { id: p.proveedor_id, nombre: p.nombre }]));
                setElegido(String(p.proveedor_id));
              }} />
            <button onClick={agregar} disabled={enviando} className="g-btn g-btn-secondary">Agregar</button>
          </div>
          {!cotizaciones.length ? (
            <div className="text-[13px] text-gypi-dim">Todavía no le pediste cotización a nadie.</div>
          ) : (
            <ul aria-label="Cotizaciones" className="list-none m-0 p-0 flex flex-col gap-2">
              {cotizaciones.map((c) => {
                const prov = proveedores.find((p) => p.id === c.proveedor_id) || { id: c.proveedor_id, nombre: c.proveedor_nombre };
                const texto = textoCotizacion({ empresa: nombreEmpresa, oc: ocVista, items, proveedor: prov });
                const wa = numeroWhatsapp(prov.whatsapp);
                const f = forms[c.id] || formCotizacion(c);
                return (
                  <li key={c.id} className={`p-2 rounded-[10px] border ${c.id === masBarata ? "border-gypi-amber" : "border-gypi-border"}`}>
                    <div className="text-[14px] font-semibold">
                      {c.proveedor_nombre}
                      {c.id === masBarata && <span className="font-normal"> · 💲 Más barato</span>}
                    </div>
                    <div className="text-[12px] text-gypi-dim mb-1">
                      Pedida el {fechaCorta(c.created_at)}{c.pedida_por_nombre ? ` por ${c.pedida_por_nombre}` : ""}
                      {c.total !== null && c.total !== undefined ? ` · ${importeTexto(c.total, oc.moneda)} sin IVA` : " · Sin respuesta"}
                      {c.plazo_dias !== null && c.plazo_dias !== undefined ? ` · ${c.plazo_dias} días` : ""}
                    </div>
                    <div className="flex gap-2 flex-wrap mb-2">
                      <button onClick={() => pdf(prov)} className="g-btn g-btn-secondary flex-1">📄 PDF</button>
                      <a href={wa ? `https://wa.me/${wa}?text=${encodeURIComponent(texto)}` : `https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noopener noreferrer"
                        aria-label={`WhatsApp a ${c.proveedor_nombre}`} className="g-btn g-btn-secondary flex-1 no-underline text-center">💬 WhatsApp</a>
                      {prov.email && (
                        <a href={`mailto:${prov.email}?subject=${encodeURIComponent(`Pedido de cotización N° ${oc.numero}${nombreEmpresa ? ` · ${nombreEmpresa}` : ""}`)}&body=${encodeURIComponent(texto)}`}
                          aria-label={`Email a ${c.proveedor_nombre}`} className="g-btn g-btn-secondary flex-1 no-underline text-center">✉️ Email</a>
                      )}
                    </div>
                    <div className="flex gap-2 mb-1">
                      <input aria-label={`Total sin IVA de ${c.proveedor_nombre}`} className="g-input flex-1 min-w-0" inputMode="decimal" placeholder="Total s/IVA"
                        value={f.total} onChange={(e) => cambiar(c.id, "total", e.target.value)} />
                      <input aria-label={`Plazo en días de ${c.proveedor_nombre}`} className="g-input w-[90px]" inputMode="numeric" placeholder="Días"
                        value={f.plazo} onChange={(e) => cambiar(c.id, "plazo", e.target.value)} />
                    </div>
                    <input aria-label={`Nota de ${c.proveedor_nombre}`} className="g-input w-full mb-2" maxLength={300} placeholder="Nota (ej: pago a 30 días, sin flete)"
                      value={f.nota} onChange={(e) => cambiar(c.id, "nota", e.target.value)} />
                    <div className="flex gap-2 flex-wrap">
                      <button onClick={() => guardar(c)} disabled={enviando} className="g-btn g-btn-secondary flex-1">Guardar respuesta</button>
                      <button onClick={() => hacer({ accion: "oc_adjudicar", id: c.id }, `La orden ahora es de ${c.proveedor_nombre}.`, { recargarOrden: true })} disabled={enviando}
                        className="g-btn g-btn-primary flex-1">✅ Elegir este proveedor</button>
                    </div>
                    <button onClick={() => hacer({ accion: "oc_cotizacion_quitar", id: c.id }, `${c.proveedor_nombre} quitado.`)} disabled={enviando} aria-label={`Quitar a ${c.proveedor_nombre}`}
                      className="min-h-[44px] w-full bg-transparent border-none text-[13px] font-semibold text-gypi-red cursor-pointer">Quitar</button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      {aviso && <div role="status" className="text-[13px] mt-2">✅ {aviso}</div>}
      {error && <div role="alert" className="text-[13px] text-gypi-red mt-2">{error}</div>}
    </div>
  );
}

function DetalleOrden({ oc, empresa, onVolver, onCambio, aFactura = false }) {
  const porOt = useOts();
  const [items, setItems] = useState(null);
  const [proveedor, setProveedor] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const borrador = oc.estado === "borrador";
  const aCotizar = ocACotizar(oc);
  const abierta = ESTADOS_OC_ABIERTA.includes(oc.estado);
  const cerrada = oc.estado === "cerrada_faltantes";
  const [cerrando, setCerrando] = useState(false);
  const [motivo, setMotivo] = useState("");

  const cargar = useCallback(async () => {
    try {
      const [its, provs] = await Promise.all([
        sb.get(`ordenes_compra_items?orden_id=eq.${oc.id}&order=id.asc`),
        oc.proveedor_id ? sb.get(`proveedores?id=eq.${oc.proveedor_id}&limit=1`) : Promise.resolve([]),
      ]);
      setItems(its || []);
      setProveedor(provs?.[0] || null);
      setForm({
        moneda: oc.moneda,
        fecha_prometida: oc.fecha_prometida || "",
        notas: oc.notas || "",
        renglones: Object.fromEntries((its || []).map((it) => [it.id, {
          cantidad: numTexto(it.cantidad), precio: numTexto(it.precio_unitario), obs: it.observacion || "",
          // Unidad de compra (152); la del stock es unidad_stock, o la misma si no se cambió
          unidad: it.unidad || null, factor: factorItem(it), unidad_base: it.unidad_stock || it.unidad || null,
        }])),
        quitar: new Set(),
      });
    } catch {
      setItems([]);
      setError("No se pudieron leer los renglones");
    }
  }, [oc]);
  useEffect(() => { cargar(); }, [cargar]);

  // Los renglones como quedarían con lo que se está editando (para el total, el PDF y el texto)
  const vista = useMemo(() => (items || [])
    .filter((it) => !form?.quitar.has(it.id))
    .map((it) => {
      const r = form?.renglones[it.id];
      if (!r) return it;
      const cantidad = leerCantidadMovimiento(r.cantidad) ?? it.cantidad;
      const precio = r.precio.trim() ? leerImporte(r.precio) : null;
      return {
        ...it, cantidad, precio_unitario: r.precio.trim() ? precio ?? it.precio_unitario : null, observacion: r.obs.trim() || null,
        unidad: r.unidad, factor: r.factor, unidad_stock: r.factor !== 1 || r.unidad !== r.unidad_base ? r.unidad_base : null,
      };
    }), [items, form]);
  const ocVista = form ? { ...oc, moneda: form.moneda, fecha_prometida: form.fecha_prometida || null, notas: form.notas.trim() || null } : oc;
  const total = totalOrden(vista);
  const subtotalRenglon = (id) => {
    const v = vista.find((x) => x.id === id);
    return v && v.precio_unitario !== null && v.precio_unitario !== undefined ? Number(v.cantidad) * Number(v.precio_unitario) : null;
  };
  const nombreEmpresa = empresa?.nombre || empresa?.nombre_corto || "";
  const texto = items ? textoOrdenCompra({ empresa: nombreEmpresa, oc: ocVista, items: vista, proveedor }) : "";
  const wa = numeroWhatsapp(proveedor?.whatsapp);

  const guardar = async ({ silencioso = false } = {}) => {
    setError(null);
    const body = { accion: "oc_guardar", id: oc.id, fecha_prometida: form.fecha_prometida || null, notas: form.notas.trim() || null };
    if (borrador) {
      const renglones = [];
      for (const it of items) {
        if (form.quitar.has(it.id)) continue;
        const r = form.renglones[it.id];
        const cantidad = leerCantidadMovimiento(r.cantidad);
        if (!cantidad) { setError(`Revisá la cantidad de ${it.descripcion}`); return false; }
        const precio = r.precio.trim() ? leerImporte(r.precio) : null;
        if (r.precio.trim() && precio === null) { setError(`Revisá el precio de ${it.descripcion}`); return false; }
        const observacion = r.obs.trim() || null;
        const cambioObs = observacion !== (it.observacion || null);
        const cambioUnidad = r.factor !== factorItem(it) || (r.unidad || null) !== (it.unidad || null);
        const unidadNueva = cambioUnidad
          ? { unidad: r.unidad, factor: r.factor, unidad_stock: r.factor !== 1 || r.unidad !== r.unidad_base ? r.unidad_base : null }
          : {};
        if (cambioObs || cambioUnidad || cantidad !== Number(it.cantidad) || precio !== (it.precio_unitario === null ? null : Number(it.precio_unitario))) {
          renglones.push({ id: it.id, cantidad, precio_unitario: precio, ...(cambioObs ? { observacion } : {}), ...unidadNueva });
        }
      }
      if (form.quitar.size >= items.length) { setError("La OC tiene que tener al menos un renglón. Si no va, anulala."); return false; }
      body.moneda = form.moneda;
      if (renglones.length) body.items = renglones;
      if (form.quitar.size) body.quitar = [...form.quitar];
    }
    setEnviando(true);
    try {
      await postCompras(body);
      if (!silencioso) setAviso("Guardado.");
      await onCambio();
      await cargar();
      setEnviando(false);
      return true;
    } catch (e) {
      setError(e.message);
      setEnviando(false);
      return false;
    }
  };

  const accion = async (nombre, mensaje) => {
    setError(null);
    setEnviando(true);
    try {
      await postCompras({ accion: nombre, id: oc.id });
      setAviso(mensaje);
      await onCambio();
    } catch (e) {
      setError(e.message);
    }
    setEnviando(false);
  };

  const cerrarConFaltantes = async () => {
    setError(null);
    if (!motivo.trim()) { setError("Escribí por qué se cierra (ej: el proveedor no tenía stock)"); return; }
    setEnviando(true);
    try {
      const r = await postCompras({ accion: "oc_cerrar_faltantes", id: oc.id, motivo: motivo.trim() });
      setCerrando(false);
      setAviso(r?.vuelven ? `Orden cerrada. ${r.vuelven === 1 ? "Un pedido volvió" : `${r.vuelven} pedidos volvieron`} a "A comprar" por lo que faltó.` : "Orden cerrada con faltantes.");
      await onCambio();
    } catch (e) {
      setError(e.message);
    }
    setEnviando(false);
  };

  const pdf = () => {
    setError(null);
    try {
      imprimirOrdenCompra({ empresa, oc: ocVista, items: vista, proveedor });
    } catch (e) {
      setError(e.message);
    }
  };

  const est = estadoOcVisible(oc);
  return (
    <div>
      <button onClick={onVolver} className="min-h-[44px] px-0 mb-1 bg-transparent border-none text-[13px] font-semibold text-gypi-amber-ink cursor-pointer">← Órdenes de compra</button>
      <div className="text-[16px] font-bold">OC N° {oc.numero} · {oc.proveedor_nombre}</div>
      <div className="text-[12px] text-gypi-dim mb-3">
        {est.icono} {est.nombre}{ocAtrasada(oc) ? " · ⚠️ Atrasada" : ""} · {oc.creada_por_nombre || "—"} · {fechaCorta(oc.created_at)}
        {proveedor?.condicion_pago ? ` · Pago: ${proveedor.condicion_pago}` : ""}
      </div>
      {cerrada && (
        <div role="note" className="p-2 mb-3 rounded-[10px] border border-gypi-border bg-gypi-surface text-[13px]">
          🔒 Cerrada con faltantes{oc.cerrada_por_nombre ? ` por ${oc.cerrada_por_nombre}` : ""}{oc.cerrada_at ? ` el ${fechaCorta(oc.cerrada_at)}` : ""}.
          {oc.cerrada_motivo ? ` Motivo: ${oc.cerrada_motivo}.` : ""} Lo que faltó no va a llegar.
        </div>
      )}

      {items === null || !form ? (
        <div className="text-[14px] text-gypi-dim" role="status">Cargando…</div>
      ) : (
        <>
          <ul aria-label="Renglones de la orden" className="list-none m-0 p-0 flex flex-col gap-1.5 mb-2">
            {items.filter((it) => !form.quitar.has(it.id)).map((it) => (
              <li key={it.id} className="p-2 rounded-[10px] border border-gypi-border bg-gypi-surface">
                <div className="text-[14px] font-semibold">{it.descripcion}{it.sku && <span className="text-gypi-dim font-normal"> · {it.sku}</span>}{it.ot && <span className="text-gypi-dim font-normal block text-[13px]" data-ot-completa>{textoOt(otCompleta(it.ot, porOt))}</span>}</div>
                {borrador ? (
                  <>
                    <div className="flex gap-2 mt-1 items-end">
                      <div className="flex-1 min-w-0">
                        <label className="g-label" htmlFor={`oc-cant-${it.id}`}>Cantidad{form.renglones[it.id].unidad ? ` (${form.renglones[it.id].unidad})` : ""}</label>
                        <input id={`oc-cant-${it.id}`} aria-label={`Cantidad de ${it.descripcion}`} className="g-input" inputMode="decimal" value={form.renglones[it.id].cantidad}
                          onChange={(e) => setForm((f) => ({ ...f, renglones: { ...f.renglones, [it.id]: { ...f.renglones[it.id], cantidad: e.target.value } } }))} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <label className="g-label" htmlFor={`oc-precio-${it.id}`}>
                          {form.renglones[it.id].factor !== 1 && form.renglones[it.id].unidad ? `Precio por ${form.renglones[it.id].unidad}` : "Precio unitario"} {form.moneda === "USD" ? "US$" : "$"} sin IVA
                        </label>
                        <input id={`oc-precio-${it.id}`} aria-label={`Precio sin IVA de ${it.descripcion}`} className="g-input" inputMode="decimal" placeholder="Por cada unidad" value={form.renglones[it.id].precio}
                          onChange={(e) => setForm((f) => ({ ...f, renglones: { ...f.renglones, [it.id]: { ...f.renglones[it.id], precio: e.target.value } } }))} />
                      </div>
                      <button onClick={() => setForm((f) => ({ ...f, quitar: new Set([...f.quitar, it.id]) }))} aria-label={`Quitar ${it.descripcion}`}
                        className="min-h-[44px] px-2 bg-transparent border-none text-[13px] font-semibold text-gypi-red cursor-pointer">Quitar</button>
                    </div>
                    {form.renglones[it.id].factor !== 1 && (
                      <div className="text-[12px] text-gypi-dim mt-1">{equivalenciaStock(leerCantidadMovimiento(form.renglones[it.id].cantidad), vista.find((v) => v.id === it.id))}</div>
                    )}
                    {subtotalRenglon(it.id) !== null && (
                      <div className="text-[12px] text-gypi-dim mt-1">Subtotal del renglón: {importeTexto(subtotalRenglon(it.id), form.moneda)} sin IVA</div>
                    )}
                    <UnidadCompra id={`oc-u-${it.id}`} descripcion={it.descripcion} unidadBase={form.renglones[it.id].unidad_base}
                      unidad={form.renglones[it.id].unidad} factor={form.renglones[it.id].factor}
                      onCambiar={({ unidad, factor }) => setForm((f) => {
                        const r = f.renglones[it.id];
                        const precioActual = r.precio.trim() ? leerImporte(r.precio) : null;
                        const { cantidad, precio } = convertirUnidad({ cantidad: leerCantidadMovimiento(r.cantidad), precio: precioActual, factor: r.factor }, factor);
                        return { ...f, renglones: { ...f.renglones, [it.id]: {
                          ...r, unidad, factor,
                          cantidad: cantidad !== null ? numTexto(cantidad) : r.cantidad, precio: precio !== null ? numTexto(precio) : r.precio,
                        } } };
                      })} />
                    <input aria-label={`Observación para el proveedor de ${it.descripcion}`} className="g-input w-full mt-1" maxLength={300} placeholder="Observación para el proveedor (opcional)"
                      value={form.renglones[it.id].obs} onChange={(e) => setForm((f) => ({ ...f, renglones: { ...f.renglones, [it.id]: { ...f.renglones[it.id], obs: e.target.value } } }))} />
                  </>
                ) : (
                  <div className="text-[13px] text-gypi-dim">
                    {Number(it.cantidad).toLocaleString("es-AR", { maximumFractionDigits: 3 })} {it.unidad || ""}
                    {factorItem(it) !== 1 ? ` (${equivalenciaStock(it.cantidad, it)})` : ""}
                    {it.precio_unitario !== null ? ` · ${importeTexto(it.precio_unitario, oc.moneda)} c/u` : ""}
                    {Number(it.cantidad_recibida) > 0 ? ` · Recibido ${Number(it.cantidad_recibida).toLocaleString("es-AR")}` : ""}
                    {cerrada && pendienteItem(it) > 0 ? ` · No llegó ${pendienteItem(it).toLocaleString("es-AR")}` : ""}
                    {it.observacion && <div className="italic">Obs.: {it.observacion}</div>}
                  </div>
                )}
                <LinkProducto link={it.link} />
              </li>
            ))}
          </ul>
          <div className="text-[15px] font-bold text-right mb-3">Total sin IVA: {total !== null ? importeTexto(total, form.moneda) : "sin precios"}</div>

          {abierta && (
            <div className="p-3 mb-3 rounded-[10px] border border-gypi-border bg-gypi-surface">
              <div className="flex gap-2">
                <div className="flex-1">
                  <label className="g-label" htmlFor="oc-moneda">Moneda</label>
                  <select id="oc-moneda" className="g-input w-full mb-2" value={form.moneda} disabled={!borrador} onChange={(e) => setForm((f) => ({ ...f, moneda: e.target.value }))}>
                    {Object.values(MONEDAS).map((m) => <option key={m.id} value={m.id}>{m.id === "ARS" ? "Pesos" : "Dólares"}</option>)}
                  </select>
                </div>
                <div className="flex-1">
                  <label className="g-label" htmlFor="oc-fecha">Fecha prometida</label>
                  <input id="oc-fecha" type="date" className="g-input w-full mb-2" value={form.fecha_prometida} onChange={(e) => setForm((f) => ({ ...f, fecha_prometida: e.target.value }))} />
                </div>
              </div>
              <label className="g-label" htmlFor="oc-notas">Notas para el proveedor</label>
              <input id="oc-notas" className="g-input w-full mb-2" value={form.notas} maxLength={500} onChange={(e) => setForm((f) => ({ ...f, notas: e.target.value }))} placeholder="Ej: entregar en planta, de 8 a 16" />
              <button onClick={() => guardar()} disabled={enviando} className="g-btn g-btn-secondary w-full">Guardar cambios</button>
            </div>
          )}

          {!borrador && oc.estado !== "anulada" && items.length > 0 && <FacturaOrden key={`${oc.id}-${oc.updated_at}`} oc={oc} items={items} enfocar={aFactura} onGuardada={async () => { await onCambio(); await cargar(); }} />}
          {!borrador && oc.estado !== "anulada" && items.length > 0 && <OtrasFacturas oc={oc} items={items} />}

          {aCotizar && <CotizacionesOrden oc={oc} ocVista={ocVista} items={vista} empresa={empresa} onCambio={onCambio} />}

          {!aCotizar && (<>
          <div className="flex gap-2 flex-wrap mb-2">
            <button onClick={pdf} className="g-btn g-btn-secondary flex-1">📄 PDF</button>
            <a href={wa ? `https://wa.me/${wa}?text=${encodeURIComponent(texto)}` : `https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noopener noreferrer"
              className="g-btn g-btn-secondary flex-1 no-underline text-center">💬 WhatsApp</a>
            {proveedor?.email && (
              <a href={`mailto:${proveedor.email}?subject=${encodeURIComponent(`Orden de compra N° ${oc.numero}${nombreEmpresa ? ` · ${nombreEmpresa}` : ""}`)}&body=${encodeURIComponent(texto)}`}
                className="g-btn g-btn-secondary flex-1 no-underline text-center">✉️ Email</a>
            )}
          </div>
          <div className="text-[12px] text-gypi-dim mb-3">El PDF se guarda desde la ventana de imprimir (Guardar como PDF) y se adjunta en el WhatsApp o el mail.</div>
          </>)}

          {borrador && !aCotizar && (
            <button onClick={async () => { if (await guardar({ silencioso: true })) await accion("oc_enviar", "Marcada como enviada."); }} disabled={enviando} className="g-btn g-btn-primary w-full mb-2">📤 Marcar como enviada</button>
          )}
          {ESTADOS_OC_CERRABLE.includes(oc.estado) && !cerrando && (
            <button onClick={() => { setCerrando(true); setError(null); setAviso(null); }} disabled={enviando} className="g-btn g-btn-secondary w-full mb-2">🔒 Cerrar con faltantes</button>
          )}
          {ESTADOS_OC_CERRABLE.includes(oc.estado) && cerrando && (
            <div className="p-3 mb-3 rounded-[10px] border border-gypi-border bg-gypi-surface">
              <div className="text-[14px] font-semibold mb-1">Cerrar con faltantes</div>
              <div className="text-[13px] text-gypi-dim mb-1">Esto no va a llegar. Lo que era de un pedido vuelve a &quot;A comprar&quot; para pedírselo a otro proveedor.</div>
              <ul aria-label="Lo que no llegó" className="m-0 mb-2 pl-5 text-[13px]">
                {items.filter((it) => pendienteItem(it) > 0).map((it) => (
                  <li key={it.id}>{it.descripcion}: faltan {pendienteItem(it).toLocaleString("es-AR", { maximumFractionDigits: 3 })} {it.unidad || ""}</li>
                ))}
              </ul>
              <label className="g-label" htmlFor="oc-motivo-cierre">Motivo</label>
              <input id="oc-motivo-cierre" className="g-input w-full mb-2" maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej: el proveedor no tenía stock" />
              <div className="flex gap-2">
                <button onClick={() => setCerrando(false)} disabled={enviando} className="g-btn g-btn-secondary flex-1">Cancelar</button>
                <button onClick={cerrarConFaltantes} disabled={enviando} className="g-btn g-btn-primary flex-1">{enviando ? "Cerrando…" : "Cerrar orden"}</button>
              </div>
            </div>
          )}
          {["borrador", "enviada"].includes(oc.estado) && (
            <button onClick={() => accion("oc_anular", "Orden anulada. Sus pedidos volvieron a pendientes.")} disabled={enviando}
              className="min-h-[44px] w-full bg-transparent border-none text-[13px] font-semibold text-gypi-red cursor-pointer">Anular orden de compra</button>
          )}
        </>
      )}
      {aviso && <div role="status" className="text-[13px] mt-2">✅ {aviso}</div>}
      {error && <div role="alert" className="text-[13px] text-gypi-red mt-2">{error}</div>}
    </div>
  );
}

/**
 * ✏ Corregir la factura de una orden de compra desde cualquier movimiento de
 * Finanzas (06/12, pedido de Tadeo: que no haga falta ir hasta Compras).
 * ocId = la OC (factura_oc); facturaId = otra factura de la OC (factura_oc_otra).
 */
export function CorregirFacturaOc({ ocId = null, facturaId = null, onCerrar, onHecho }) {
  const [oc, setOc] = useState(null);
  const [error, setError] = useState(null);
  const leer = useCallback(async () => {
    try {
      let id = Number(ocId) || null;
      if (!id && facturaId) {
        const [f] = (await sb.get(`ordenes_compra_facturas?id=eq.${Number(facturaId)}&select=orden_id&limit=1`)) || [];
        id = Number(f?.orden_id) || null;
      }
      const [o] = id ? (await sb.get(`ordenes_compra?id=eq.${id}&limit=1`)) || [] : [];
      if (!o) throw new Error("No encontré la orden de compra de esta factura");
      setOc(o);
    } catch (e) {
      setError(e.message);
    }
  }, [ocId, facturaId]);
  useEffect(() => { leer(); }, [leer]);
  return (
    <Modal open onClose={onCerrar} title={oc ? `OC N° ${oc.numero} · ${oc.proveedor_nombre}` : "Orden de compra"} maxWidth={980}>
      {error ? <p role="alert" className="m-0 text-[14px] text-gypi-red">⚠ {error}</p>
        : !oc ? <div className="flex justify-center py-6" role="status">Cargando…</div>
        : <DetalleOrden key={`${oc.id}-${oc.updated_at}`} oc={oc} aFactura={Boolean(ocId)} onVolver={onCerrar} onCambio={async () => { await leer(); onHecho?.(); }} />}
    </Modal>
  );
}

export default function OrdenesCompra({ empresaId, empresa = null, abrirId = null, filtroInicial = "abiertas", aFactura = false }) {
  const [ordenes, setOrdenes] = useState(null);
  const [faltaMigracion, setFaltaMigracion] = useState(false);
  const [filtro, setFiltro] = useState(filtroInicial);
  const [abierta, setAbierta] = useState(abrirId);

  const cargar = useCallback(async () => {
    if (!empresaId) return;
    try {
      const rows = await sb.get("ordenes_compra?order=numero.desc&limit=300");
      setOrdenes(rows || []);
      setFaltaMigracion(false);
    } catch (e) {
      setOrdenes([]);
      if (String(e?.message).includes("ordenes_compra")) setFaltaMigracion(true);
    }
  }, [empresaId]);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { if (abrirId) setAbierta(abrirId); }, [abrirId]);

  const visibles = useMemo(() => (ordenes || []).filter((o) => {
    if (filtro === "abiertas") return ESTADOS_OC_ABIERTA.includes(o.estado);
    if (filtro === "atrasadas") return ocAtrasada(o);
    if (filtro === "a_cotizar") return ocACotizar(o);
    if (filtro === "sin_factura") return faltaFacturaOc(o);
    return !filtro || o.estado === filtro;
  }), [ordenes, filtro]);
  const actual = (ordenes || []).find((o) => o.id === abierta);

  if (actual) return <DetalleOrden key={actual.id} oc={actual} empresa={empresa} aFactura={aFactura && actual.id === abrirId} onVolver={() => setAbierta(null)} onCambio={cargar} />;

  return (
    <div>
      {faltaMigracion && <div role="alert" className="p-3 mb-3 rounded-[10px] bg-gypi-red/10 text-gypi-red text-[14px]">{AVISO_MIGRACION_114}</div>}
      <select aria-label="Qué órdenes ver" className="g-input w-full mb-2" value={filtro} onChange={(e) => setFiltro(e.target.value)}>
        <option value="abiertas">Abiertas</option>
        <option value="atrasadas">⚠️ Atrasadas</option>
        <option value="a_cotizar">📨 A cotizar</option>
        <option value="sin_factura">🧾 Recibidas sin factura</option>
        {Object.values(ESTADOS_OC).map((s) => <option key={s.id} value={s.id}>{s.icono} {s.nombre}</option>)}
        <option value="">Todas</option>
      </select>
      {ordenes === null ? (
        <div className="text-[14px] text-gypi-dim" role="status">Cargando órdenes…</div>
      ) : !visibles.length ? (
        <div className="text-[14px] text-gypi-dim">{ordenes.length ? "No hay órdenes con ese filtro." : "Todavía no hay órdenes de compra. Se arman desde A comprar."}</div>
      ) : (
        <ul aria-label="Órdenes de compra" className="list-none m-0 p-0 lista-ancha flex flex-col gap-1.5">
          {visibles.map((o) => {
            const est = estadoOcVisible(o);
            return (
              <li key={o.id}>
                <button onClick={() => setAbierta(o.id)} className={`w-full text-left p-2 rounded-[10px] border bg-gypi-surface cursor-pointer font-body text-gypi-text ${ocAtrasada(o) ? "border-gypi-red" : "border-gypi-border"} ${o.estado === "anulada" ? "opacity-60" : ""}`}>
                  <div className="text-[14px] font-semibold">OC N° {o.numero} · {o.proveedor_nombre}</div>
                  <div className="text-[12px] text-gypi-dim">
                    {est.icono} {est.nombre}{ocAtrasada(o) ? " · ⚠️ Atrasada" : ""}{faltaFacturaOc(o) ? " · 🧾 Falta la factura" : ""} · {fechaCorta(o.created_at)}
                    {o.fecha_prometida ? ` · Entrega ${fechaCorta(o.fecha_prometida)}` : ""}{o.moneda === "USD" ? " · Dólares" : ""}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
