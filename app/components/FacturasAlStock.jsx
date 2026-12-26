'use client';
// app/components/FacturasAlStock.jsx — "¿Entró al depósito?" (I1, auditoría
// 25/12): las facturas de materiales del S.O.S que no sumaron al stock, con
// los artículos que ya se le compraron a ese proveedor. Se toca el artículo,
// se pone cuánto entró y va al stock con su precio, por el mismo camino que
// 📥 Ingreso (/api/stock/movimientos). Se ve al terminar de importar el CSV y
// al abrir 📄 Importar S.O.S (app/components/FinanzasSos.jsx).
// Si había un pedido de compra de ese artículo, lo ofrece para darlo por
// recibido (I2; app/lib/pedidosDeFactura.js).
// Datos de /api/finanzas/sos/stock; reglas en app/lib/facturasAlStock.js.
import { useEffect, useMemo, useState } from "react";
import { apiFetch, sbGetAll } from "../lib/supabase";
import { plata } from "../lib/finanzasOperaciones";
import { hoyMovimiento, leerCantidadMovimiento } from "../lib/movimientosStock";
import { conOpId, olvidarOp } from "../lib/operacionUnica";
import { cargaEnCompra, renglonTanda, renglonesParaGuardar } from "../lib/tandaMovimientos";
import { cantidadAStock, textoAlStock } from "../lib/unidadesCompra";
import { textoFacturasAlStock, totalCargado } from "../lib/facturasAlStock";
import { destinoDelPedido, repartirEntrePedidos, textoPedidoAbierto } from "../lib/pedidosDeFactura";
import { otCompleta, textoOt } from "../lib/nombreOt";
import { useOts } from "../hooks/useOts";
import { useUnidadesCompra } from "../hooks/useUnidadesCompra";
import { enfocarLuego } from "../hooks/useTecladoLista";
import BuscadorArticulo from "./ui/BuscadorArticulo";
import { confirmar } from "./ui/Confirmador";
import { Chip } from "./ui";

const fechaCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");
const numero = (n) => (n ? String(Math.round(n * 100) / 100).replace(".", ",") : "");

async function enviar(url, body) {
  const res = await apiFetch(url, { method: "POST", body: JSON.stringify(body) });
  const x = await res.json().catch(() => ({}));
  if (!res.ok && !x.repetido) throw new Error(x.error || "No se pudo guardar");
  return x;
}

/** Las facturas que faltan contestar (vacío si no se pudieron leer). */
export async function pedirFacturasAlStock() {
  try {
    const res = await apiFetch("/api/finanzas/sos/stock");
    const x = await res.json().catch(() => ({}));
    return res.ok && Array.isArray(x.facturas) ? x.facturas : [];
  } catch {
    return [];
  }
}

/** Los pedidos de compra que cierra lo que entró de un artículo. */
function PedidosQueCierra({ nombre, reparto, porOt, onElegir }) {
  if (!reparto.length) return null;
  return (
    <fieldset className="col-span-2 m-0 p-0 border-none flex flex-col gap-1">
      <legend className="p-0 text-[12px] font-semibold text-gypi-dim">Había {reparto.length === 1 ? "un pedido" : `${reparto.length} pedidos`} de {nombre}. Tildá lo que llegó:</legend>
      {reparto.map((x) => (
        <label key={x.pedido.clave} className="flex items-start gap-2 min-h-[44px] py-1 text-[13px] cursor-pointer">
          <input type="checkbox" className="mt-0.5 w-5 h-5 shrink-0" checked={x.marcado} disabled={x.pedido.de_orden && !x.llego} onChange={(e) => onElegir(x.pedido.clave, e.target.checked)} />
          <span className="min-w-0">{textoPedidoAbierto(x.pedido)}
            {x.pedido.ot && <span className="block" data-ot-completa>{textoOt(otCompleta(x.pedido.ot, porOt))}</span>}
            <span className={`block text-[12px] ${x.marcado ? "text-gypi-green" : "text-gypi-dim"}`}>{destinoDelPedido(x)}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** Una factura abierta: qué artículos entraron y cuánto de cada uno. */
function CargarFactura({ factura, pedidos, articulos, onGuardada, onCancelar }) {
  const [renglones, setRenglones] = useState([]);
  const [fecha, setFecha] = useState(factura.fecha);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState(null);
  const [elegidos, setElegidos] = useState({});
  const { equivalencia } = useUnidadesCompra();
  const porOt = useOts(pedidos.some((p) => p.ot));
  const sugeridos = factura.sugeridos || [];
  const ultimoPrecio = new Map(sugeridos.map((s) => [s.sku, s.precio]));
  const puestos = new Set(renglones.map((r) => r.articulo.sku));

  const agregar = (a) => {
    if (!puestos.has(a.sku)) {
      const eq = equivalencia(a);
      const precio = (ultimoPrecio.get(a.sku) || 0) * (eq?.factor || 1);
      setRenglones((rs) => [...rs, renglonTanda(a, { precio: numero(precio), proveedor: factura.proveedor, comprobante: factura.comprobante })]);
    }
    enfocarLuego(`[data-factura-cantidad="${a.sku}"]`);
  };
  const cambiar = (id, campo, valor) => setRenglones((rs) => rs.map((r) => (r.id === id ? { ...r, [campo]: valor } : r)));
  const { renglones: listos, error: falta } = renglonesParaGuardar({ tipo: "ingreso", renglones }, equivalencia);
  const suma = totalCargado(listos);
  // Lo que entró de cada artículo, repartido entre sus pedidos
  const repartos = new Map(renglones.map((r) => {
    const cantidad = leerCantidadMovimiento(r.cantidad) || 0;
    const eq = cargaEnCompra(r, equivalencia);
    return [r.id, repartirEntrePedidos(pedidos.filter((p) => p.sku === r.articulo.sku), eq ? cantidadAStock(cantidad, eq) : cantidad, elegidos)];
  }));
  const cierra = [...repartos.values()].flat().filter((x) => x.marcado).map((x) => x.pedido.clave);

  async function guardar(forzar = false) {
    if (!renglones.length) { setError("Tocá al menos un artículo de los que entraron"); return; }
    if (falta) { setError(falta); return; }
    setError(null);
    setOcupado(true);
    try {
      const x = await enviar("/api/stock/movimientos", conOpId("factura-stock", {
        accion: "registrar_varios", tipo: "ingreso", renglones: listos, notas: "Factura del S.O.S", fecha, ...(cierra.length ? { cierra_pedidos: cierra } : {}), ...(forzar ? { forzar: true } : {}),
      }));
      if (x.repetido) {
        setOcupado(false);
        if (await confirmar(`${x.error}\n\n¿Es otro ingreso y lo querés cargar igual?`, { titulo: "Ingreso repetido", boton: "Cargar igual" })) await guardar(true);
        else setError(`${x.error} Si es el mismo, tocá "No es para el depósito" para que no pregunte más.`);
        return;
      }
      olvidarOp("factura-stock");
      onGuardada(listos.length, x.pedidos_cerrados || 0, cierra, x.aviso_pedidos);
    } catch (e) {
      setError(e.message);
      setOcupado(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 mt-2">
      {sugeridos.length > 0 && (
        <div role="group" aria-label="Lo que ya le compraste" className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-gypi-dim w-full">Lo que ya le compraste a {factura.proveedor}. Tocá lo que entró:</span>
          {sugeridos.map((s) => <Chip key={s.sku} active={puestos.has(s.sku)} onClick={() => agregar(s)}>{s.nombre || s.sku}</Chip>)}
        </div>
      )}
      <BuscadorArticulo articulos={articulos} onElegir={agregar} etiqueta="Buscar otro artículo" placeholder={sugeridos.length ? "Buscar otro artículo" : "Buscar el artículo por nombre o código"} />
      {renglones.length > 0 && (
        <ul aria-label="Artículos que entraron" className="list-none p-0 m-0 flex flex-col gap-2">
          {renglones.map((r) => {
            const nombre = r.articulo.nombre || r.articulo.sku;
            const eq = cargaEnCompra(r, equivalencia);
            const unidad = eq ? eq.unidad : r.articulo.unidad;
            return (
              <li key={r.id} className="grid grid-cols-2 gap-2 p-2 rounded-lg border border-gypi-border bg-gypi-bg">
                <span className="col-span-2 flex items-center gap-2 text-[14px] font-semibold">
                  <span className="flex-1 min-w-0">{nombre}</span>
                  <button type="button" aria-label={`Sacar ${nombre}`} onClick={() => setRenglones((rs) => rs.filter((x) => x.id !== r.id))} className="min-h-[44px] px-2 bg-transparent border-none text-[13px] font-semibold text-gypi-red cursor-pointer">Sacar</button>
                </span>
                <label className="min-w-0 flex flex-col gap-1 text-[12px] font-semibold text-gypi-dim">Cantidad{unidad ? ` (${unidad})` : ""}
                  <input aria-label={`Cantidad de ${nombre}`} data-factura-cantidad={r.articulo.sku} className="g-input w-full" inputMode="decimal" value={r.cantidad} onChange={(e) => cambiar(r.id, "cantidad", e.target.value)} />
                  {eq && <span className="font-normal text-gypi-cyan">{textoAlStock(r.cantidad, eq, r.articulo.unidad)}</span>}
                </label>
                <label className="min-w-0 flex flex-col gap-1 text-[12px] font-semibold text-gypi-dim">Precio{unidad ? ` por ${unidad}` : ""} (sin IVA)
                  <input aria-label={`Precio de ${nombre}`} className="g-input w-full" inputMode="decimal" value={r.precio} onChange={(e) => cambiar(r.id, "precio", e.target.value)} placeholder="Opcional" />
                </label>
                <PedidosQueCierra nombre={nombre} reparto={repartos.get(r.id)} porOt={porOt} onElegir={(clave, si) => setElegidos((x) => ({ ...x, [clave]: si }))} />
              </li>
            );
          })}
        </ul>
      )}
      {renglones.length > 0 && (
        <>
          <label className="flex flex-wrap items-center gap-2 text-[13px] text-gypi-dim">Día en que entró
            <input type="date" className="g-input" value={fecha} max={hoyMovimiento()} onChange={(e) => setFecha(e.target.value)} />
          </label>
          <p role="status" className="m-0 text-[13px] text-gypi-dim">
            Cargaste <b className="font-mono text-gypi-text">{plata(suma, "ARS")}</b>{factura.neto ? <> de <b className="font-mono text-gypi-text">{plata(factura.neto, "ARS")}</b> que dice la factura sin IVA</> : null}. El precio es el de la última compra: corregilo si cambió.
          </p>
        </>
      )}
      {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="g-btn g-btn-secondary" disabled={ocupado} onClick={onCancelar}>Cancelar</button>
        <button type="button" className="g-btn g-btn-primary" disabled={ocupado} onClick={() => guardar()}>{ocupado ? "Guardando…" : "Sumar al stock"}</button>
      </div>
    </div>
  );
}

/**
 * @param {{ iniciales?: object[] }} p iniciales: las recién importadas, a la
 *   vista. Sin eso lee todas las pendientes y las muestra plegadas.
 */
export default function FacturasAlStock({ iniciales = null }) {
  const [facturas, setFacturas] = useState(iniciales || []);
  const [abierta, setAbierta] = useState(null);
  const [respondidas, setRespondidas] = useState({});
  const [articulos, setArticulos] = useState(null);
  const [error, setError] = useState(null);
  // Los pedidos que ya cerró otra factura de la lista no se vuelven a ofrecer
  const [yaCerrados, setYaCerrados] = useState([]);
  const propias = Boolean(iniciales);

  useEffect(() => {
    if (propias) return undefined;
    let vivo = true;
    pedirFacturasAlStock().then((f) => { if (vivo) setFacturas(f); });
    return () => { vivo = false; };
  }, [propias]);

  // Los artículos se leen recién al abrir la primera factura
  const hacenFalta = abierta != null && !articulos;
  useEffect(() => {
    if (!hacenFalta) return;
    sbGetAll("articulos_stock?activo=eq.true&select=sku,nombre,unidad,familia&order=sku.asc", { maxFilas: 20000 })
      .then((r) => setArticulos(r.data || []))
      .catch(() => setError("No se pudo leer la lista de artículos para buscar. Podés usar los sugeridos."));
  }, [hacenFalta]);

  const faltan = useMemo(() => facturas.filter((f) => !respondidas[f.id]).length, [facturas, respondidas]);
  if (!facturas.length) return null;

  const responder = (id, texto) => { setRespondidas((r) => ({ ...r, [id]: texto })); setAbierta(null); };
  const descartar = async (f, accion) => {
    setError(null);
    try {
      await enviar("/api/finanzas/sos/stock", { accion, id: f.id });
      responder(f.id, accion === "descartar" ? "no" : null);
    } catch (e) {
      setError(e.message);
    }
  };

  const lista = (
    <ul aria-label="Facturas de materiales" className="list-none p-0 m-0 flex flex-col gap-2">
      {facturas.map((f) => {
        const r = respondidas[f.id];
        return (
          <li key={f.id} className="p-3 rounded-lg border border-gypi-border bg-gypi-surface">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex-1 min-w-[180px]">
                <span className="font-semibold">{f.proveedor}</span>
                <span className="block text-[12px] text-gypi-dim">{fechaCorta(f.fecha)} · Factura {f.comprobante} · {plata(f.neto, "ARS")} sin IVA</span>
              </span>
              {r === "no" ? (
                <span className="text-[13px] text-gypi-dim">No es para el depósito <button type="button" onClick={() => descartar(f, "volver")} className="min-h-[44px] px-2 bg-transparent border-none underline text-gypi-amber-ink cursor-pointer">Deshacer</button></span>
              ) : r ? <span className="text-[13px] font-semibold text-gypi-green">✓ {r}</span> : abierta !== f.id && (
                <>
                  <button type="button" aria-label={`Sí, entró: ${f.proveedor} ${f.comprobante}`} className="g-btn g-btn-primary" onClick={() => setAbierta(f.id)}>Sí, entró</button>
                  <button type="button" aria-label={`No es para el depósito: ${f.proveedor} ${f.comprobante}`} className="g-btn g-btn-secondary" onClick={() => descartar(f, "descartar")}>No es para el depósito</button>
                </>
              )}
            </div>
            {abierta === f.id && !r && (
              <CargarFactura factura={f} pedidos={(f.pedidos || []).filter((p) => !yaCerrados.includes(p.clave))} articulos={articulos || []} onCancelar={() => setAbierta(null)}
                onGuardada={(n, cerrados, claves, avisoPedidos) => {
                  setYaCerrados((c) => [...c, ...claves]);
                  setError(avisoPedidos || null);
                  responder(f.id, `Sumado al stock (${n === 1 ? "1 artículo" : `${n} artículos`})${cerrados ? ` y ${cerrados === 1 ? "1 pedido recibido" : `${cerrados} pedidos recibidos`}` : ""}`);
                }} />
            )}
          </li>
        );
      })}
    </ul>
  );
  const aviso = error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>;

  if (propias) return <div className="flex flex-col gap-2">{aviso}{lista}</div>;
  return (
    <details className="rounded-lg border border-gypi-border p-3">
      <summary className="cursor-pointer text-[14px] font-semibold">📥 {faltan ? textoFacturasAlStock(faltan) : "Listo: no quedan facturas por sumar al stock"}</summary>
      <div className="flex flex-col gap-2 mt-2">{aviso}{lista}</div>
    </details>
  );
}
