'use client';
// app/components/AComprar.jsx — Inventario → Compras → A comprar (Compras, parte
// 21; ítem 41). Administración ve juntos los pedidos pendientes de los jefes
// de taller y lo que la planilla MRP marca para comprar, elige el proveedor
// de cada renglón y Gypi arma una orden de compra por proveedor. El proveedor
// es opcional: lo que va sin proveedor queda en una orden "A cotizar" que se
// manda a cotizar a varios (125).
import { useCallback, useEffect, useMemo, useState } from "react";
import { sb, sbGetAll, apiFetch } from "../lib/supabase";
import { leerCantidadMovimiento } from "../lib/movimientosStock";
import { pedirUnidadesCompra } from "../hooks/useUnidadesCompra";
import { unidadParaOc } from "../lib/unidadesCompra";
import { ESTADOS_OC_ABIERTA, MONEDAS, NOMBRE_A_COTIZAR, agruparPorProveedor, convertirUnidad, equivalenciaStock, leerImporte, lineasAComprar, ultimaUnidadPorSku } from "../lib/ordenesCompra";
import { faltaTabla } from "../lib/compras";
import { Chip } from "./ui";
import UnidadCompra from "./UnidadCompra";
import { OPCION_NUEVA, VentanaAltaPersona } from "./AltaPersona";
import { useOts } from "../hooks/useOts";
import { otCompleta, textoOt } from "../lib/nombreOt";
import SeleccionarTodos from "./ui/SeleccionarTodos";
import LinkProducto from "./ui/LinkProducto";
import { conOpId, olvidarOp } from "../lib/operacionUnica";

const MOSTRAR = 100;
const COLUMNAS_ARTICULO = "sku,nombre,unidad,semaforo,sugerido,proxima_necesidad,activo";
const COLUMNAS_114 = ",multiplo,ultimo_precio,proveedor_principal";
export const AVISO_MIGRACION_114 = "Para las órdenes de compra falta correr la migración 114 en Supabase.";

// Filtro de la lista: todo junto, solo lo que pidió el personal o solo lo que sugiere la planilla
const FILTROS = [
  { id: "todo", texto: "Todo" },
  { id: "pedido", texto: "🛒 Pedidos del personal" },
  { id: "mrp", texto: "🔴 Según MRP" },
];

const numTexto = (n) => (n === null || n === undefined ? "" : String(n).replace(".", ","));

export default function AComprar({ empresaId, onCreadas }) {
  const porOt = useOts();
  const [lineas, setLineas] = useState(null);
  const [proveedores, setProveedores] = useState([]);
  const [altaPara, setAltaPara] = useState(null);
  const [faltaMigracion, setFaltaMigracion] = useState(false);
  const [elegidas, setElegidas] = useState(() => new Set());
  const [cambios, setCambios] = useState({});
  const [filtro, setFiltro] = useState("todo");
  const [texto, setTexto] = useState("");
  const [moneda, setMoneda] = useState("ARS");
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(async () => {
    if (!empresaId) return;
    try {
      let articulos;
      let sin114 = false;
      try {
        ({ data: articulos } = await sbGetAll(`articulos_stock?activo=eq.true&select=${COLUMNAS_ARTICULO}${COLUMNAS_114}&order=sku.asc`, { maxFilas: 20000 }));
      } catch (e) {
        if (!/multiplo|ultimo_precio|proveedor_principal/.test(String(e?.message))) throw e;
        sin114 = true;
        ({ data: articulos } = await sbGetAll(`articulos_stock?activo=eq.true&select=${COLUMNAS_ARTICULO}&order=sku.asc`, { maxFilas: 20000 }));
      }
      const [pedidos, provs] = await Promise.all([
        sb.get("pedidos_compra?estado=eq.pendiente&order=created_at.asc&limit=1000"),
        sbGetAll("proveedores?activo=eq.true&select=id,nombre&order=nombre.asc", { maxFilas: 5000 }).then((r) => r.data || []),
      ]);
      // Lo que ya está en una OC abierta no se vuelve a sugerir; el último proveedor de cada SKU se propone
      const skusEnOc = new Set();
      const ultimoPorSku = new Map();
      let unidadPorSku = new Map();
      if (!sin114) {
        try {
          const ordenes = (await sb.get("ordenes_compra?estado=neq.anulada&select=id,proveedor_id,estado&order=id.desc&limit=1000")) || [];
          if (ordenes.length) {
            const porId = new Map(ordenes.map((o) => [o.id, o]));
            const filtro = `ordenes_compra_items?orden_id=in.(${ordenes.map((o) => o.id).join(",")})&sku=not.is.null&order=id.desc&limit=5000`;
            // Con la 152 también se recuerda la última unidad de compra de cada SKU
            const items = (await sb.get(`${filtro}&select=sku,orden_id,unidad,factor,unidad_stock`).catch((e) => {
              if (!/factor|unidad_stock/.test(String(e?.message))) throw e;
              return sb.get(`${filtro}&select=sku,orden_id`);
            })) || [];
            unidadPorSku = ultimaUnidadPorSku(items);
            for (const it of items) {
              const o = porId.get(it.orden_id);
              if (!o) continue;
              if (ESTADOS_OC_ABIERTA.includes(o.estado)) skusEnOc.add(it.sku);
              if (o.proveedor_id && !ultimoPorSku.has(it.sku)) ultimoPorSku.set(it.sku, o.proveedor_id);
            }
          }
        } catch (e) {
          if (!faltaTabla(e, "ordenes_compra")) throw e;
          sin114 = true;
        }
      }
      // 16/12 (plan de inventario, parte 8): sin unidad recordada en una OC, la del artículo (1 tira = 6 MT)
      if (!sin114) {
        const { guardadas } = await pedirUnidadesCompra();
        for (const a of articulos || []) {
          if (!a?.sku || unidadPorSku.has(a.sku)) continue;
          const u = unidadParaOc(a.sku, a, guardadas);
          if (u) unidadPorSku.set(a.sku, { ...u, entera: true });
        }
      }
      setFaltaMigracion(sin114);
      setProveedores(provs);
      setLineas(lineasAComprar({ pedidos: pedidos || [], articulos: articulos || [], proveedores: provs, skusEnOc, ultimoPorSku, unidadPorSku }));
      setElegidas(new Set());
      setCambios({});
    } catch (e) {
      setLineas([]);
      setError(faltaTabla(e, "pedidos_compra") || faltaTabla(e, "proveedores")
        ? "Para usar Compras falta correr la migración 113 en Supabase."
        : "No se pudo armar la lista. Probá de nuevo.");
    }
  }, [empresaId]);
  useEffect(() => { cargar(); }, [cargar]);

  const conCambios = useMemo(() => (lineas || []).map((l) => ({ ...l, ...cambios[l.clave] })), [lineas, cambios]);
  const conTexto = useMemo(() => {
    const t = texto.trim().toLowerCase();
    return conCambios.filter((l) => !t || [l.descripcion, l.sku, l.ot, l.detalle].some((v) => String(v ?? "").toLowerCase().includes(t)));
  }, [conCambios, texto]);
  const cuantos = (id) => (id === "todo" ? conTexto.length : conTexto.filter((l) => l.origen === id).length);
  const visibles = useMemo(() => conTexto.filter((l) => filtro === "todo" || l.origen === filtro), [conTexto, filtro]);
  const elegidasLista = conCambios.filter((l) => elegidas.has(l.clave));
  const grupos = agruparPorProveedor(elegidasLista);
  const nombreProveedor = (id) => (id ? proveedores.find((p) => p.id === id)?.nombre || "" : NOMBRE_A_COTIZAR);

  const cambiar = (clave, campo, valor) => setCambios((c) => ({ ...c, [clave]: { ...c[clave], [campo]: valor } }));
  // Otra unidad de compra: la cantidad y el precio se convierten para que den lo mismo en el stock
  const cambiarUnidad = (l, { unidad, factor }) => {
    const leer = (v, f) => (typeof v === "number" ? v : String(v ?? "").trim() ? f(v) : null);
    const { cantidad, precio } = convertirUnidad({ cantidad: leer(l.cantidad, leerCantidadMovimiento), precio: leer(l.precio_unitario, leerImporte), factor: l.factor }, factor);
    const otra = factor !== 1 || (unidad || null) !== (l.unidad_base || null);
    setCambios((c) => ({ ...c, [l.clave]: {
      ...c[l.clave], unidad, factor, unidad_stock: otra ? l.unidad_base || null : null,
      cantidad: cantidad ?? l.cantidad, precio_unitario: precio ?? l.precio_unitario,
    } }));
  };
  const tildar = (clave) => setElegidas((s) => {
    const n = new Set(s);
    if (n.has(clave)) n.delete(clave); else n.add(clave);
    return n;
  });
  // Tilda (o destilda) de una vez todo lo que se ve con el filtro y la búsqueda
  const tildadasVisibles = visibles.filter((l) => elegidas.has(l.clave)).length;
  const tildarVisibles = (si) => setElegidas((s) => {
    const n = new Set(s);
    for (const l of visibles) { if (si) n.add(l.clave); else n.delete(l.clave); }
    return n;
  });

  const armar = async () => {
    setError(null);
    if (!elegidasLista.length) { setError("Tildá lo que querés comprar"); return; }
    const payload = [];
    for (const l of elegidasLista) {
      const cantidad = typeof l.cantidad === "number" ? l.cantidad : leerCantidadMovimiento(l.cantidad);
      if (!cantidad) { setError(`Poné la cantidad de ${l.descripcion}`); return; }
      let precio = l.precio_unitario;
      if (typeof precio === "string") {
        precio = precio.trim() ? leerImporte(precio) : null;
        if (l.precio_unitario.trim() && precio === null) { setError(`Revisá el precio de ${l.descripcion}`); return; }
      }
      payload.push({
        proveedor_id: l.proveedor_id ? Number(l.proveedor_id) : null, sku: l.sku, descripcion: String(l.descripcion).slice(0, 200), unidad: l.unidad,
        cantidad, precio_unitario: precio ?? null, pedido_id: l.pedido_id, ot: l.ot,
        ...(l.factor !== 1 || l.unidad_stock ? { factor: l.factor, unidad_stock: l.unidad_stock } : {}),
      });
    }
    setEnviando(true);
    try {
      // D2 (auditoría 12/12): el mismo número si se reintenta lo mismo
      const res = await apiFetch("/api/compras", { method: "POST", body: JSON.stringify(conOpId("oc-armar", { accion: "oc_crear", moneda, lineas: payload })) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "No se pudieron armar las órdenes de compra");
      olvidarOp("oc-armar");
      await cargar();
      onCreadas?.(data.ordenes || []);
    } catch (e) {
      setError(e.message);
    }
    setEnviando(false);
  };

  if (lineas === null) return <div className="text-[14px] text-gypi-dim" role="status">Armando la lista…</div>;

  return (
    <div>
      {faltaMigracion && <div role="alert" className="p-3 mb-3 rounded-[10px] bg-gypi-red/10 text-gypi-red text-[14px]">{AVISO_MIGRACION_114}</div>}
      <VentanaAltaPersona abierta={!!altaPara} onCerrar={() => setAltaPara(null)} rol="proveedor"
        onCreada={(p) => {
          setProveedores((x) => (x.some((q) => q.id === p.proveedor_id) ? x : [...x, { id: p.proveedor_id, nombre: p.nombre }].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))));
          if (altaPara) cambiar(altaPara, "proveedor_id", p.proveedor_id);
        }} />
      <div className="text-[13px] text-gypi-dim mb-2">
        Tildá lo que vas a comprar y elegí el proveedor. Se arma una orden de compra por proveedor, con el último precio sin IVA.
        Lo que dejes sin proveedor va a una orden &quot;A cotizar&quot; para pedirle precio a varios.
      </div>
      {!proveedores.length && (
        <div role="alert" className="text-[13px] text-gypi-red mb-2">No hay proveedores cargados. Cargalos en la pestaña Proveedores o con ➕ Nuevo proveedor al elegir uno.</div>
      )}
      <div role="group" aria-label="Qué mostrar" className="flex gap-1.5 mb-2 flex-wrap">
        {FILTROS.map((f) => (
          <Chip key={f.id} type="button" aria-pressed={filtro === f.id} active={filtro === f.id} onClick={() => setFiltro(f.id)}>{f.texto} ({cuantos(f.id)})</Chip>
        ))}
      </div>
      <div className="flex gap-2 mb-2 items-center">
        <input aria-label="Buscar en A comprar" className="g-input flex-1 min-w-0" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar material u OT" />
      </div>
      <SeleccionarTodos className="mb-1" etiqueta="A comprar" total={visibles.length} elegidos={tildadasVisibles}
        onTodos={() => tildarVisibles(true)} onNinguno={() => tildarVisibles(false)} />

      {!visibles.length ? (
        <div className="text-[14px] text-gypi-dim">
          {lineas.length ? "No hay nada con ese filtro." : "No hay pedidos pendientes ni sugeridos de la planilla para comprar."}
        </div>
      ) : (
        <ul aria-label="A comprar" className="list-none m-0 p-0 lista-ancha flex flex-col gap-1.5 mb-3">
          {visibles.slice(0, MOSTRAR).map((l) => (
            <li key={l.clave} className={`p-2 rounded-[10px] border bg-gypi-surface ${elegidas.has(l.clave) ? "border-gypi-amber" : "border-gypi-border"}`}>
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="checkbox" className="mt-1 w-5 h-5" checked={elegidas.has(l.clave)} onChange={() => tildar(l.clave)} aria-label={`Comprar ${l.descripcion}`} />
                <div className="flex-1 min-w-0">
                  <div className="text-[14px] font-semibold">
                    {l.origen === "pedido" ? "🛒 " : l.nivel === "rojo" ? "🔴 " : "🟡 "}{l.descripcion}
                    {l.sku && <span className="text-gypi-dim font-normal"> · {l.sku}</span>}
                    {l.ot && <span className="text-gypi-dim font-normal block text-[13px]" data-ot-completa>{textoOt(otCompleta(l.ot, porOt))}</span>}
                  </div>
                  {l.detalle && <div className="text-[12px] text-gypi-dim">{l.detalle}</div>}
                </div>
              </label>
              {l.link && <LinkProducto link={l.link} className="ml-7" />}
              {elegidas.has(l.clave) && (
                <div className="flex gap-2 mt-2 flex-wrap">
                  <select aria-label={`Proveedor de ${l.descripcion}`} className="g-input flex-1 min-w-[140px]" value={l.proveedor_id || ""}
                    onChange={(e) => (e.target.value === OPCION_NUEVA ? setAltaPara(l.clave) : cambiar(l.clave, "proveedor_id", e.target.value ? Number(e.target.value) : null))}>
                    <option value="">Sin proveedor (a cotizar)</option>
                    {proveedores.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                    <option value={OPCION_NUEVA}>➕ Nuevo proveedor…</option>
                  </select>
                  <div className="flex gap-2 w-full">
                    <div className="flex-1 min-w-0">
                      <label className="g-label" htmlFor={`ac-cant-${l.clave}`}>Cantidad{l.unidad ? ` (${l.unidad})` : ""}</label>
                      <input id={`ac-cant-${l.clave}`} aria-label={`Cantidad de ${l.descripcion}`} className="g-input" inputMode="decimal"
                        value={typeof l.cantidad === "number" ? numTexto(l.cantidad) : l.cantidad ?? ""} onChange={(e) => cambiar(l.clave, "cantidad", e.target.value)} />
                      {l.factor !== 1 && (
                        <div className="text-[12px] text-gypi-dim mt-0.5">
                          {equivalenciaStock(typeof l.cantidad === "number" ? l.cantidad : leerCantidadMovimiento(l.cantidad), l)}
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <label className="g-label" htmlFor={`ac-precio-${l.clave}`}>{l.factor !== 1 && l.unidad ? `Precio por ${l.unidad} sin IVA` : "Precio unitario sin IVA"}</label>
                      <input id={`ac-precio-${l.clave}`} aria-label={`Precio sin IVA de ${l.descripcion}`} className="g-input" inputMode="decimal" placeholder="Opcional"
                        value={typeof l.precio_unitario === "number" ? numTexto(l.precio_unitario) : l.precio_unitario ?? ""} onChange={(e) => cambiar(l.clave, "precio_unitario", e.target.value)} />
                    </div>
                  </div>
                  {!faltaMigracion && (
                    <UnidadCompra id={`ac-u-${l.clave}`} descripcion={l.descripcion} unidadBase={l.unidad_base} unidad={l.unidad} factor={l.factor} onCambiar={(c) => cambiarUnidad(l, c)} />
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {visibles.length > MOSTRAR && <div className="text-[12px] text-gypi-dim mb-3">Mostrando {MOSTRAR} de {visibles.length}. Buscá para ver el resto.</div>}

      {elegidas.size > 0 && (
        <div className="sticky bottom-0 p-3 rounded-[10px] border border-gypi-border bg-gypi-surface">
          <div className="text-[13px] mb-2">
            {elegidas.size} {elegidas.size === 1 ? "renglón" : "renglones"}
            {grupos.length ? ` · ${grupos.length} ${grupos.length === 1 ? "orden" : "órdenes"} de compra: ${grupos.map((g) => nombreProveedor(g.proveedor_id)).join(", ")}` : ""}
          </div>
          <div className="flex gap-2 items-center">
            <select aria-label="Moneda" className="g-input w-auto" value={moneda} onChange={(e) => setMoneda(e.target.value)}>
              {Object.values(MONEDAS).map((m) => <option key={m.id} value={m.id}>{m.id === "ARS" ? "Pesos" : "Dólares"}</option>)}
            </select>
            <button onClick={armar} disabled={enviando} className="g-btn g-btn-primary flex-1">{enviando ? "Armando…" : "Armar órdenes de compra"}</button>
          </div>
        </div>
      )}
      {error && <div role="alert" className="text-[13px] text-gypi-red mt-2">{error}</div>}
    </div>
  );
}
