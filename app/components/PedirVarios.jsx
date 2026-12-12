'use client';
// app/components/PedirVarios.jsx — Pedir compras más rápido (auditoría 04/12,
// D1; menú C1 y C2 del 03/12):
//   🛒 Carrito: se buscan y suman varios artículos (con su foto si la tiene),
//      cada uno con su cantidad, y se piden todos juntos con la misma OT,
//      fecha y observación.
//   📦 Lo que falta para una OT: se elige la OT y Gypi arma la lista con lo
//      que pide la planilla, menos lo retirado y lo ya pedido, sin pasarse de
//      lo que no alcanza el stock. Se tilda, se corrige y se pide.
//   🛒 Pedir desde donde se ve el faltante (D2): PedirLista, para un artículo
//      (ficha, rótulo escaneado, lista de Stock) o varios (Resumen de
//      materiales del Tablero), descontando lo que ya está pedido.
// Todos mandan pedidos_crear (un pedido por artículo), como Pegar desde la planilla.
import { useEffect, useState } from "react";
import { sb, sbGetAll, apiFetch } from "../lib/supabase";
import { leerCantidadMovimiento } from "../lib/movimientosStock";
import { agregarAlCarrito, armarParaPedir, faltanteDeOt, motivoSinSugerido } from "../lib/carritoCompras";
import { useOts } from "../hooks/useOts";
import { enfocarLuego } from "../hooks/useTecladoLista";
import BuscadorArticulo from "./ui/BuscadorArticulo";
import { otCompleta, textoOt } from "../lib/nombreOt";
import { conOpId, olvidarOp } from "../lib/operacionUnica";

const numTexto = (n) => String(Number(n) || 0).replace(".", ",");
const LOTE = 80;

/** Manda los renglones como pedidos (uno por artículo). Devuelve cuántos creó. */
async function enviarPedidos(items, comun) {
  const res = await apiFetch("/api/compras", {
    method: "POST",
    // D2 (auditoría 12/12): el mismo número si se reintenta la misma tanda
    body: JSON.stringify(conOpId("pedidos-varios", {
      accion: "pedidos_crear",
      items: items.map((a) => ({ sku: a.sku, cantidad: a.cantidad })),
      ot: comun.ot.trim() || null,
      para_fecha: comun.para_fecha || null,
      notas: comun.notas.trim() || null,
    })),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || "No se pudieron guardar los pedidos");
  olvidarOp("pedidos-varios");
  return data.creados || items.length;
}

function Foto({ url, nombre }) {
  if (!url) return <span aria-hidden="true" className="w-10 h-10 shrink-0 rounded-md bg-gypi-surf-hi flex items-center justify-center text-[16px]">📦</span>;
  return <img src={url} alt={`Foto de ${nombre}`} className="w-10 h-10 shrink-0 rounded-md object-cover border border-gypi-border" />;
}

/** OT, fecha y observación comunes a todos los renglones. */
function DatosComunes({ comun, setComun, ots, prefijo, conOt = true }) {
  const porOt = useOts();
  const cambiar = (campo) => (e) => setComun((c) => ({ ...c, [campo]: e.target.value }));
  return (
    <>
      <div className="flex gap-2">
        {conOt && (
          <div className="flex-1">
            <label className="g-label" htmlFor={`${prefijo}-ot`}>OT (opcional)</label>
            <input id={`${prefijo}-ot`} className="g-input w-full mb-2" list={`${prefijo}-ots`} value={comun.ot} onChange={cambiar("ot")} maxLength={40} placeholder="Ej: M-7495" />
            <datalist id={`${prefijo}-ots`}>{ots.map((o) => <option key={o} value={o} label={textoOt(otCompleta(o, porOt))} />)}</datalist>
          </div>
        )}
        <div className="flex-1">
          <label className="g-label" htmlFor={`${prefijo}-fecha`}>Para cuándo</label>
          <input id={`${prefijo}-fecha`} type="date" className="g-input w-full mb-2" value={comun.para_fecha} onChange={cambiar("para_fecha")} />
        </div>
      </div>
      <label className="g-label" htmlFor={`${prefijo}-notas`}>Observación para el proveedor (opcional, para todos)</label>
      <input id={`${prefijo}-notas`} className="g-input w-full mb-3" value={comun.notas} onChange={cambiar("notas")} maxLength={300} placeholder="Medida, color, marca…" />
    </>
  );
}

function Hecho({ cuantos, onCancelar, onOtro, otroTexto }) {
  return (
    <div className="p-3 mb-3 rounded-[10px] border border-gypi-border bg-gypi-surface">
      <div role="status" className="text-[14px] font-semibold mb-3">✅ {cuantos === 1 ? "Cargué 1 pedido" : `Cargué ${cuantos} pedidos`}. Administración los ve en Compras.</div>
      <div className="flex gap-2">
        <button onClick={onCancelar} className="g-btn g-btn-secondary flex-1">Listo</button>
        {onOtro && <button onClick={onOtro} className="g-btn g-btn-primary flex-1">{otroTexto}</button>}
      </div>
    </div>
  );
}

/** 🛒 Varios artículos en una pantalla. */
export function CarritoPedido({ articulos, ots, onListo, onCancelar, onAlgoQueNoEsta }) {
  const [carrito, setCarrito] = useState([]);
  const [texto, setTexto] = useState("");
  const [comun, setComun] = useState({ ot: "", para_fecha: "", notas: "" });
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [hecho, setHecho] = useState(null);

  const listos = carrito.map((a) => ({ ...a, cantidad: leerCantidadMovimiento(a.texto) }));
  const malCantidad = listos.filter((a) => !a.cantidad);
  const sumar = (a) => {
    setCarrito((c) => agregarAlCarrito(c, a));
    setTexto("");
    // K1: el cursor va a la cantidad de ESE artículo
    enfocarLuego(`[data-cantidad="${String(a.sku).replace(/["\\]/g, "")}"]`);
  };

  const pedir = async () => {
    if (!listos.length) { setError("Sumá al menos un material"); return; }
    if (malCantidad.length) { setError(`Poné la cantidad de ${malCantidad[0].nombre}`); return; }
    setEnviando(true);
    setError(null);
    try {
      setHecho(await enviarPedidos(listos, comun));
      onListo?.();
    } catch (e) {
      setError(e.message);
    }
    setEnviando(false);
  };

  if (hecho) return <Hecho cuantos={hecho} onCancelar={onCancelar} onOtro={() => { setHecho(null); setCarrito([]); }} otroTexto="Pedir más" />;

  return (
    <div className="p-3 mb-3 rounded-[10px] border border-gypi-border bg-gypi-surface">
      <div className="text-[15px] font-bold mb-2">🛒 Pedir material</div>
      <label className="g-label" htmlFor="carrito-buscar">Sumar material</label>
      <BuscadorArticulo id="carrito-buscar" articulos={articulos} texto={texto} onTexto={setTexto} onElegir={sumar} placeholder="Buscá por nombre o código" />
      {texto.trim() && onAlgoQueNoEsta && (
        <button type="button" onClick={() => onAlgoQueNoEsta(texto.trim())} className="min-h-[44px] mb-2 px-0 bg-transparent border-none text-[13px] font-semibold text-gypi-amber-ink cursor-pointer">
          ✏️ No está en la lista: pedir “{texto.trim()}” escrito a mano
        </button>
      )}

      {carrito.length > 0 ? (
        <ul aria-label="Materiales a pedir" className="list-none p-0 m-0 mb-2 flex flex-col gap-1">
          {carrito.map((a, i) => (
            <li key={a.sku} className="flex items-center gap-2 bg-gypi-bg rounded-lg px-2 py-1 border border-gypi-border">
              <Foto url={a.foto_url} nombre={a.nombre} />
              <div className="flex-1 min-w-0 text-[13px]">
                <div className="font-semibold truncate">{a.nombre}</div>
                <div className="text-gypi-dim truncate">{a.sku}{a.unidad ? ` · ${a.unidad}` : ""}</div>
              </div>
              <div className="w-[90px] shrink-0">
                <input aria-label={`Cantidad de ${a.nombre}`} data-cantidad={a.sku} className="g-input text-right" inputMode="decimal" value={a.texto} placeholder="Cant."
                  onChange={(e) => setCarrito((l) => l.map((x, j) => (j === i ? { ...x, texto: e.target.value } : x)))}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); enfocarLuego("#carrito-buscar"); } }} />
              </div>
              <button onClick={() => setCarrito((l) => l.filter((_, j) => j !== i))} aria-label={`Quitar ${a.nombre}`}
                className="min-h-[44px] px-1 bg-transparent border-none text-[13px] font-semibold text-gypi-red cursor-pointer">Quitar</button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="text-[13px] text-gypi-dim mb-2">Buscá y tocá cada material: se suman a la lista y al final se piden todos juntos.</div>
      )}

      <DatosComunes comun={comun} setComun={setComun} ots={ots} prefijo="carrito" />
      {onAlgoQueNoEsta && !texto.trim() && (
        <button type="button" onClick={() => onAlgoQueNoEsta("")} className="min-h-[44px] mb-2 px-0 bg-transparent border-none text-[13px] font-semibold text-gypi-amber-ink cursor-pointer">
          ✏️ Pedir uno solo, escrito a mano o con el link del producto
        </button>
      )}
      {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
      <div className="flex gap-2">
        <button onClick={onCancelar} className="g-btn g-btn-secondary flex-1">Cancelar</button>
        <button onClick={pedir} disabled={enviando || !carrito.length} className="g-btn g-btn-primary flex-1">
          {enviando ? "Guardando…" : listos.length === 1 ? "Pedir 1 material" : `Pedir ${listos.length} materiales`}
        </button>
      </div>
    </div>
  );
}

/** Lee lo que hace falta para calcular el faltante de una OT. */
async function leerFaltante(ot) {
  const q = encodeURIComponent(ot);
  const [nec, mov, ped] = await Promise.all([
    sbGetAll(`necesidades_stock?ot=eq.${q}&select=sku,nombre,cantidad,obra_terminada&order=sku.asc`, { maxFilas: 5000 }).then((r) => r.data || []),
    sbGetAll(`movimientos_stock?ot=eq.${q}&anulado=eq.false&tipo=in.(consumo,devolucion)&select=sku,cantidad,tipo&order=id.asc`, { maxFilas: 20000 }).then((r) => r.data || []).catch(() => []),
    sbGetAll(`pedidos_compra?ot=eq.${q}&estado=in.(pendiente,en_oc)&select=sku,cantidad,estado&order=id.asc`, { maxFilas: 5000 }).then((r) => r.data || []).catch(() => []),
  ]);
  const skus = [...new Set(nec.map((n) => n.sku).filter(Boolean))];
  const articulos = [];
  for (let i = 0; i < skus.length; i += LOTE) {
    const lista = skus.slice(i, i + LOTE).map((s) => `%22${encodeURIComponent(s)}%22`).join(",");
    const cols = "sku,nombre,unidad,disponible,en_transito";
    // La foto llegó con la migración 211: sin ella, sin foto
    const filas = await sb.get(`articulos_stock?sku=in.(${lista})&select=${cols},foto_url`).catch(() => sb.get(`articulos_stock?sku=in.(${lista})&select=${cols}`).catch(() => []));
    articulos.push(...(filas || []));
  }
  return faltanteDeOt({ necesidades: nec, movimientos: mov, pedidos: ped, articulos });
}

/** 📦 Lo que falta para una OT. */
export function FaltaOt({ ots, onListo, onCancelar }) {
  const porOt = useOts();
  const [ot, setOt] = useState("");
  const [filas, setFilas] = useState(null);
  const [leyendo, setLeyendo] = useState(false);
  const [comun, setComun] = useState({ ot: "", para_fecha: "", notas: "" });
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [hecho, setHecho] = useState(null);

  const ver = async () => {
    const o = ot.trim();
    if (!/^[\w.-]{1,40}$/.test(o)) { setError("Escribí el número de OT"); return; }
    setLeyendo(true);
    setError(null);
    try {
      const r = await leerFaltante(o);
      setFilas(r.map((x) => ({ ...x, tildado: x.sugerido > 0, texto: numTexto(x.sugerido > 0 ? x.sugerido : Math.max(0, x.falta - x.pedido)) })));
      setComun((c) => ({ ...c, ot: o }));
    } catch (e) {
      setError(e.message || "No se pudo leer lo que pide la OT");
    }
    setLeyendo(false);
  };

  const elegidos = (filas || []).filter((f) => f.tildado).map((f) => ({ ...f, cantidad: leerCantidadMovimiento(f.texto) }));
  const malCantidad = elegidos.filter((f) => !f.cantidad);
  const pedir = async () => {
    if (!elegidos.length) { setError("Tildá al menos un material"); return; }
    if (malCantidad.length) { setError(`Revisá la cantidad de ${malCantidad[0].nombre}`); return; }
    setEnviando(true);
    setError(null);
    try {
      setHecho(await enviarPedidos(elegidos, comun));
      onListo?.();
    } catch (e) {
      setError(e.message);
    }
    setEnviando(false);
  };

  if (hecho) return <Hecho cuantos={hecho} onCancelar={onCancelar} onOtro={() => { setHecho(null); setFilas(null); setOt(""); }} otroTexto="Otra OT" />;
  const cambiar = (i, cambio) => setFilas((l) => l.map((x, j) => (j === i ? { ...x, ...cambio } : x)));

  return (
    <div className="p-3 mb-3 rounded-[10px] border border-gypi-border bg-gypi-surface">
      <div className="text-[15px] font-bold mb-2">📦 Lo que falta para una OT</div>
      {!filas ? (
        <>
          <div className="text-[13px] text-gypi-dim mb-2">Elegí la OT: Gypi arma la lista con lo que pide la planilla, menos lo ya retirado y lo ya pedido, sin pasarse de lo que no alcanza el stock.</div>
          <label className="g-label" htmlFor="falta-ot">OT</label>
          <input id="falta-ot" className="g-input w-full mb-2" list="falta-ots" value={ot} onChange={(e) => setOt(e.target.value)} maxLength={40} placeholder="Ej: M-7495"
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); ver(); } }} />
          <datalist id="falta-ots">{ots.map((o) => <option key={o} value={o} label={textoOt(otCompleta(o, porOt))} />)}</datalist>
          {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
          <div className="flex gap-2">
            <button onClick={onCancelar} className="g-btn g-btn-secondary flex-1">Cancelar</button>
            <button onClick={ver} disabled={leyendo || !ot.trim()} className="g-btn g-btn-primary flex-1">{leyendo ? "Buscando…" : "Ver qué falta"}</button>
          </div>
        </>
      ) : (
        <>
          <div className="text-[13px] mb-2"><b>{textoOt(otCompleta(comun.ot, porOt))}</b></div>
          {!filas.length ? (
            <div className="text-[13px] text-gypi-dim mb-2">A esta OT no le falta nada de la planilla (o la planilla todavía no tiene sus necesidades).</div>
          ) : (
            <ul aria-label="Lo que falta" className="list-none p-0 m-0 mb-2 flex flex-col gap-1">
              {filas.map((f, i) => {
                const motivo = motivoSinSugerido(f);
                return (
                  <li key={f.sku} className={`flex items-center gap-2 bg-gypi-bg rounded-lg px-2 py-1 border border-gypi-border ${f.tildado ? "" : "opacity-70"}`}>
                    <input type="checkbox" className="w-5 h-5 shrink-0" checked={f.tildado} onChange={(e) => cambiar(i, { tildado: e.target.checked })} aria-label={`Pedir ${f.nombre}`} />
                    <Foto url={f.foto_url} nombre={f.nombre} />
                    <div className="flex-1 min-w-0 text-[13px]">
                      <div className="font-semibold truncate">{f.nombre}</div>
                      <div className="text-gypi-dim">
                        Falta {numTexto(f.falta)}{f.unidad ? ` ${f.unidad}` : ""}
                        {f.pedido > 0 ? ` · pedido ${numTexto(f.pedido)}` : ""}
                        {f.enCamino > 0 ? ` · en camino ${numTexto(f.enCamino)}` : ""}
                        {motivo ? ` · ${motivo}` : ""}
                      </div>
                    </div>
                    <div className="w-[90px] shrink-0">
                      <input aria-label={`Cantidad de ${f.nombre}`} className="g-input text-right" inputMode="decimal" value={f.texto}
                        onChange={(e) => cambiar(i, { texto: e.target.value, tildado: true })} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <DatosComunes comun={comun} setComun={setComun} ots={ots} prefijo="falta" conOt={false} />
          {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
          <div className="flex gap-2">
            <button onClick={() => { setFilas(null); setError(null); }} className="g-btn g-btn-secondary flex-1">Otra OT</button>
            <button onClick={pedir} disabled={enviando || !elegidos.length} className="g-btn g-btn-primary flex-1">
              {enviando ? "Guardando…" : elegidos.length === 1 ? "Pedir 1 material" : `Pedir ${elegidos.length} materiales`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Pedidos vivos (pendientes o en OC) de esos artículos, de cualquier OT. */
async function leerPedidosVivos(skus) {
  const out = [];
  for (let i = 0; i < skus.length; i += LOTE) {
    const lista = skus.slice(i, i + LOTE).map((s) => `%22${encodeURIComponent(s)}%22`).join(",");
    const filas = await sb.get(`pedidos_compra?sku=in.(${lista})&estado=in.(pendiente,en_oc)&select=sku,cantidad,estado`).catch(() => []);
    out.push(...(filas || []));
  }
  return out;
}

/**
 * 🛒 Pedir lo que falta, desde donde se ve (D2). `renglones`: { sku, nombre,
 * unidad, falta, foto_url? }. Descuenta lo ya pedido y deja corregir.
 */
export function PedirLista({ renglones, titulo = "🛒 Pedir", ot = "", ots = [], onCancelar, onListo }) {
  const [filas, setFilas] = useState(null);
  const [comun, setComun] = useState({ ot: ot || "", para_fecha: "", notas: "" });
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [hecho, setHecho] = useState(null);
  const clave = (renglones || []).map((r) => `${r.sku}:${r.falta}`).join("|");

  useEffect(() => {
    let vivo = true;
    const lista = renglones || [];
    leerPedidosVivos([...new Set(lista.map((r) => r.sku).filter(Boolean))])
      .then((pedidos) => { if (vivo) setFilas(armarParaPedir(lista, pedidos)); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- se recalcula cuando cambian los renglones
  }, [clave]);

  const elegidos = (filas || []).filter((f) => f.tildado).map((f) => ({ ...f, cantidad: leerCantidadMovimiento(f.texto) }));
  const malCantidad = elegidos.filter((f) => !f.cantidad);
  const pedir = async () => {
    if (!elegidos.length) { setError("Tildá al menos un material"); return; }
    if (malCantidad.length) { setError(`Poné la cantidad de ${malCantidad[0].nombre}`); return; }
    setEnviando(true);
    setError(null);
    try {
      setHecho(await enviarPedidos(elegidos, comun));
      onListo?.();
    } catch (e) {
      setError(e.message);
    }
    setEnviando(false);
  };

  if (hecho) return <Hecho cuantos={hecho} onCancelar={onCancelar} />;
  const cambiar = (i, cambio) => setFilas((l) => l.map((x, j) => (j === i ? { ...x, ...cambio } : x)));
  const uno = (filas || []).length === 1;

  return (
    <div className="p-3 mb-3 rounded-[10px] border border-gypi-border bg-gypi-surface" data-pedir-lista>
      <div className="text-[15px] font-bold mb-2">{titulo}</div>
      {!filas ? (
        <div role="status" className="text-[13px] text-gypi-dim mb-2">Mirando qué ya está pedido…</div>
      ) : !filas.length ? (
        <div className="text-[13px] text-gypi-dim mb-2">No hay nada para pedir.</div>
      ) : (
        <ul aria-label="Materiales a pedir" className="list-none p-0 m-0 mb-2 flex flex-col gap-1">
          {filas.map((f, i) => (
            <li key={f.sku} className={`flex items-center gap-2 bg-gypi-bg rounded-lg px-2 py-1 border border-gypi-border ${f.tildado ? "" : "opacity-70"}`}>
              {!uno && <input type="checkbox" className="w-5 h-5 shrink-0" checked={f.tildado} onChange={(e) => cambiar(i, { tildado: e.target.checked })} aria-label={`Pedir ${f.nombre}`} />}
              <Foto url={f.foto_url} nombre={f.nombre} />
              <div className="flex-1 min-w-0 text-[13px]">
                <div className="font-semibold truncate">{f.nombre}</div>
                <div className="text-gypi-dim">
                  {f.falta > 0 ? `Falta ${numTexto(f.falta)}${f.unidad ? ` ${f.unidad}` : ""}` : f.sku}
                  {f.pedido > 0 ? ` · ya pedido ${numTexto(f.pedido)}` : ""}
                </div>
              </div>
              <div className="w-[90px] shrink-0">
                <input aria-label={`Cantidad de ${f.nombre}`} className="g-input text-right" inputMode="decimal" value={f.texto} placeholder="Cant."
                  onChange={(e) => cambiar(i, { texto: e.target.value, tildado: true })} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {uno && filas[0].pedido > 0 && (
        <div className="text-[13px] text-gypi-amber-ink mb-2">Ojo: ya hay {numTexto(filas[0].pedido)} pedido sin llegar. Pedí solo si hace falta más.</div>
      )}
      <DatosComunes comun={comun} setComun={setComun} ots={ots} prefijo="pedir-lista" />
      {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
      <div className="flex gap-2">
        <button onClick={onCancelar} className="g-btn g-btn-secondary flex-1">Cancelar</button>
        <button onClick={pedir} disabled={enviando || !filas || !elegidos.length} className="g-btn g-btn-primary flex-1">
          {enviando ? "Guardando…" : elegidos.length === 1 ? "Pedir 1 material" : `Pedir ${elegidos.length} materiales`}
        </button>
      </div>
    </div>
  );
}
