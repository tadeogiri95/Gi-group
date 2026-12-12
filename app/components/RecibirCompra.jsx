'use client';
// app/components/RecibirCompra.jsx — Inventario → Compras → Recibir (Compras,
// parte 22; ítem 41). Cuando llega el material, el jefe de taller o
// Administración abre la orden de compra, pone cuánto llegó de cada renglón y
// el N° de remito (y si quiere una foto del remito). Cada renglón de un
// artículo de la planilla entra solo como ingreso de stock. Administración
// puede anular una recepción mal cargada. Un renglón comprado en otra unidad
// (cajas, rollos; 152) se recibe en esa unidad y entra al stock convertido.
import { useCallback, useEffect, useMemo, useState } from "react";
import { sb, apiFetch } from "../lib/supabase";
import { fotoBase64, subirImagen } from "../lib/foto";
import { leerCantidadMovimiento } from "../lib/movimientosStock";
import { ESTADOS_OC, ESTADOS_OC_RECIBIBLE, equivalenciaStock, factorItem, ocACotizar, ocAtrasada, pendienteItem } from "../lib/ordenesCompra";
import { faltaTabla } from "../lib/compras";
import { useOts } from "../hooks/useOts";
import { otCompleta, textoOt } from "../lib/nombreOt";
import AvisoFacturaRepetida from "./AvisoFacturaRepetida";
import { conOpId, olvidarOp } from "../lib/operacionUnica";

const numTexto = (n) => (n === null || n === undefined ? "" : String(n).replace(".", ","));
const cantTexto = (n) => Number(n).toLocaleString("es-AR", { maximumFractionDigits: 3 });
const fechaCorta = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "");
export const AVISO_MIGRACION_115 = "Para recibir con remito falta correr la migración 115 en Supabase.";

async function postCompras(body) {
  const res = await apiFetch("/api/compras", { method: "POST", body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw Object.assign(new Error(data.error || "No se pudo guardar"), { repetido: !!data.repetido });
  return data;
}

function RecibirOrden({ oc, comprador, onVolver, onCambio }) {
  const porOt = useOts();
  const [items, setItems] = useState(null);
  const [recepciones, setRecepciones] = useState([]);
  const [cantidades, setCantidades] = useState({});
  const [remito, setRemito] = useState("");
  const [notas, setNotas] = useState("");
  const [foto, setFoto] = useState(null);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [repetido, setRepetido] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const recibible = ESTADOS_OC_RECIBIBLE.includes(oc.estado);

  const cargar = useCallback(async () => {
    try {
      const [its, recs] = await Promise.all([
        sb.get(`ordenes_compra_items?orden_id=eq.${oc.id}&order=id.asc`),
        sb.get(`recepciones_compra?orden_id=eq.${oc.id}&order=created_at.desc`).catch((e) => {
          if (faltaTabla(e, "recepciones_compra")) setError(AVISO_MIGRACION_115);
          return [];
        }),
      ]);
      setItems(its || []);
      setRecepciones(recs || []);
      // Arranca con todo lo que falta: lo común es que llegue completo
      setCantidades(Object.fromEntries((its || []).map((it) => [it.id, numTexto(pendienteItem(it) || "")])));
    } catch {
      setItems([]);
      setError("No se pudieron leer los renglones");
    }
  }, [oc.id]);
  useEffect(() => { cargar(); }, [cargar]);

  const subirFoto = async (file) => {
    if (!file) return;
    setEnviando(true);
    setError(null);
    try {
      setFoto(await subirImagen(await fotoBase64(file)));
    } catch (e) {
      setError(e.message);
    }
    setEnviando(false);
  };

  const registrar = async (forzar = false) => {
    setError(null);
    setAviso(null);
    setRepetido(null);
    if (!remito.trim()) { setError("Poné el N° de remito"); return; }
    const lineas = [];
    for (const it of items) {
      const t = String(cantidades[it.id] ?? "").trim();
      if (!t) continue;
      const cantidad = leerCantidadMovimiento(t);
      if (!cantidad) { setError(`Revisá la cantidad de ${it.descripcion}`); return; }
      lineas.push({ item_id: it.id, cantidad });
    }
    if (!lineas.length) { setError("Poné cuánto llegó de al menos un renglón"); return; }
    setEnviando(true);
    try {
      // D1 (auditoría 12/12): el mismo número si se vuelve a tocar sin que haya cambiado nada
      const pedido = { accion: "recepcion_crear", orden_id: oc.id, remito: remito.trim(), foto_url: foto, notas: notas.trim() || null, items: lineas };
      const data = await postCompras({ ...conOpId("recepcion-oc", pedido), ...(forzar ? { forzar: true } : {}) });
      olvidarOp("recepcion-oc");
      if (data.ya) setAviso(`Esa recepción ya estaba guardada: no se cargó de nuevo. ${data.estado === "recibida" ? "La orden está recibida completa." : "La orden está recibida en parte."}`);
      else setAviso(`Recepción guardada${data.ingresos ? ` y ${data.ingresos} ingreso${data.ingresos === 1 ? "" : "s"} de stock cargado${data.ingresos === 1 ? "" : "s"}` : ""}. ${data.estado === "recibida" ? "La orden quedó recibida completa." : "La orden quedó recibida en parte."}`);
      setRemito("");
      setNotas("");
      setFoto(null);
      await onCambio();
      await cargar();
    } catch (e) {
      if (e.repetido) setRepetido(e.message);
      else setError(e.message);
    }
    setEnviando(false);
  };

  const anular = async (r) => {
    setError(null);
    setAviso(null);
    try {
      await postCompras({ accion: "recepcion_anular", id: r.id });
      setAviso(`Recepción del remito ${r.remito} anulada, con sus ingresos de stock.`);
      await onCambio();
      await cargar();
    } catch (e) {
      setError(e.message);
    }
  };

  // Corregir una recepción (06/12): se anula y se vuelve a cargar con lo que llegó de verdad
  const [corrigiendo, setCorrigiendo] = useState(null);
  const corregida = async (data, r) => {
    setCorrigiendo(null);
    setAviso(`Recepción del remito ${r.remito} corregida${data.ingresos ? `: ${data.ingresos} ingreso${data.ingresos === 1 ? "" : "s"} de stock con las cantidades nuevas` : ""}.`);
    await onCambio();
    await cargar();
  };

  const est = ESTADOS_OC[oc.estado] || ESTADOS_OC.enviada;
  return (
    <div>
      <button onClick={onVolver} className="min-h-[44px] px-0 mb-1 bg-transparent border-none text-[13px] font-semibold text-gypi-amber-ink cursor-pointer">← Órdenes para recibir</button>
      <div className="text-[16px] font-bold">OC N° {oc.numero} · {oc.proveedor_nombre}</div>
      <div className="text-[12px] text-gypi-dim mb-3">{est.icono} {est.nombre}{oc.fecha_prometida ? ` · Entrega ${fechaCorta(oc.fecha_prometida)}` : ""}</div>

      {items === null ? (
        <div className="text-[14px] text-gypi-dim" role="status">Cargando…</div>
      ) : (
        <>
          <ul aria-label="Renglones para recibir" className="list-none m-0 p-0 flex flex-col gap-1.5 mb-3">
            {items.map((it) => {
              const falta = pendienteItem(it);
              return (
                <li key={it.id} className="p-2 rounded-[10px] border border-gypi-border bg-gypi-surface">
                  <div className="text-[14px] font-semibold">{it.descripcion}{it.ot && <span className="text-gypi-dim font-normal block text-[13px]" data-ot-completa>{textoOt(otCompleta(it.ot, porOt))}</span>}</div>
                  <div className="text-[12px] text-gypi-dim">
                    Pedido {cantTexto(it.cantidad)} {it.unidad || ""} · Llegó {cantTexto(it.cantidad_recibida || 0)}{falta > 0 ? ` · Falta ${cantTexto(falta)}` : " · ✅ Completo"}
                  </div>
                  {recibible && (
                    <div className="flex items-center gap-2 mt-1">
                      <label className="text-[13px]" htmlFor={`rec-${it.id}`}>Llegó ahora</label>
                      <input id={`rec-${it.id}`} aria-label={`Llegó ahora de ${it.descripcion}`} className="g-input w-[100px]" inputMode="decimal"
                        value={cantidades[it.id] ?? ""} onChange={(e) => setCantidades((c) => ({ ...c, [it.id]: e.target.value }))} placeholder="0" />
                      <span className="text-[13px] text-gypi-dim">{it.unidad || ""}</span>
                    </div>
                  )}
                  {factorItem(it) !== 1 && (
                    <div className="text-[12px] text-gypi-dim mt-0.5">
                      📏 {recibible && leerCantidadMovimiento(cantidades[it.id] ?? "") ? equivalenciaStock(leerCantidadMovimiento(cantidades[it.id]), it) : equivalenciaStock(null, it)}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {recibible && (
            <div className="p-3 mb-3 rounded-[10px] border border-gypi-border bg-gypi-surface">
              <label className="g-label" htmlFor="rec-remito">N° de remito</label>
              <input id="rec-remito" className="g-input w-full mb-2" value={remito} onChange={(e) => setRemito(e.target.value)} maxLength={60} placeholder="Ej: 0004-00012345" />
              <label className="g-label" htmlFor="rec-notas">Notas (opcional)</label>
              <input id="rec-notas" className="g-input w-full mb-2" value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={300} placeholder="Ej: vino una placa golpeada" />
              {foto && <a href={foto} target="_blank" rel="noreferrer" className="text-[13px] text-gypi-cyan block mb-1.5">📷 Ver la foto del remito</a>}
              <label className="g-btn g-btn-secondary w-full text-center cursor-pointer block mb-2">
                {foto ? "Cambiar la foto" : "📷 Foto del remito (opcional)"}
                <input type="file" accept="image/*" capture="environment" className="hidden" aria-label="Foto del remito" disabled={enviando} onChange={(e) => subirFoto(e.target.files?.[0])} />
              </label>
              <button onClick={() => registrar()} disabled={enviando} className="g-btn g-btn-primary w-full">{enviando ? "Guardando…" : "📦 Registrar lo que llegó"}</button>
              <AvisoFacturaRepetida mensaje={repetido} enviando={enviando} titulo="⚠ Esta entrega ya parece cargada"
                textoIgual="Es otra entrega: recibirla igual" onCargarIgual={() => registrar(true)}
                onRevisar={() => { setRepetido(null); document.getElementById("rec-remito")?.focus(); }} />
            </div>
          )}

          {recepciones.length > 0 && (
            <>
              <div className="text-[14px] font-bold mb-1">Recepciones</div>
              <ul aria-label="Recepciones" className="list-none m-0 p-0 flex flex-col gap-1.5">
                {recepciones.map((r) => (
                  <li key={r.id} className={`flex items-center gap-2 p-2 rounded-[10px] border border-gypi-border bg-gypi-surface ${r.anulada ? "opacity-60" : ""}`}>
                    <div className="flex-1 min-w-0">
                      <div className={`text-[14px] font-semibold ${r.anulada ? "line-through" : ""}`}>Remito {r.remito}</div>
                      <div className="text-[12px] text-gypi-dim">
                        {r.empleado_nombre || "—"} · {fechaCorta(r.created_at)}{r.notas ? ` · ${r.notas}` : ""}{r.anulada ? " · Anulada" : ""}
                        {r.foto_url && <> · <a href={r.foto_url} target="_blank" rel="noreferrer" className="text-gypi-cyan">foto</a></>}
                      </div>
                    </div>
                    {comprador && !r.anulada && (
                      <button onClick={() => setCorrigiendo(corrigiendo?.id === r.id ? null : r)} aria-label={`Corregir recepción del remito ${r.remito}`}
                        className="min-h-[44px] px-2 bg-transparent border-none text-[13px] font-semibold text-gypi-cyan cursor-pointer">✏ Corregir</button>
                    )}
                    {comprador && !r.anulada && (
                      <button onClick={() => anular(r)} aria-label={`Anular recepción del remito ${r.remito}`}
                        className="min-h-[44px] px-2 bg-transparent border-none text-[13px] font-semibold text-gypi-red cursor-pointer">Anular</button>
                    )}
                  </li>
                ))}
              </ul>
              {corrigiendo && (
                <CorregirRecepcion recepcion={corrigiendo} items={items} onCancelar={() => setCorrigiendo(null)}
                  onHecho={(data) => corregida(data, corrigiendo)} />
              )}
            </>
          )}
        </>
      )}
      {aviso && <div role="status" className="text-[13px] mt-2">✅ {aviso}</div>}
      {error && <div role="alert" className="text-[13px] text-gypi-red mt-2">{error}</div>}
    </div>
  );
}

/** Corregir lo que se cargó en una recepción: cantidades, remito y notas. */
export function CorregirRecepcion({ recepcion, items, onCancelar, onHecho }) {
  const [cantidades, setCantidades] = useState(null);
  const [remito, setRemito] = useState(recepcion.remito || "");
  const [notas, setNotas] = useState(recepcion.notas || "");
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    let vivo = true;
    sb.get(`recepciones_compra_items?recepcion_id=eq.${recepcion.id}&select=item_id,cantidad`)
      .then((ls) => {
        if (!vivo) return;
        const por = {};
        for (const l of ls || []) por[l.item_id] = (por[l.item_id] || 0) + Number(l.cantidad);
        setCantidades(Object.fromEntries(items.map((it) => [it.id, por[it.id] ? numTexto(por[it.id]) : ""])));
      })
      .catch(() => { if (vivo) { setCantidades({}); setError("No se pudo leer lo que se cargó en esa recepción"); } });
    return () => { vivo = false; };
  }, [recepcion.id, items]);

  const guardar = async () => {
    setError(null);
    if (!remito.trim()) { setError("Poné el N° de remito"); return; }
    const lineas = [];
    for (const it of items) {
      const t = String(cantidades?.[it.id] ?? "").trim();
      if (!t) continue;
      const cantidad = leerCantidadMovimiento(t);
      if (!cantidad) { setError(`Revisá la cantidad de ${it.descripcion}`); return; }
      lineas.push({ item_id: it.id, cantidad });
    }
    if (!lineas.length) { setError("Poné cuánto llegó de al menos un renglón (si no llegó nada, usá Anular)"); return; }
    setEnviando(true);
    try {
      onHecho(await postCompras({ accion: "recepcion_corregir", id: recepcion.id, remito: remito.trim(), notas: notas.trim() || null, items: lineas }));
    } catch (e) {
      setError(e.message);
    }
    setEnviando(false);
  };

  return (
    <div className="p-3 mt-2 rounded-[10px] border border-gypi-cyan bg-gypi-surface" role="group" aria-label={`Corregir recepción del remito ${recepcion.remito}`}>
      <div className="text-[14px] font-bold mb-1">✏ Corregir la recepción del remito {recepcion.remito}</div>
      <div className="text-[12px] text-gypi-dim mb-2">Poné lo que llegó de verdad en esa entrega. Gypi anula la recepción vieja con sus ingresos de stock y la vuelve a cargar con estas cantidades.</div>
      {cantidades === null ? (
        <div className="text-[13px] text-gypi-dim" role="status">Cargando…</div>
      ) : (
        <>
          {items.map((it) => (
            <div key={it.id} className="flex items-center gap-2 mb-1.5">
              <label className="text-[13px] flex-1 min-w-0" htmlFor={`corr-${it.id}`}>{it.descripcion}</label>
              <input id={`corr-${it.id}`} className="g-input w-[100px]" inputMode="decimal" placeholder="0"
                value={cantidades[it.id] ?? ""} onChange={(e) => setCantidades((c) => ({ ...c, [it.id]: e.target.value }))} />
              <span className="text-[13px] text-gypi-dim w-10">{it.unidad || ""}</span>
            </div>
          ))}
          <label className="g-label" htmlFor="corr-remito">N° de remito</label>
          <input id="corr-remito" className="g-input w-full mb-2" value={remito} onChange={(e) => setRemito(e.target.value)} maxLength={60} />
          <label className="g-label" htmlFor="corr-notas">Notas (opcional)</label>
          <input id="corr-notas" className="g-input w-full mb-2" value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={300} />
          {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
          <div className="flex gap-2">
            <button type="button" onClick={onCancelar} className="g-btn flex-1">Cancelar</button>
            <button type="button" onClick={guardar} disabled={enviando} className="g-btn g-btn-primary flex-1">{enviando ? "Guardando…" : "Guardar corrección"}</button>
          </div>
        </>
      )}
    </div>
  );
}

export default function RecibirCompra({ empresaId, comprador = false }) {
  const [ordenes, setOrdenes] = useState(null);
  const [falta, setFalta] = useState(false);
  const [texto, setTexto] = useState("");
  const [abierta, setAbierta] = useState(null);

  const cargar = useCallback(async () => {
    if (!empresaId) return;
    try {
      const rows = await sb.get(`ordenes_compra?estado=in.(${ESTADOS_OC_RECIBIBLE.join(",")})&order=numero.desc&limit=300`);
      // Una orden "A cotizar" todavía no tiene a quién comprarle: no se recibe (125)
      setOrdenes((rows || []).filter((o) => !ocACotizar(o)));
      setFalta(false);
    } catch (e) {
      setOrdenes([]);
      if (faltaTabla(e, "ordenes_compra")) setFalta(true);
    }
  }, [empresaId]);
  useEffect(() => { cargar(); }, [cargar]);

  const visibles = useMemo(() => {
    const t = texto.trim().toLowerCase();
    return (ordenes || []).filter((o) => !t || String(o.proveedor_nombre).toLowerCase().includes(t) || String(o.numero) === t.replace(/\D/g, ""));
  }, [ordenes, texto]);
  const actual = (ordenes || []).find((o) => o.id === abierta);

  if (actual) return <RecibirOrden key={actual.id} oc={actual} comprador={comprador} onVolver={() => setAbierta(null)} onCambio={cargar} />;

  return (
    <div>
      {falta && <div role="alert" className="p-3 mb-3 rounded-[10px] bg-gypi-red/10 text-gypi-red text-[14px]">Para las órdenes de compra falta correr la migración 114 en Supabase.</div>}
      <div className="text-[13px] text-gypi-dim mb-2">Cuando llega material, abrí su orden de compra y anotá lo que vino con el N° de remito. Lo que es del stock entra solo.</div>
      <input aria-label="Buscar orden para recibir" className="g-input w-full mb-2" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar proveedor o N° de OC" />
      {ordenes === null ? (
        <div className="text-[14px] text-gypi-dim" role="status">Cargando órdenes…</div>
      ) : !visibles.length ? (
        <div className="text-[14px] text-gypi-dim">{ordenes.length ? "No hay órdenes con esa búsqueda." : "No hay órdenes de compra esperando material."}</div>
      ) : (
        <ul aria-label="Órdenes para recibir" className="list-none m-0 p-0 lista-ancha flex flex-col gap-1.5">
          {visibles.map((o) => {
            const est = ESTADOS_OC[o.estado] || ESTADOS_OC.enviada;
            return (
              <li key={o.id}>
                <button onClick={() => setAbierta(o.id)} className={`w-full text-left p-2 rounded-[10px] border bg-gypi-surface cursor-pointer font-body text-gypi-text ${ocAtrasada(o) ? "border-gypi-red" : "border-gypi-border"}`}>
                  <div className="text-[14px] font-semibold">OC N° {o.numero} · {o.proveedor_nombre}</div>
                  <div className="text-[12px] text-gypi-dim">{est.icono} {est.nombre}{ocAtrasada(o) ? " · ⚠️ Atrasada" : ""}{o.fecha_prometida ? ` · Entrega ${fechaCorta(o.fecha_prometida)}` : ""}</div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
