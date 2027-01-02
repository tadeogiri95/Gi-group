'use client';
// app/components/PresupuestoItem.jsx — Un ítem del presupuesto (materiales,
// mano de obra, otros y tercerizados, con fotos), los valores generales y las
// piezas chicas que usan (Caja, Cuenta, CampoNumero). Salieron de
// PresupuestosScreen.jsx (auditoría 01/01/2027, cambio 9: estaba en 936 líneas
// con el tope en 1000). Es el mismo código, sin cambios.
import { useEffect, useMemo, useState } from "react";
import { Badge, Chip } from "./ui";
import BuscadorArticulo from "./ui/BuscadorArticulo";
import BotonFoto from "./BotonFoto";
import RecortarFoto from "./RecortarFoto";
import { subirImagen } from "../lib/foto";
import { sugerirArticulos } from "../lib/stock";
import { porFamilia, totalesItem, totalRenglon,
  renglonDeArticulo, renglonAMano, fotosDeItem, MAX_FOTOS_ITEM, precioCambiado, pesos, numeroTexto, leerNumero, fechaTexto, opcionDe, SIN_FAMILIA,
} from "../lib/presupuestos";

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

/**
 * Un renglón: nombre, cantidad, precio unitario y total. En Otros ítems y
 * Servicios tercerizados (rentDefecto) suma su rentabilidad y el precio de venta.
 */
function Renglon({ r, onCambio, onQuitar, rentDefecto = null, onConfirmar = null }) {
  const cambiado = precioCambiado(r);
  const [confirmando, setConfirmando] = useState(false);
  const conRent = rentDefecto !== null;
  const costo = totalRenglon(r);
  const rent = r.rentabilidad ?? rentDefecto;
  const columnas = conRent ? "md:grid-cols-[1fr_90px_130px_80px_130px_44px]" : "md:grid-cols-[1fr_100px_140px_130px_44px]";
  const confirmar = async () => {
    setConfirmando(true);
    try { await onConfirmar(r); } finally { setConfirmando(false); }
  };
  return (
    <li className="py-2 border-b border-gypi-border last:border-b-0">
      <div className={`grid grid-cols-[1fr_44px] ${columnas} gap-2 items-center`}>
        <div className="min-w-0">
          <div className="text-[14px] font-semibold break-words">{r.nombre}</div>
          <div className="text-[12px] text-gypi-dim">
            {r.sku ? r.sku : "Escrito a mano"}{r.unidad ? ` · ${r.unidad}` : ""}
            {r.precio_sugerido != null && ` · último precio ${pesos(r.precio_sugerido)}${r.fecha_precio ? ` (${fechaTexto(r.fecha_precio)})` : " (sin fecha)"}`}
            {r.sku && r.precio_sugerido == null && " · sin precio cargado"}
            {cambiado && <span className="text-gypi-amber-ink font-semibold"> · precio cambiado</span>}
          </div>
          {r.sku && onConfirmar && r.precio > 0 && (cambiado || r.precio_sugerido == null) && (
            <button type="button" className="g-btn g-btn-secondary mt-1 text-[13px]" disabled={confirmando} onClick={confirmar}>
              {confirmando ? "Confirmando…" : "✓ Confirmar precio para el artículo"}
            </button>
          )}
        </div>
        <button type="button" onClick={onQuitar} aria-label={`Quitar ${r.nombre}`}
          className="md:order-last w-11 h-11 rounded-lg bg-transparent border border-gypi-border cursor-pointer text-gypi-text">🗑</button>
        <div className={`col-span-2 ${conRent ? "md:col-span-4 grid-cols-2 md:grid-cols-[90px_130px_80px_130px]" : "md:col-span-3 grid-cols-3 md:grid-cols-[100px_140px_130px]"} grid gap-2 items-center`}>
          <label className="flex flex-col text-[12px] text-gypi-dim md:contents">
            <span className="md:hidden">Cantidad</span>
            <CampoNumero valor={r.cantidad} etiqueta={`Cantidad de ${r.nombre}`} placeholder="0" onCambio={(n) => onCambio({ cantidad: n })} />
          </label>
          <label className="flex flex-col text-[12px] text-gypi-dim md:contents">
            <span className="md:hidden">{conRent ? "Costo unit." : "Precio unit."}</span>
            <CampoNumero valor={r.precio} etiqueta={`Precio unitario de ${r.nombre}`} placeholder="$" onCambio={(n) => onCambio({ precio: n })} />
          </label>
          {conRent && (
            <label className="flex flex-col text-[12px] text-gypi-dim md:contents">
              <span className="md:hidden">Rentabilidad %</span>
              <CampoNumero valor={r.rentabilidad} etiqueta={`Rentabilidad de ${r.nombre}`} placeholder={numeroTexto(rentDefecto)} onCambio={(n) => onCambio({ rentabilidad: n })} />
            </label>
          )}
          <div className="flex flex-col text-[12px] text-gypi-dim md:block">
            <span className="md:hidden">{conRent ? "Venta" : "Total"}</span>
            <span className="text-[14px] font-bold text-gypi-text text-right block">{pesos(conRent ? Math.round(costo * (1 + rent / 100) * 100) / 100 : costo)}</span>
            {conRent && <span className="text-[12px] text-right block">costo {pesos(costo)}</span>}
          </div>
        </div>
      </div>
    </li>
  );
}

/** Agregar un renglón: el buscador del MRP o, si no está, escrito a mano. Con soloAMano, solo el nombre. */
function AgregarArticulo({ articulos, familias = [], onAgregar, soloAMano = false, etiqueta = "Buscar artículo para agregar", placeholder = "＋ Agregar artículo: nombre o código", conFamilia = true }) {
  const [texto, setTexto] = useState("");
  const [aMano, setAMano] = useState(null);
  const hay = useMemo(() => !soloAMano && sugerirArticulos(articulos, texto, 1).lista.length > 0, [articulos, texto, soloAMano]);
  if (soloAMano) {
    return (
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (texto.trim()) { onAgregar(renglonAMano(texto)); setTexto(""); } }}>
        <input className="g-input flex-1" aria-label={etiqueta} placeholder={placeholder} value={texto} maxLength={200} onChange={(e) => setTexto(e.target.value)} />
        <button type="submit" className="g-btn g-btn-secondary" disabled={!texto.trim()}>Agregar</button>
      </form>
    );
  }
  return (
    <div className="mt-2">
      <BuscadorArticulo articulos={articulos} texto={texto} onTexto={setTexto} etiqueta={etiqueta}
        placeholder={placeholder} titulo="Artículos del MRP"
        onElegir={(a) => { onAgregar(renglonDeArticulo(a, a.ultimo)); setTexto(""); }} />
      {texto.trim().length >= 3 && !hay && !aMano && (
        <button type="button" className="g-btn g-btn-secondary" onClick={() => (conFamilia ? setAMano({ nombre: texto.trim(), familia: "" }) : (onAgregar(renglonAMano(texto)), setTexto("")))}>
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

/** Un renglón de las cuentas: texto a la izquierda, plata a la derecha. */
export const Cuenta = ({ texto, valor, fuerte = false }) => (
  <div className={`flex justify-between gap-2 py-0.5 ${fuerte ? "text-[15px] font-bold border-t border-gypi-border mt-1 pt-1" : "text-[13px]"}`}>
    <span>{texto}</span><span className="whitespace-nowrap">{valor}</span>
  </div>
);

/** Una caja con título (las del panel de la derecha y las pestañas del celular). */
export const Caja = ({ titulo, children, etiqueta, className = "" }) => (
  <section aria-label={etiqueta || titulo} className={`p-3 rounded-[12px] border border-gypi-border bg-gypi-surface ${className}`}>
    {titulo && <h3 className="m-0 mb-2 text-[14px] font-bold">{titulo}</h3>}
    {children}
  </section>
);

// Las partes de un ítem: una a la vez, así el ítem no es una tira larguísima
const SECCIONES_ITEM = [
  { id: "materiales", texto: "Materiales" },
  { id: "mano_obra", texto: "Mano de obra" },
  { id: "otros", texto: "Otros ítems" },
  { id: "tercerizados", texto: "Tercerizados" },
  { id: "cuentas", texto: "Cuentas" },
];

/** Las fotos de un ítem (11/12): salen en el resumen al cliente, abajo del detalle. */
function FotosItem({ item, onCambio }) {
  const fotos = fotosDeItem(item);
  const [recortando, setRecortando] = useState(null);
  const [error, setError] = useState(null);
  const recortada = async (imagen) => {
    const vieja = recortando;
    setRecortando(null);
    setError(null);
    try {
      const url = await subirImagen(imagen);
      onCambio(fotos.map((f) => (f === vieja ? url : f)));
    } catch (e) {
      setError(e.message);
    }
  };
  return (
    <div className="mt-2">
      <div className="text-[12px] text-gypi-dim mb-1">Fotos del ítem ({fotos.length} de {MAX_FOTOS_ITEM}, salen en el resumen al cliente)</div>
      {fotos.length > 0 && (
        <ul className="list-none p-0 m-0 mb-2 flex flex-wrap gap-2">
          {fotos.map((f, i) => (
            <li key={f} className="flex flex-col items-center gap-1">
              <a href={f} target="_blank" rel="noopener noreferrer">
                <img src={f} alt={`Foto ${i + 1} de ${item.nombre || "el ítem"}`} className="w-24 h-24 object-cover rounded-[10px] border border-gypi-border" />
              </a>
              <span className="flex gap-2">
                <button type="button" onClick={() => setRecortando(f)} aria-label={`Recortar la foto ${i + 1}`}
                  className="min-h-[44px] px-1 bg-transparent border-none text-[12px] font-semibold text-gypi-text cursor-pointer">✂️ Recortar</button>
                <button type="button" onClick={() => onCambio(fotos.filter((x) => x !== f))} aria-label={`Quitar la foto ${i + 1}`}
                  className="min-h-[44px] px-1 bg-transparent border-none text-[12px] font-semibold text-gypi-red cursor-pointer">Quitar</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {fotos.length < MAX_FOTOS_ITEM && <BotonFoto label="📷 Agregar foto" onFoto={(url) => onCambio([...fotos, url].slice(0, MAX_FOTOS_ITEM))} />}
      {error && <div role="alert" className="text-[12px] text-gypi-red">{error}</div>}
      {recortando && <RecortarFoto fuente={recortando} onCancelar={() => setRecortando(null)} onListo={recortada} />}
    </div>
  );
}

/** Un ítem del presupuesto ("Cocina"): datos arriba y, abajo, una parte a la vez. */
export function Item({ item, numero, articulos, familias, opciones = [], aj, abierto, onAbrir, onCambio, onQuitar, onConfirmar }) {
  const [seccion, setSeccion] = useState("materiales");
  const t = totalesItem(item, aj);
  const grupos = porFamilia(item.materiales);
  const lista = (nombre) => item[nombre] || [];
  const cambiarRenglon = (nombre, id, campos) => onCambio({ [nombre]: lista(nombre).map((r) => (r.id === id ? { ...r, ...campos } : r)) });
  const quitarRenglon = (nombre, id) => onCambio({ [nombre]: lista(nombre).filter((x) => x.id !== id) });
  const confirmarEn = (nombre) => async (r) => {
    const fecha = await onConfirmar(r);
    if (fecha) cambiarRenglon(nombre, r.id, { precio_sugerido: r.precio, fecha_precio: fecha });
  };
  const horas = (Number(item.horas_produccion) || 0) + (Number(item.horas_instalacion) || 0);
  const resumen = [
    `${lista("materiales").length} ${lista("materiales").length === 1 ? "material" : "materiales"}`,
    horas ? `${numeroTexto(horas)} h` : null,
    lista("otros").length ? `${lista("otros").length} otros` : null,
    lista("tercerizados").length ? `${lista("tercerizados").length} tercerizados` : null,
  ].filter(Boolean).join(" · ");
  const valorSeccion = {
    materiales: `${lista("materiales").length} · ${pesos(t.materiales)}`,
    mano_obra: horas ? `${numeroTexto(horas)} h · ${pesos(t.mano_obra)}` : "—",
    otros: lista("otros").length ? `${lista("otros").length} · ${pesos(t.otros.venta)}` : "—",
    tercerizados: lista("tercerizados").length ? `${lista("tercerizados").length} · ${pesos(t.tercerizados.venta)}` : "—",
    cuentas: pesos(t.total),
  };
  // Función (no componente): así los campos no se vuelven a crear en cada tecla
  const seccionConRent = ({ nombre, titulo, ayuda, soloAMano = false, placeholder }) => (
    <>
      <p className="m-0 text-[12px] text-gypi-dim">{ayuda} Rentabilidad vacía = {numeroTexto(aj.rentabilidad_otros)} %.</p>
      <div className="hidden md:grid grid-cols-[1fr_90px_130px_80px_130px_44px] gap-2 text-[12px] text-gypi-dim font-semibold uppercase mt-1">
        <span>Detalle</span><span className="text-right">Cant.</span><span className="text-right">Costo unit.</span><span className="text-right">Rent. %</span><span className="text-right">Venta</span><span />
      </div>
      <ul className="list-none p-0 m-0">
        {lista(nombre).map((r) => (
          <Renglon key={r.id} r={r} rentDefecto={aj.rentabilidad_otros} onCambio={(c) => cambiarRenglon(nombre, r.id, c)}
            onQuitar={() => quitarRenglon(nombre, r.id)} onConfirmar={confirmarEn(nombre)} />
        ))}
      </ul>
      <AgregarArticulo articulos={articulos} soloAMano={soloAMano} conFamilia={false} etiqueta={`Agregar a ${titulo}`} placeholder={placeholder}
        onAgregar={(r) => onCambio({ [nombre]: [...lista(nombre), r] })} />
    </>
  );
  return (
    <section aria-label={`Ítem ${numero}: ${item.nombre || "sin nombre"}`} className="mb-3 rounded-[12px] border border-gypi-border bg-gypi-surface">
      <button type="button" onClick={onAbrir} aria-expanded={abierto}
        className="w-full min-h-[56px] flex items-center gap-2 px-3 py-2 bg-transparent border-none cursor-pointer text-left text-gypi-text font-body">
        <span aria-hidden="true">{abierto ? "▾" : "▸"}</span>
        <span className="flex-1 min-w-0">
          <span className="block font-bold text-[15px] break-words">{numero}. {item.nombre || "Ítem sin nombre"}{t.cantidad !== 1 ? ` × ${numeroTexto(t.cantidad)}` : ""}</span>
          {!abierto && <span className="block text-[12px] text-gypi-dim">{resumen}</span>}
        </span>
        {opcionDe(item) && <Badge variant="info">Opción: {opcionDe(item)}</Badge>}
        <span className="font-bold text-[15px] whitespace-nowrap">{pesos(t.total)}</span>
      </button>
      {abierto && (
        <div className="px-3 pb-3">
          <div className="grid grid-cols-[1fr_96px] md:grid-cols-[1fr_96px_200px] gap-2">
            <label className="flex flex-col gap-1 text-[12px] text-gypi-dim">Nombre del ítem
              <input className="g-input" value={item.nombre} maxLength={120} placeholder="Cocina, Vestidor suite…" onChange={(e) => onCambio({ nombre: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-gypi-dim">Cantidad
              <CampoNumero valor={item.cantidad} etiqueta={`Cantidad del ítem ${item.nombre}`} onCambio={(n) => onCambio({ cantidad: n && n > 0 ? n : 1 })} />
            </label>
            <label className="col-span-2 md:col-span-1 flex flex-col gap-1 text-[12px] text-gypi-dim">Es una opción de… (vacío = va siempre)
              <input className="g-input" list={`opciones-${item.id}`} value={item.opcion || ""} maxLength={60} placeholder="Ej.: Mesada"
                aria-label={`Opción de ${item.nombre}`} onChange={(e) => onCambio({ opcion: e.target.value })} />
              <datalist id={`opciones-${item.id}`}>{opciones.map((o) => <option key={o} value={o} />)}</datalist>
            </label>
          </div>
          <label className="flex flex-col gap-1 mt-2 text-[12px] text-gypi-dim">Detalle del ítem (sale abajo del ítem en el resumen al cliente, en letra más chica)
            <textarea className="g-input min-h-[64px]" rows={2} value={item.descripcion} maxLength={3000}
              placeholder="Muebles de cocina según diseño. Frentes en melamina…" onChange={(e) => onCambio({ descripcion: e.target.value })} />
          </label>
          <FotosItem item={item} onCambio={(fotos) => onCambio({ fotos })} />

          <div role="tablist" aria-label={`Partes de ${item.nombre || "el ítem"}`} className="mt-3 -mx-1 px-1 flex gap-2 overflow-x-auto pb-1">
            {SECCIONES_ITEM.map((s) => (
              <Chip key={s.id} role="tab" aria-selected={seccion === s.id} active={seccion === s.id} onClick={() => setSeccion(s.id)} className="flex-col !items-start !py-1 shrink-0">
                <span>{s.texto}</span><span className="text-[12px] font-normal">{valorSeccion[s.id]}</span>
              </Chip>
            ))}
          </div>

          <div role="tabpanel" aria-label={SECCIONES_ITEM.find((s) => s.id === seccion)?.texto} className="mt-2">
            {seccion === "materiales" && (
              <>
                <div className="hidden md:grid grid-cols-[1fr_100px_140px_130px_44px] gap-2 text-[12px] text-gypi-dim font-semibold uppercase">
                  <span>Artículo</span><span className="text-right">Cant.</span><span className="text-right">Precio unit.</span><span className="text-right">Total</span><span />
                </div>
                {!grupos.length && <p className="m-0 text-[13px] text-gypi-dim">Todavía no hay materiales: buscá el primero abajo por nombre o código.</p>}
                {grupos.map((g) => (
                  <div key={g.familia} className="mt-2">
                    <div className="flex items-center justify-between px-2 py-1 rounded-md bg-gypi-surf-hi text-[12px] font-bold uppercase">
                      <span>{g.familia === SIN_FAMILIA ? "Sin familia" : g.familia}</span>
                      <span>{pesos(g.total)}</span>
                    </div>
                    <ul className="list-none p-0 m-0">
                      {g.renglones.map((r) => (
                        <Renglon key={r.id} r={r} onCambio={(c) => cambiarRenglon("materiales", r.id, c)}
                          onQuitar={() => quitarRenglon("materiales", r.id)} onConfirmar={confirmarEn("materiales")} />
                      ))}
                    </ul>
                  </div>
                ))}
                <AgregarArticulo articulos={articulos} familias={familias} onAgregar={(r) => onCambio({ materiales: [...item.materiales, r] })} />
              </>
            )}

            {seccion === "mano_obra" && (
              <div className="grid grid-cols-2 md:grid-cols-[160px_160px_1fr] gap-2 items-end">
                <label className="flex flex-col gap-1 text-[12px] text-gypi-dim">Horas de producción
                  <CampoNumero valor={item.horas_produccion} etiqueta={`Horas de producción de ${item.nombre}`} placeholder="0" onCambio={(n) => onCambio({ horas_produccion: n })} />
                </label>
                <label className="flex flex-col gap-1 text-[12px] text-gypi-dim">Horas de instalación
                  <CampoNumero valor={item.horas_instalacion} etiqueta={`Horas de instalación de ${item.nombre}`} placeholder="0" onCambio={(n) => onCambio({ horas_instalacion: n })} />
                </label>
                <div className="col-span-2 md:col-span-1 text-[13px]">
                  <Cuenta texto={`Producción: ${numeroTexto(t.horas_produccion) || 0} h × ${pesos(aj.valor_hora)}`} valor={pesos(t.mo_produccion)} />
                  <Cuenta texto={`Instalación: ${numeroTexto(t.horas_instalacion) || 0} h × ${pesos(aj.valor_hora)}`} valor={pesos(t.mo_instalacion)} />
                </div>
              </div>
            )}

            {seccion === "otros" && seccionConRent({ nombre: "otros", titulo: "Otros ítems", placeholder: "＋ Agregar otro ítem: del MRP o escrito a mano",
              ayuda: "Artículos puntuales que van aparte por su valor o particularidad (mesadas, accesorios especiales…)." })}
            {seccion === "tercerizados" && seccionConRent({ nombre: "tercerizados", titulo: "Servicios tercerizados", soloAMano: true, placeholder: "Lustrado, pintura epoxi, anodizado, tapizado…",
              ayuda: "Trabajos que se mandan a hacer afuera, con su costo." })}

            {seccion === "cuentas" && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1 text-[12px] text-gypi-dim">Rentabilidad % (vacía = {numeroTexto(aj.rentabilidad)} %)
                    <CampoNumero valor={item.rentabilidad} etiqueta={`Rentabilidad de ${item.nombre}`} placeholder={numeroTexto(aj.rentabilidad)} onCambio={(n) => onCambio({ rentabilidad: n })} />
                  </label>
                  <label className="flex flex-col gap-1 text-[12px] text-gypi-dim">Descuento % (vacío = {numeroTexto(aj.descuento)} %)
                    <CampoNumero valor={item.descuento} etiqueta={`Descuento de ${item.nombre}`} placeholder={numeroTexto(aj.descuento)} onCambio={(n) => onCambio({ descuento: n === null ? null : Math.min(n, 100) })} />
                  </label>
                </div>
                <div className="mt-3 p-3 rounded-[10px] bg-gypi-surf-lo border border-gypi-border" aria-label={`Cuentas de ${item.nombre || "el ítem"}`}>
                  <Cuenta texto="Materiales" valor={pesos(t.materiales)} />
                  <Cuenta texto="Mano de obra" valor={pesos(t.mano_obra)} />
                  <Cuenta texto={`Rentabilidad ${numeroTexto(t.rentabilidad)} %${t.rentabilidad_propia ? " (del ítem)" : ""}`} valor={pesos(t.ganancia)} />
                  {lista("otros").length > 0 && <Cuenta texto="Otros ítems (con su rentabilidad)" valor={pesos(t.otros.venta)} />}
                  {lista("tercerizados").length > 0 && <Cuenta texto="Servicios tercerizados (con su rentabilidad)" valor={pesos(t.tercerizados.venta)} />}
                  <Cuenta texto="Subtotal" valor={pesos(t.subtotal)} fuerte />
                  {t.descuento > 0 && <Cuenta texto={`Descuento ${numeroTexto(t.descuento_pct)} %${t.descuento_propio ? " (del ítem)" : ""}`} valor={`− ${pesos(t.descuento)}`} />}
                  {t.cantidad !== 1 && <Cuenta texto={`× ${numeroTexto(t.cantidad)} unidades`} valor={pesos(t.neto)} />}
                  <Cuenta texto={`IVA ${numeroTexto(aj.iva)} %`} valor={pesos(t.iva)} />
                  <Cuenta texto="Total del ítem" valor={pesos(t.total)} fuerte />
                </div>
              </>
            )}
          </div>
          <div className="mt-3 flex justify-end">
            <button type="button" className="g-btn g-btn-ghost text-gypi-red" onClick={onQuitar}>Quitar este ítem</button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Valores generales del presupuesto: valor hora, rentabilidad, descuento, IVA y la rentabilidad de otros/tercerizados. */
export function ValoresGenerales({ aj, costoHora, items, onCambio, onAplicar }) {
  const conPropia = (campo) => items.some((it) => it[campo] !== null && it[campo] !== undefined);
  return (
    <Caja titulo="Valores generales">
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-[12px] text-gypi-dim">Valor hora $
          <CampoNumero valor={aj.valor_hora} etiqueta="Valor hora" placeholder="$" onCambio={(n) => onCambio({ valor_hora: n })} />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-gypi-dim">Rentabilidad %
          <CampoNumero valor={aj.rentabilidad} etiqueta="Rentabilidad general" onCambio={(n) => onCambio({ rentabilidad: n ?? 0 })} />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-gypi-dim">Descuento %
          <CampoNumero valor={aj.descuento} etiqueta="Descuento general" onCambio={(n) => onCambio({ descuento: Math.min(n ?? 0, 100) })} />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-gypi-dim">IVA %
          <CampoNumero valor={aj.iva} etiqueta="IVA" onCambio={(n) => onCambio({ iva: Math.min(n ?? 0, 100) })} />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-gypi-dim col-span-2">Rentabilidad de otros ítems y tercerizados %
          <CampoNumero valor={aj.rentabilidad_otros} etiqueta="Rentabilidad de otros ítems y tercerizados" onCambio={(n) => onCambio({ rentabilidad_otros: n ?? 0 })} />
        </label>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-gypi-dim">
        {costoHora != null && aj.valor_hora !== costoHora && (
          <button type="button" className="g-btn g-btn-ghost text-[13px]" onClick={() => onCambio({ valor_hora: costoHora })}>
            Usar el de la empresa ({pesos(costoHora)})
          </button>
        )}
        {costoHora == null && <span>La empresa no tiene cargado el valor de la hora (Más → Producción → Costo).</span>}
        {conPropia("rentabilidad") && <button type="button" className="g-btn g-btn-ghost text-[13px]" onClick={() => onAplicar("rentabilidad")}>Rentabilidad general a todos los ítems</button>}
        {conPropia("descuento") && <button type="button" className="g-btn g-btn-ghost text-[13px]" onClick={() => onAplicar("descuento")}>Descuento general a todos los ítems</button>}
      </div>
    </Caja>
  );
}

// Pestañas del celular; en la computadora se ven las dos columnas a la vez
