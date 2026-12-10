'use client';
// app/components/PresupuestosScreen.jsx — 🧮 Presupuestero → Presupuestar
// (pedido de Tadeo, 10/12; migración 233). Como la hoja "Computo" de los
// Excel de GI: la lista de presupuestos, ＋ Nuevo presupuesto con código
// correlativo y, adentro, los ítems con sus materiales del MRP agrupados por
// familia (cantidad × precio unitario, el precio viene solo y se puede
// cambiar). Reglas en app/lib/presupuestos.js; datos de /api/presupuestos.
// La usan la oficina (Presupuestos en el menú) y el área Diseño (botón en el
// Inicio del operario, con onCerrar).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { useEscape } from "../hooks/useEscape";
import { Modal, Spinner, Badge } from "./ui";
import { confirmar } from "./ui/Confirmador";
import { useToast } from "./ui/Toast";
import BuscadorArticulo from "./ui/BuscadorArticulo";
import { sugerirArticulos } from "../lib/stock";
import { hoyArg } from "../lib/dates";
import {
  ESTADOS, codigoPresupuesto, porFamilia, totalesItem, totalesPresupuesto, totalRenglon, itemNuevo,
  renglonDeArticulo, renglonAMano, precioCambiado, faltantes, pesos, numeroTexto, leerNumero, fechaTexto,
  buscarPresupuestos, SIN_FAMILIA,
} from "../lib/presupuestos";

async function pedir(url, opciones) {
  const r = await apiFetch(url, opciones);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "No se pudo completar");
  return d;
}
const conCuerpo = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Campo de número que acepta coma ("1,25") y avisa el valor al escribir. */
function CampoNumero({ valor, onCambio, etiqueta, className = "", placeholder = "" }) {
  const [texto, setTexto] = useState(numeroTexto(valor));
  useEffect(() => {
    // Si el valor cambió desde afuera (otro renglón, deshacer), se muestra el nuevo
    if (leerNumero(texto) !== (valor ?? null)) setTexto(numeroTexto(valor));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valor]);
  return (
    <input className={`g-input text-right ${className}`} inputMode="decimal" aria-label={etiqueta} value={texto} placeholder={placeholder}
      onChange={(e) => {
        setTexto(e.target.value);
        const n = leerNumero(e.target.value);
        onCambio(n !== null && n >= 0 ? n : null);
      }} />
  );
}

/** Un renglón de material: nombre, cantidad, precio unitario y total. */
function Renglon({ r, onCambio, onQuitar }) {
  const cambiado = precioCambiado(r);
  return (
    <li className="py-2 border-b border-gypi-border last:border-b-0">
      <div className="grid grid-cols-[1fr_44px] md:grid-cols-[1fr_100px_140px_130px_44px] gap-2 items-center">
        <div className="min-w-0">
          <div className="text-[14px] font-semibold break-words">{r.nombre}</div>
          <div className="text-[12px] text-gypi-dim">
            {r.sku ? r.sku : "Escrito a mano"}{r.unidad ? ` · ${r.unidad}` : ""}
            {r.precio_sugerido != null && ` · último precio ${pesos(r.precio_sugerido)}${r.fecha_precio ? ` (${fechaTexto(r.fecha_precio)})` : " (sin fecha)"}`}
            {r.sku && r.precio_sugerido == null && " · sin precio cargado"}
            {cambiado && <span className="text-gypi-amber-ink font-semibold"> · precio cambiado</span>}
          </div>
        </div>
        <button type="button" onClick={onQuitar} aria-label={`Quitar ${r.nombre}`}
          className="md:order-last w-11 h-11 rounded-lg bg-transparent border border-gypi-border cursor-pointer text-gypi-text">🗑</button>
        <div className="col-span-2 md:col-span-3 grid grid-cols-3 md:grid-cols-[100px_140px_130px] gap-2 items-center">
          <label className="flex flex-col text-[12px] text-gypi-dim md:contents">
            <span className="md:hidden">Cantidad</span>
            <CampoNumero valor={r.cantidad} etiqueta={`Cantidad de ${r.nombre}`} placeholder="0" onCambio={(n) => onCambio({ cantidad: n })} />
          </label>
          <label className="flex flex-col text-[12px] text-gypi-dim md:contents">
            <span className="md:hidden">Precio unit.</span>
            <CampoNumero valor={r.precio} etiqueta={`Precio unitario de ${r.nombre}`} placeholder="$" onCambio={(n) => onCambio({ precio: n })} />
          </label>
          <div className="flex flex-col text-[12px] text-gypi-dim md:block">
            <span className="md:hidden">Total</span>
            <span className="text-[14px] font-bold text-gypi-text text-right block">{pesos(totalRenglon(r))}</span>
          </div>
        </div>
      </div>
    </li>
  );
}

/** Agregar un artículo: el buscador del MRP o, si no está, escrito a mano. */
function AgregarArticulo({ articulos, familias, onAgregar }) {
  const [texto, setTexto] = useState("");
  const [aMano, setAMano] = useState(null);
  const hay = useMemo(() => sugerirArticulos(articulos, texto, 1).lista.length > 0, [articulos, texto]);
  return (
    <div className="mt-2">
      <BuscadorArticulo articulos={articulos} texto={texto} onTexto={setTexto} etiqueta="Buscar artículo para agregar"
        placeholder="＋ Agregar artículo: nombre o código" titulo="Artículos del MRP"
        onElegir={(a) => { onAgregar(renglonDeArticulo(a, a.ultimo)); setTexto(""); }} />
      {texto.trim().length >= 3 && !hay && !aMano && (
        <button type="button" className="g-btn g-btn-secondary" onClick={() => setAMano({ nombre: texto.trim(), familia: "" })}>
          ＋ Agregar «{texto.trim()}» escrito a mano
        </button>
      )}
      {aMano && (
        <div className="p-3 rounded-[10px] bg-gypi-surf-lo border border-gypi-border flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-[12px] text-gypi-dim">Nombre del artículo
            <input className="g-input" value={aMano.nombre} maxLength={200} onChange={(e) => setAMano({ ...aMano, nombre: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-gypi-dim">Familia (Placas, Herrajes, Perfiles…)
            <input className="g-input" list="familias-presupuesto" value={aMano.familia} maxLength={80} onChange={(e) => setAMano({ ...aMano, familia: e.target.value })} />
          </label>
          <datalist id="familias-presupuesto">{familias.map((f) => <option key={f} value={f} />)}</datalist>
          <div className="flex gap-2">
            <button type="button" className="g-btn g-btn-primary" disabled={!aMano.nombre.trim()}
              onClick={() => { onAgregar(renglonAMano(aMano.nombre, aMano.familia)); setAMano(null); setTexto(""); }}>Agregar</button>
            <button type="button" className="g-btn g-btn-ghost" onClick={() => setAMano(null)}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Un ítem del presupuesto ("Cocina"): nombre, cantidad, descripción y materiales por familia. */
function Item({ item, numero, articulos, familias, abierto, onAbrir, onCambio, onQuitar }) {
  const t = totalesItem(item);
  const grupos = porFamilia(item.materiales);
  const cambiarRenglon = (id, campos) => onCambio({ materiales: item.materiales.map((r) => (r.id === id ? { ...r, ...campos } : r)) });
  return (
    <section aria-label={`Ítem ${numero}: ${item.nombre || "sin nombre"}`} className="mb-3 rounded-[12px] border border-gypi-border bg-gypi-surface">
      <button type="button" onClick={onAbrir} aria-expanded={abierto}
        className="w-full min-h-[52px] flex items-center gap-2 px-3 bg-transparent border-none cursor-pointer text-left text-gypi-text font-body">
        <span aria-hidden="true">{abierto ? "▾" : "▸"}</span>
        <span className="flex-1 font-bold text-[15px]">{numero}. {item.nombre || "Ítem sin nombre"}{t.cantidad !== 1 ? ` × ${numeroTexto(t.cantidad)}` : ""}</span>
        <span className="font-bold text-[15px]">{pesos(t.total)}</span>
      </button>
      {abierto && (
        <div className="px-3 pb-3">
          <div className="grid grid-cols-[1fr_110px] gap-2">
            <label className="flex flex-col gap-1 text-[12px] text-gypi-dim">Nombre del ítem
              <input className="g-input" value={item.nombre} maxLength={120} placeholder="Cocina, Vestidor suite…" onChange={(e) => onCambio({ nombre: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-gypi-dim">Cantidad
              <CampoNumero valor={item.cantidad} etiqueta={`Cantidad del ítem ${item.nombre}`} onCambio={(n) => onCambio({ cantidad: n && n > 0 ? n : 1 })} />
            </label>
          </div>
          <label className="flex flex-col gap-1 mt-2 text-[12px] text-gypi-dim">Descripción para el cliente
            <textarea className="g-input min-h-[72px]" value={item.descripcion} maxLength={3000}
              placeholder="Muebles de cocina según diseño. Frentes en melamina…" onChange={(e) => onCambio({ descripcion: e.target.value })} />
          </label>

          <h3 className="mt-4 mb-1 text-[14px] font-bold">Materiales</h3>
          <div className="hidden md:grid grid-cols-[1fr_100px_140px_130px_44px] gap-2 text-[12px] text-gypi-dim font-semibold uppercase">
            <span>Artículo</span><span className="text-right">Cant.</span><span className="text-right">Precio unit.</span><span className="text-right">Total</span><span />
          </div>
          {!grupos.length && <p className="m-0 text-[13px] text-gypi-dim">Todavía no hay materiales: buscá el primero abajo.</p>}
          {grupos.map((g) => (
            <div key={g.familia} className="mt-2">
              <div className="flex items-center justify-between px-2 py-1 rounded-md bg-gypi-surf-hi text-[12px] font-bold uppercase">
                <span>{g.familia === SIN_FAMILIA ? "Sin familia" : g.familia}</span>
                <span>{pesos(g.total)}</span>
              </div>
              <ul className="list-none p-0 m-0">
                {g.renglones.map((r) => (
                  <Renglon key={r.id} r={r} onCambio={(c) => cambiarRenglon(r.id, c)}
                    onQuitar={() => onCambio({ materiales: item.materiales.filter((x) => x.id !== r.id) })} />
                ))}
              </ul>
            </div>
          ))}
          <AgregarArticulo articulos={articulos} familias={familias} onAgregar={(r) => onCambio({ materiales: [...item.materiales, r] })} />
          <div className="mt-3 flex items-center justify-between text-[14px]">
            <span className="text-gypi-dim">Total materiales{t.cantidad !== 1 ? ` (por unidad ${pesos(t.materiales)})` : ""}</span>
            <b>{pesos(t.total)}</b>
          </div>
          <button type="button" className="g-btn g-btn-ghost mt-2 text-gypi-red" onClick={onQuitar}>Quitar este ítem</button>
        </div>
      )}
    </section>
  );
}

/** El presupuesto abierto: datos, ítems y Guardar. */
function Editor({ id, articulos, onVolver, onSucio }) {
  const toast = useToast();
  const [original, setOriginal] = useState(null);
  const [p, setP] = useState(null);
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [abierto, setAbierto] = useState(null);
  const [nuevoItem, setNuevoItem] = useState(null);

  useEffect(() => {
    let vivo = true;
    pedir(`/api/presupuestos?id=${id}`)
      .then((d) => {
        if (!vivo) return;
        const datos = { cliente: d.presupuesto.cliente || "", fecha: d.presupuesto.fecha, items: d.presupuesto.items || [] };
        setOriginal({ ...d.presupuesto, ...datos });
        setP(datos);
        setAbierto(datos.items[0]?.id || null);
      })
      .catch((e) => vivo && setError(e.message));
    return () => { vivo = false; };
  }, [id]);

  const sucio = useMemo(() => !!(p && original) && JSON.stringify(p) !== JSON.stringify({ cliente: original.cliente, fecha: original.fecha, items: original.items }), [p, original]);
  useEffect(() => { onSucio?.(sucio); }, [sucio, onSucio]);
  // Que no se pierda lo cargado al cerrar la pestaña
  useEffect(() => {
    if (!sucio) return undefined;
    const avisar = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [sucio]);

  const familias = useMemo(() => [...new Set(articulos.map((a) => a.familia).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es")), [articulos]);
  const totales = useMemo(() => (p ? totalesPresupuesto(p) : null), [p]);
  const avisos = useMemo(() => (p ? faltantes(p) : []), [p]);

  const cambiarItem = (itemId, campos) => setP((prev) => ({ ...prev, items: prev.items.map((it) => (it.id === itemId ? { ...it, ...campos } : it)) }));
  const quitarItem = async (it) => {
    if (!(await confirmar(`¿Quitar el ítem "${it.nombre || "sin nombre"}" con sus ${it.materiales.length} artículos?`, { titulo: "Quitar ítem", boton: "Quitar", peligro: true }))) return;
    setP((prev) => ({ ...prev, items: prev.items.filter((x) => x.id !== it.id) }));
  };
  const agregarItem = () => {
    const it = itemNuevo(nuevoItem.trim());
    setP((prev) => ({ ...prev, items: [...prev.items, it] }));
    setAbierto(it.id);
    setNuevoItem(null);
  };

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    try {
      const d = await pedir("/api/presupuestos", conCuerpo("PATCH", { id, cliente: p.cliente.trim(), fecha: p.fecha, items: p.items.map((it) => ({ ...it, nombre: it.nombre.trim() })) }));
      const datos = { cliente: d.presupuesto.cliente || "", fecha: d.presupuesto.fecha, items: d.presupuesto.items || [] };
      setOriginal({ ...d.presupuesto, ...datos });
      setP(datos);
      toast.success(`${d.presupuesto.codigo} guardado`);
    } catch (e) {
      setError(e.message);
    } finally {
      setGuardando(false);
    }
  };
  const volver = async () => {
    if (sucio && !(await confirmar("Hay cambios sin guardar. ¿Salir igual y perderlos?", { titulo: "Cambios sin guardar", boton: "Salir sin guardar", peligro: true }))) return;
    onVolver();
  };

  if (error && !p) return <div className="p-4"><div role="alert" className="text-gypi-red text-[14px] mb-3">{error}</div><button className="g-btn g-btn-secondary" onClick={onVolver}>← Presupuestos</button></div>;
  if (!p) return <div className="flex-1 flex items-center justify-center py-10"><Spinner /></div>;
  const estado = ESTADOS[original.estado] || ESTADOS.borrador;

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="shrink-0 px-[18px] pt-3 pb-2 border-b border-gypi-border flex flex-wrap items-center gap-2">
        <button type="button" onClick={volver} className="basis-full md:basis-auto text-left min-h-[44px] px-1 bg-transparent border-none cursor-pointer text-[15px] font-semibold text-gypi-text">← Presupuestos</button>
        <h2 className="m-0 flex-1 whitespace-nowrap font-heading text-[19px] font-extrabold">{original.codigo}</h2>
        <Badge>{estado.texto}</Badge>
        <button type="button" className="g-btn g-btn-primary" disabled={!sucio || guardando} onClick={guardar}>
          {guardando ? "Guardando…" : sucio ? "Guardar" : "Guardado ✓"}
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-[18px] pt-3 pb-28 text-gypi-text lista-ancha w-full mx-auto">
        {error && <div role="alert" className="p-3 mb-3 rounded-[10px] bg-gypi-red/10 text-gypi-red text-[14px]">{error}</div>}
        <div className="grid grid-cols-1 md:grid-cols-[1fr_180px] gap-2 mb-3">
          <label className="flex flex-col gap-1 text-[12px] text-gypi-dim">Cliente
            <input className="g-input" value={p.cliente} maxLength={120} placeholder="Nombre del cliente" onChange={(e) => setP({ ...p, cliente: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-gypi-dim">Fecha
            <input className="g-input" type="date" value={p.fecha} onChange={(e) => e.target.value && setP({ ...p, fecha: e.target.value })} />
          </label>
        </div>

        {!p.items.length && <p className="text-[14px] text-gypi-dim">Empezá con ＋ Nuevo ítem: cada ambiente o mueble (Cocina, Vestidor suite…) es un ítem con sus materiales.</p>}
        {p.items.map((it, i) => (
          <Item key={it.id} item={it} numero={i + 1} articulos={articulos} familias={familias} abierto={abierto === it.id}
            onAbrir={() => setAbierto(abierto === it.id ? null : it.id)} onCambio={(c) => cambiarItem(it.id, c)} onQuitar={() => quitarItem(it)} />
        ))}
        <button type="button" className="g-btn g-btn-secondary w-full" onClick={() => setNuevoItem("")}>＋ Nuevo ítem</button>

        <div className="mt-4 p-3 rounded-[12px] bg-gypi-surf-lo border border-gypi-border">
          {totales.items.map((it, i) => (
            <div key={it.id} className="flex justify-between text-[13px] py-0.5"><span>{i + 1}. {it.nombre || "Ítem sin nombre"}</span><span>{pesos(it.total)}</span></div>
          ))}
          <div className="flex justify-between text-[16px] font-bold mt-1 pt-1 border-t border-gypi-border"><span>Total materiales</span><span>{pesos(totales.total)}</span></div>
          <p className="m-0 mt-1 text-[12px] text-gypi-dim">Sin mano de obra, rentabilidad ni IVA: se suman en la próxima parte del Presupuestero.</p>
        </div>
        {avisos.length > 0 && (
          <ul aria-label="Lo que falta completar" className="mt-3 pl-5 text-[13px] text-gypi-amber-ink">
            {avisos.map((a) => <li key={a}>{a}</li>)}
          </ul>
        )}
      </div>

      <Modal open={nuevoItem !== null} onClose={() => setNuevoItem(null)} title="Nuevo ítem">
        <form onSubmit={(e) => { e.preventDefault(); if (nuevoItem?.trim()) agregarItem(); }} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-[13px] text-gypi-dim">Nombre del ítem
            <input className="g-input" autoFocus value={nuevoItem || ""} maxLength={120} placeholder="Cocina, Vestidor suite, Lavadero…" onChange={(e) => setNuevoItem(e.target.value)} />
          </label>
          <button type="submit" className="g-btn g-btn-primary" disabled={!nuevoItem?.trim()}>Agregar ítem</button>
        </form>
      </Modal>
    </div>
  );
}

/** ＋ Nuevo presupuesto: código (número editable), cliente y fecha. */
function NuevoPresupuesto({ siguiente, onCreado, onClose }) {
  const [numero, setNumero] = useState(String(siguiente?.numero || 1));
  const [cliente, setCliente] = useState("");
  const [fecha, setFecha] = useState(hoyArg());
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const n = Number(numero);
  const valido = Number.isInteger(n) && n >= 1 && n <= 999999;
  const crear = async (e) => {
    e.preventDefault();
    setEnviando(true);
    setError(null);
    try {
      const d = await pedir("/api/presupuestos", conCuerpo("POST", { numero: n, cliente: cliente.trim(), fecha }));
      onCreado(d.presupuesto);
    } catch (err) {
      setError(err.message);
      setEnviando(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="Nuevo presupuesto">
      <form onSubmit={crear} className="flex flex-col gap-3">
        <div className="text-[13px] text-gypi-dim">Código: <b className="text-gypi-text text-[16px]">{valido ? codigoPresupuesto({ anio: Number(fecha.slice(0, 4)), numero: n }) : "—"}</b></div>
        <label className="flex flex-col gap-1 text-[13px] text-gypi-dim">Número (sigue solo; cambialo si hace falta)
          <input className="g-input" inputMode="numeric" value={numero} onChange={(e) => setNumero(e.target.value.replace(/\D/g, "").slice(0, 6))} />
        </label>
        <label className="flex flex-col gap-1 text-[13px] text-gypi-dim">Cliente
          <input className="g-input" autoFocus value={cliente} maxLength={120} placeholder="Nombre del cliente" onChange={(e) => setCliente(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-[13px] text-gypi-dim">Fecha
          <input className="g-input" type="date" value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} />
        </label>
        {error && <div role="alert" className="text-[13px] text-gypi-red">{error}</div>}
        <button type="submit" className="g-btn g-btn-primary" disabled={!valido || enviando}>{enviando ? "Creando…" : "Crear presupuesto"}</button>
      </form>
    </Modal>
  );
}

export default function PresupuestosScreen({ onCerrar = null }) {
  const [lista, setLista] = useState(null);
  const [siguiente, setSiguiente] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [error, setError] = useState(null);
  const [buscar, setBuscar] = useState("");
  const [nuevo, setNuevo] = useState(false);
  const [abierto, setAbierto] = useState(null);
  const [articulos, setArticulos] = useState(null);
  // ¿El presupuesto abierto tiene cambios sin guardar? (para no cerrar la ventana sin avisar)
  const sucioRef = useRef(false);
  const marcarSucio = useCallback((v) => { sucioRef.current = v; }, []);
  const cerrar = useCallback(async () => {
    if (sucioRef.current && !(await confirmar("Hay cambios sin guardar. ¿Cerrar igual y perderlos?", { titulo: "Cambios sin guardar", boton: "Cerrar sin guardar", peligro: true }))) return;
    onCerrar?.();
  }, [onCerrar]);
  useEscape(cerrar, !!onCerrar && !nuevo);

  const cargar = useCallback(async () => {
    try {
      const d = await pedir("/api/presupuestos");
      setLista(d.presupuestos || []);
      setSiguiente(d.siguiente || null);
      setAviso(d.falta_migracion ? d.aviso : null);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  // Los artículos con su último precio se bajan una vez, al abrir el primer presupuesto
  useEffect(() => {
    if (abierto === null || articulos) return;
    pedir("/api/presupuestos?articulos=1").then((d) => setArticulos(d.articulos || [])).catch((e) => setError(e.message));
  }, [abierto, articulos]);

  const visibles = useMemo(() => buscarPresupuestos(lista || [], buscar), [lista, buscar]);

  let cuerpo;
  if (abierto !== null) {
    cuerpo = articulos
      ? <Editor id={abierto} articulos={articulos} onSucio={marcarSucio} onVolver={() => { marcarSucio(false); setAbierto(null); cargar(); }} />
      : <div className="flex-1 flex items-center justify-center py-10"><Spinner /></div>;
  } else {
    cuerpo = (
      <div className="flex-1 overflow-y-auto px-[18px] pt-3 pb-28 text-gypi-text lista-ancha w-full mx-auto">
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <p className="m-0 flex-1 text-[13px] text-gypi-dim">Cada presupuesto tiene su código, sus ítems y los materiales de cada ítem con el último precio cargado.</p>
          <button type="button" className="g-btn g-btn-primary" disabled={!!aviso || lista === null} onClick={() => setNuevo(true)}>＋ Nuevo presupuesto</button>
        </div>
        {aviso && <div role="status" className="p-3 mb-3 rounded-[10px] bg-gypi-amber/10 text-gypi-amber-ink text-[14px]">{aviso}</div>}
        {error && <div role="alert" className="p-3 mb-3 rounded-[10px] bg-gypi-red/10 text-gypi-red text-[14px]">{error}</div>}
        {lista === null && !error && <div className="flex justify-center py-10"><Spinner /></div>}
        {lista?.length > 0 && (
          <input className="g-input w-full mb-3" aria-label="Buscar presupuesto" placeholder="Buscar por código o cliente" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        )}
        {lista?.length === 0 && !aviso && <p className="text-[14px] text-gypi-dim">Todavía no hay presupuestos. Tocá ＋ Nuevo presupuesto para armar el primero.</p>}
        <ul aria-label="Presupuestos" className="list-none p-0 m-0 flex flex-col gap-2">
          {visibles.map((p) => {
            const estado = ESTADOS[p.estado] || ESTADOS.borrador;
            return (
              <li key={p.id}>
                <button type="button" onClick={() => setAbierto(p.id)}
                  className="w-full min-h-[56px] text-left rounded-[12px] border border-gypi-border bg-gypi-surface px-3 py-2 cursor-pointer text-gypi-text font-body flex items-center gap-3">
                  <span className="flex-1 min-w-0">
                    <span className="block font-bold text-[15px]">{p.codigo} · {p.cliente || "Sin cliente"}</span>
                    <span className="block text-[12px] text-gypi-dim">{fechaTexto(p.fecha)} · {estado.texto}{p.actualizado_nombre ? ` · ${p.actualizado_nombre}` : ""}</span>
                  </span>
                  <span className="font-bold text-[14px] whitespace-nowrap">{pesos(p.total)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {lista?.length > 0 && !visibles.length && <p className="text-[14px] text-gypi-dim">Ninguno coincide con «{buscar}».</p>}
      </div>
    );
  }

  const contenido = (
    <>
      {cuerpo}
      {nuevo && <NuevoPresupuesto siguiente={siguiente} onClose={() => setNuevo(false)} onCreado={(p) => { setNuevo(false); setAbierto(p.id); cargar(); }} />}
    </>
  );
  if (!onCerrar) return <div className="flex-1 flex flex-col min-h-0">{contenido}</div>;
  // Operario del área Diseño: pantalla completa con la ✕ de las demás ventanas
  return (
    <div role="dialog" aria-modal="true" aria-label="Presupuestos" className="fixed inset-0 z-[60] bg-gypi-bg flex flex-col">
      <div className="safe-top flex items-center gap-2 px-[18px] pb-3 border-b border-gypi-border">
        <h2 className="flex-1 m-0 font-heading text-[19px] font-extrabold">🧮 Presupuestos</h2>
        <button type="button" onClick={cerrar} aria-label="Cerrar"
          className="w-11 h-11 rounded-lg bg-gypi-surface border-none text-gypi-text cursor-pointer flex items-center justify-center shrink-0">✕</button>
      </div>
      {contenido}
    </div>
  );
}
