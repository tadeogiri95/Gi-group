'use client';
// app/components/PresupuestosScreen.jsx — 🧮 Presupuestero → Presupuestar
// (pedido de Tadeo, 10/12; migración 233). Como la hoja "Computo" de los
// Excel de GI: la lista de presupuestos, ＋ Nuevo presupuesto con código
// correlativo y, adentro, los ítems con sus materiales del MRP agrupados por
// familia (cantidad × precio unitario, el precio viene solo y se puede
// cambiar). Parte 2: mano de obra, otros ítems, servicios tercerizados,
// rentabilidad, descuento, IVA y confirmar precios. Parte 3: estados en la
// lista, versiones nuevas (-1, -2…) y el cómputo en PDF y Excel. Parte 4:
// ítems alternativos (opciones) y el resumen para el cliente en PDF. 10/12
// (UX): cliente de la agenda, dos columnas en la computadora, pestañas en el
// celular y el total con Guardar siempre abajo. Reglas en
// app/lib/presupuestos.js; datos de /api/presupuestos.
// La usan la oficina (Presupuestos en el menú) y el área Diseño (botón en el
// Inicio del operario, con onCerrar).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { useEscape } from "../hooks/useEscape";
import { Modal, Spinner, Badge, Chip } from "./ui";
import { confirmar } from "./ui/Confirmador";
import { useToast } from "./ui/Toast";
import BuscadorArticulo from "./ui/BuscadorArticulo";
import BotonFoto from "./BotonFoto";
import RecortarFoto from "./RecortarFoto";
import { subirImagen } from "../lib/foto";
import ClientePresupuesto from "./PresupuestoCliente";
import PasarAlPlan from "./PasarAlPlan";
import { sugerirArticulos } from "../lib/stock";
import { hoyArg } from "../lib/dates";
import {
  ESTADOS, codigoSugerido, validarCodigoNuevo, porFamilia, totalesItem, totalesPresupuesto, totalRenglon, itemNuevo,
  renglonDeArticulo, renglonAMano, fotosDeItem, MAX_FOTOS_ITEM, precioCambiado, faltantes, pesos, numeroTexto, leerNumero, fechaTexto,
  buscarPresupuestos, ajustesDe, aplicarGeneral, cuentaPorEstado, filtrarPorEstado, gruposDeOpciones, opcionDe,
  LISTAS, SIN_FAMILIA, MAX_CONDICIONES, MAX_CONTACTO,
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
const Cuenta = ({ texto, valor, fuerte = false }) => (
  <div className={`flex justify-between gap-2 py-0.5 ${fuerte ? "text-[15px] font-bold border-t border-gypi-border mt-1 pt-1" : "text-[13px]"}`}>
    <span>{texto}</span><span className="whitespace-nowrap">{valor}</span>
  </div>
);

/** Una caja con título (las del panel de la derecha y las pestañas del celular). */
const Caja = ({ titulo, children, etiqueta, className = "" }) => (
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
function Item({ item, numero, articulos, familias, opciones = [], aj, abierto, onAbrir, onCambio, onQuitar, onConfirmar }) {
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
function ValoresGenerales({ aj, costoHora, items, onCambio, onAplicar }) {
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
const VISTAS = [
  { id: "items", texto: "Ítems" },
  { id: "datos", texto: "Cliente y valores" },
  { id: "total", texto: "Total y PDF" },
];

/** El presupuesto abierto: ítems a la izquierda y, a la derecha, cliente, valores, total y exportes. */
function Editor({ id, articulos, costoHora, clientes, onAgenda, pantallaCompleta = false, onVolver, onAbrir, onSucio, onPrecioConfirmado }) {
  const toast = useToast();
  const [original, setOriginal] = useState(null);
  const [p, setP] = useState(null);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [abierto, setAbierto] = useState(null);
  const [nuevoItem, setNuevoItem] = useState(null);
  const [empresa, setEmpresa] = useState(null);
  const [ocupado, setOcupado] = useState(null);
  const [vista, setVista] = useState("items");
  const [puedeEliminar, setPuedeEliminar] = useState(false);
  const [enPlan, setEnPlan] = useState(null);

  const datosDe = useCallback((pr) => ({
    cliente: pr.cliente || "", cliente_id: pr.cliente_id ?? null, fecha: pr.fecha, estado: pr.estado || "borrador",
    items: pr.items || [], ajustes: ajustesDe(pr.ajustes, costoHora),
  }), [costoHora]);
  useEffect(() => {
    let vivo = true;
    pedir(`/api/presupuestos?id=${id}`)
      .then((d) => {
        if (!vivo) return;
        const datos = datosDe(d.presupuesto);
        setOriginal({ ...d.presupuesto, ...datos });
        setP(datos);
        setEmpresa(d.empresa || null);
        setPuedeEliminar(!!d.puede_eliminar);
        setEnPlan(d.en_plan ?? null);
        setAbierto(datos.items[0]?.id || null);
      })
      .catch((e) => vivo && setError(e.message));
    return () => { vivo = false; };
  }, [id, datosDe]);

  const comparable = (x) => JSON.stringify({ cliente: x.cliente, cliente_id: x.cliente_id, fecha: x.fecha, estado: x.estado, items: x.items, ajustes: x.ajustes });
  const sucio = useMemo(() => !!(p && original) && comparable(p) !== comparable(original), [p, original]);
  useEffect(() => { onSucio?.(sucio); }, [sucio, onSucio]);
  // Que no se pierda lo cargado al cerrar la pestaña
  useEffect(() => {
    if (!sucio) return undefined;
    const avisar = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [sucio]);

  const opciones = useMemo(() => (p ? gruposDeOpciones(p.items).map((g) => g.nombre) : []), [p]);
  const familias = useMemo(() => [...new Set(articulos.map((a) => a.familia).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es")), [articulos]);
  const totales = useMemo(() => (p ? totalesPresupuesto(p, costoHora) : null), [p, costoHora]);
  const avisos = useMemo(() => (p ? faltantes(p, costoHora) : []), [p, costoHora]);

  const cambiarItem = (itemId, campos) => setP((prev) => ({ ...prev, items: prev.items.map((it) => (it.id === itemId ? { ...it, ...campos } : it)) }));
  const cambiarAjustes = (campos) => setP((prev) => ({ ...prev, ajustes: { ...prev.ajustes, ...campos } }));
  const aplicarATodos = async (campo) => {
    const nombre = campo === "rentabilidad" ? "la rentabilidad" : "el descuento";
    if (!(await confirmar(`Los ítems que tienen ${nombre} propio pasan a usar ${nombre} general. ¿Seguir?`, { titulo: "Aplicar a todos los ítems", boton: "Aplicar" }))) return;
    setP((prev) => ({ ...prev, items: aplicarGeneral(prev.items, campo) }));
  };
  const quitarItem = async (it) => {
    const cuantos = LISTAS.reduce((s, l) => s + (it[l]?.length || 0), 0);
    if (!(await confirmar(`¿Quitar el ítem "${it.nombre || "sin nombre"}" con sus ${cuantos} renglones?`, { titulo: "Quitar ítem", boton: "Quitar", peligro: true }))) return;
    setP((prev) => ({ ...prev, items: prev.items.filter((x) => x.id !== it.id) }));
  };
  const agregarItem = () => {
    const it = itemNuevo(nuevoItem.trim());
    setP((prev) => ({ ...prev, items: [...prev.items, it] }));
    setAbierto(it.id);
    setNuevoItem(null);
    setVista("items");
  };
  // ✓ Confirmar precio: queda como el último precio del artículo
  const confirmarPrecio = async (r) => {
    if (!(await confirmar(`${pesos(r.precio)} va a quedar como el último precio de "${r.nombre}" para toda la empresa (Stock, costo de las OT nuevas y próximos presupuestos). ¿Confirmar?`, { titulo: "Confirmar precio", boton: "Confirmar" }))) return null;
    try {
      const d = await pedir("/api/presupuestos", conCuerpo("POST", { accion: "confirmar_precio", presupuesto_id: id, sku: r.sku, precio: r.precio }));
      onPrecioConfirmado?.(r.sku, { precio: d.precio, fecha: d.fecha });
      toast.success(`Precio de ${r.sku} confirmado`);
      return d.fecha;
    } catch (e) {
      setError(e.message);
      return null;
    }
  };

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    try {
      const d = await pedir("/api/presupuestos", conCuerpo("PATCH", {
        id, cliente: p.cliente.trim(), cliente_id: p.cliente_id, fecha: p.fecha, estado: p.estado, ajustes: p.ajustes,
        items: p.items.map((it) => ({ ...it, nombre: it.nombre.trim() })),
      }));
      // Sin la 235 el enlace con la agenda no se guarda: queda el de pantalla para no marcar cambios
      const datos = datosDe({ cliente_id: p.cliente_id, ...d.presupuesto });
      setOriginal({ ...d.presupuesto, ...datos });
      setP(datos);
      setAviso(d.aviso || null);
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
  // ⬇ Resumen, cómputo en PDF o Excel, con lo que se ve en pantalla (aunque no esté guardado)
  const exportar = async (formato) => {
    setOcupado(formato);
    setError(null);
    try {
      if (formato === "resumen") {
        const { descargarResumen } = await import("../lib/presupuestoResumen");
        await descargarResumen({ ...p, codigo: original.codigo }, { costoHora, empresa });
      } else {
        const { descargarComputo } = await import("../lib/presupuestoExportar");
        await descargarComputo({ ...p, codigo: original.codigo }, formato, { costoHora, empresa: empresa?.nombre_corto || empresa?.nombre || "", marca: empresa });
      }
    } catch (e) {
      setError(`No se pudo armar el ${formato === "xlsx" ? "Excel" : "PDF"}: ${e.message}`);
    } finally {
      setOcupado(null);
    }
  };
  // ⧉ Nueva versión: copia guardada con el número de versión que sigue; la anterior no se toca
  const nuevaVersion = async () => {
    if (sucio) { setError("Guardá los cambios antes de armar una versión nueva."); return; }
    if (!(await confirmar(`Se arma una copia de ${original.codigo} con el número de versión que sigue, para cambiarla sin perder esta. ¿Seguir?`, { titulo: "Nueva versión", boton: "Armar versión" }))) return;
    setOcupado("version");
    setError(null);
    try {
      const d = await pedir("/api/presupuestos", conCuerpo("POST", { accion: "nueva_version", id }));
      toast.success(`${d.presupuesto.codigo} armado`);
      onAbrir(d.presupuesto.id);
    } catch (e) {
      setError(e.message);
      setOcupado(null);
    }
  };

  // 🗑 Eliminar (11/12): solo Dueño y Administración, con confirmación; es definitivo
  const eliminar = async () => {
    const mensaje = `Se elimina ${original.codigo}${original.cliente ? ` (${original.cliente})` : ""} para siempre, con sus ítems y fotos. Las otras versiones no se tocan. ¿Eliminar?`;
    if (!(await confirmar(mensaje, { titulo: "Eliminar presupuesto", boton: "Eliminar", peligro: true }))) return;
    setOcupado("eliminar");
    setError(null);
    try {
      await pedir(`/api/presupuestos?id=${id}`, { method: "DELETE" });
      toast.success(`${original.codigo} eliminado`);
      onSucio?.(false);
      onVolver();
    } catch (e) {
      setError(e.message);
      setOcupado(null);
    }
  };

  if (error && !p) return <div className="p-4"><div role="alert" className="text-gypi-red text-[14px] mb-3">{error}</div><button className="g-btn g-btn-secondary" onClick={onVolver}>← Presupuestos</button></div>;
  if (!p) return <div className="flex-1 flex items-center justify-center py-10"><Spinner /></div>;
  const estado = ESTADOS[p.estado] || ESTADOS.borrador;
  const verEn = (v) => `${vista === v ? "flex" : "hidden"} lg:flex flex-col gap-3`;
  const nombreResumen = `${original.codigo}-${p.cliente.trim() || "Cliente"}.pdf`;

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Arriba: volver, código, cliente y estado */}
      <div className="shrink-0 px-[18px] pt-2 pb-2 border-b border-gypi-border flex items-center gap-2">
        <button type="button" onClick={volver} aria-label="Volver a Presupuestos"
          className="w-11 h-11 shrink-0 rounded-lg bg-transparent border border-gypi-border cursor-pointer text-gypi-text text-[18px]">←</button>
        <div className="flex-1 min-w-0">
          <h2 className="m-0 font-heading text-[19px] font-extrabold whitespace-nowrap">{original.codigo}</h2>
          <div className="text-[13px] text-gypi-dim truncate">{p.cliente.trim() || "Sin cliente"} · {fechaTexto(p.fecha)}</div>
        </div>
        <Badge variant={estado.variante}>{estado.texto}</Badge>
      </div>
      {/* Celular: una parte a la vez */}
      <div role="tablist" aria-label="Partes del presupuesto" className="lg:hidden shrink-0 px-[18px] pt-2 flex gap-2 overflow-x-auto">
        {VISTAS.map((v) => (
          <Chip key={v.id} role="tab" aria-selected={vista === v.id} active={vista === v.id} onClick={() => setVista(v.id)} className="shrink-0">{v.texto}</Chip>
        ))}
      </div>
      {(error || aviso) && (
        <div className="shrink-0 px-[18px] pt-2">
          {error && <div role="alert" className="p-3 rounded-[10px] bg-gypi-red/10 text-gypi-red text-[14px]">{error}</div>}
          {aviso && <div role="status" className="p-3 rounded-[10px] bg-gypi-amber/10 text-gypi-amber-ink text-[14px]">{aviso}</div>}
        </div>
      )}

      {/* Celular: una columna que se desplaza. Computadora: dos columnas, cada una con su desplazamiento */}
      <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-4 px-[18px] lg:pr-0 text-gypi-text w-full max-w-[1600px] mx-auto">
        <div className={`${vista === "items" ? "block" : "hidden"} lg:block lg:overflow-y-auto lg:min-h-0 pt-3 pb-6 lg:pr-1`}>
          {!p.items.length && <p className="text-[14px] text-gypi-dim">Empezá con ＋ Nuevo ítem: cada ambiente o mueble (Cocina, Vestidor suite…) es un ítem con sus materiales.</p>}
          {p.items.map((it, i) => (
            <Item key={it.id} item={it} numero={i + 1} articulos={articulos} familias={familias} opciones={opciones} aj={totales.ajustes} abierto={abierto === it.id}
              onAbrir={() => setAbierto(abierto === it.id ? null : it.id)} onCambio={(c) => cambiarItem(it.id, c)} onQuitar={() => quitarItem(it)} onConfirmar={confirmarPrecio} />
          ))}
          <button type="button" className="g-btn g-btn-secondary w-full" onClick={() => setNuevoItem("")}>＋ Nuevo ítem</button>
        </div>

        <aside aria-label="Datos y total del presupuesto" className="lg:overflow-y-auto lg:min-h-0 pt-3 pb-6 lg:pr-[18px] flex flex-col gap-3">
          <div className={verEn("datos")}>
            <Caja titulo="Cliente">
              <ClientePresupuesto clientes={clientes} cliente={p.cliente} clienteId={p.cliente_id} onAgenda={onAgenda}
                onElegir={(c) => setP((prev) => ({ ...prev, cliente: c.nombre, cliente_id: c.cliente_id }))} />
              <div className="grid grid-cols-2 gap-2 mt-3">
                <label className="flex flex-col gap-1 text-[12px] text-gypi-dim">Fecha
                  <input className="g-input" type="date" value={p.fecha} onChange={(e) => e.target.value && setP({ ...p, fecha: e.target.value })} />
                </label>
                <label className="flex flex-col gap-1 text-[12px] text-gypi-dim">Estado
                  <select className="g-input" value={p.estado} onChange={(e) => setP({ ...p, estado: e.target.value })}>
                    {Object.entries(ESTADOS).map(([k, v]) => <option key={k} value={k}>{v.texto}</option>)}
                  </select>
                </label>
              </div>
            </Caja>
            <ValoresGenerales aj={totales.ajustes} costoHora={costoHora} items={p.items} onCambio={cambiarAjustes} onAplicar={aplicarATodos} />
          </div>

          <div className={verEn("total")}>
            <Caja titulo="Total" etiqueta="Total del presupuesto">
              {totales.items.map((it, i) => (
                <Cuenta key={it.id} texto={`${i + 1}. ${it.nombre || "Ítem sin nombre"}${it.opcion ? ` (opción: ${it.opcion})` : ""}`} valor={pesos(it.total)} />
              ))}
              {totales.opciones.length > 0 && <p className="m-0 mt-1 text-[12px] text-gypi-dim">Con opciones, el total cuenta la primera de cada una.</p>}
              <Cuenta texto="Subtotal sin IVA" valor={pesos(totales.neto)} fuerte />
              <Cuenta texto={`IVA ${numeroTexto(totales.ajustes.iva)} %`} valor={pesos(totales.iva)} />
              <Cuenta texto="Total del presupuesto" valor={pesos(totales.total)} fuerte />
              {totales.opciones.length > 1 && totales.opciones.map((o) => (
                <Cuenta key={o.ids.join("|")} texto={`Total con ${o.nombres.join(" + ")}`} valor={pesos(o.total)} />
              ))}
              <p className="m-0 mt-1 text-[12px] text-gypi-dim">Costo directo {pesos(totales.costo)} · ganancia {pesos(totales.ganancia)} (sin IVA).</p>
              {avisos.length > 0 && (
                <ul aria-label="Lo que falta completar" className="mt-2 mb-0 pl-5 text-[13px] text-gypi-amber-ink">
                  {avisos.map((a) => <li key={a}>{a}</li>)}
                </ul>
              )}
            </Caja>
            {/* A1 (manual de gerencia): del presupuesto aprobado al Plan de trabajo, ligado a su OT */}
            <Caja titulo="Plan de trabajo" etiqueta="Pasar al Plan de trabajo">
              <PasarAlPlan id={id} ot={p.ajustes.ot || null} enPlan={enPlan} aprobado={original.estado === "aprobado"} sucio={sucio}
                onLigado={(d) => {
                  const ligar = (x) => ({ ...x, ajustes: { ...x.ajustes, ot: d.ot, ot_at: d.ot_at } });
                  setOriginal(ligar);
                  setP(ligar);
                  setEnPlan(d.en_plan ?? null);
                  toast.success(`Ligado a la OT ${d.ot}`);
                }} />
            </Caja>
            <Caja titulo="Para el cliente" etiqueta="Resumen para el cliente">
              <p className="m-0 mb-2 text-[12px] text-gypi-dim">Cada ítem con su descripción y su precio final (con IVA), sin costos ni rentabilidad. El contacto y las condiciones pasan solos al próximo presupuesto.</p>
              <button type="button" className="g-btn g-btn-primary w-full" disabled={!!ocupado} onClick={() => exportar("resumen")}>
                {ocupado === "resumen" ? "Armando…" : `⬇ ${nombreResumen}`}
              </button>
              <label className="flex flex-col gap-1 mt-3 text-[12px] text-gypi-dim">Contacto (un dato por renglón; el CUIT de la empresa va solo)
                <textarea className="g-input min-h-[64px]" value={p.ajustes.contacto ?? ""} maxLength={MAX_CONTACTO} placeholder={"Tel: 351…\nMail: …"}
                  onChange={(e) => cambiarAjustes({ contacto: e.target.value })} />
              </label>
              <label className="flex flex-col gap-1 mt-2 text-[12px] text-gypi-dim">Condiciones (un renglón cada una)
                <textarea className="g-input min-h-[80px]" value={p.ajustes.condiciones ?? ""} maxLength={MAX_CONDICIONES}
                  onChange={(e) => cambiarAjustes({ condiciones: e.target.value })} />
              </label>
            </Caja>
            <Caja titulo="Para la oficina" etiqueta="Cómputo y versiones">
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className="g-btn g-btn-secondary" disabled={!!ocupado} onClick={() => exportar("pdf")}>{ocupado === "pdf" ? "Armando…" : "⬇ Cómputo PDF"}</button>
                <button type="button" className="g-btn g-btn-secondary" disabled={!!ocupado} onClick={() => exportar("xlsx")}>{ocupado === "xlsx" ? "Armando…" : "⬇ Cómputo Excel"}</button>
                <button type="button" className="g-btn g-btn-secondary col-span-2" disabled={!!ocupado} onClick={nuevaVersion}>{ocupado === "version" ? "Armando…" : "⧉ Nueva versión"}</button>
                {puedeEliminar && (
                  <button type="button" className="g-btn g-btn-danger col-span-2" disabled={!!ocupado} onClick={eliminar}>{ocupado === "eliminar" ? "Eliminando…" : "🗑 Eliminar presupuesto"}</button>
                )}
              </div>
            </Caja>
          </div>
        </aside>
      </div>

      {/* Abajo, siempre a mano: el total y Guardar */}
      <div className={`shrink-0 border-t border-gypi-border bg-gypi-surface px-[18px] pt-2 ${pantallaCompleta ? "safe-bottom" : "pb-2"}`}>
        <div className="w-full max-w-[1600px] mx-auto flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <div className="text-[12px] text-gypi-dim">Total con IVA{totales.opciones.length > 1 ? " (primera opción)" : ""}</div>
            <div className="font-heading text-[19px] font-extrabold whitespace-nowrap">{pesos(totales.total)}</div>
          </div>
          {sucio && <span className="hidden md:inline text-[13px] text-gypi-amber-ink font-semibold">Cambios sin guardar</span>}
          <button type="button" className="g-btn g-btn-primary min-w-[130px]" disabled={!sucio || guardando} onClick={guardar}>
            {guardando ? "Guardando…" : sucio ? "Guardar" : "Guardado ✓"}
          </button>
        </div>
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

/** ＋ Nuevo presupuesto: código (número editable), cliente de la agenda y fecha. */
function NuevoPresupuesto({ siguiente, existentes = [], clientes, onAgenda, onCreado, onClose }) {
  const [fecha, setFecha] = useState(hoyArg());
  const sugerido = (f) => codigoSugerido({ anio: Number(f.slice(0, 4)), numero: siguiente?.numero || 1 });
  // El código se sugiere solo (P-Año-N°-1) y se puede cambiar; si no lo tocaron, sigue al año de la fecha
  const [codigo, setCodigo] = useState(() => sugerido(hoyArg()));
  const [tocado, setTocado] = useState(false);
  const [cliente, setCliente] = useState({ nombre: "", cliente_id: null });
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const leido = validarCodigoNuevo(codigo, existentes);
  const valido = !leido.error;
  const cambiarFecha = (f) => {
    setFecha(f);
    if (!tocado) setCodigo(sugerido(f));
  };
  const crear = async (e) => {
    e.preventDefault();
    if (!valido) return;
    setEnviando(true);
    setError(null);
    try {
      const d = await pedir("/api/presupuestos", conCuerpo("POST", { codigo: leido.codigo, cliente: cliente.nombre.trim(), cliente_id: cliente.cliente_id, fecha }));
      onCreado(d.presupuesto);
    } catch (err) {
      setError(err.message);
      setEnviando(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="Nuevo presupuesto">
      <form onSubmit={crear} className="flex flex-col gap-3">
        <div className="flex flex-col gap-1 text-[13px] text-gypi-dim">
          <span>Cliente</span>
          <ClientePresupuesto clientes={clientes} cliente={cliente.nombre} clienteId={cliente.cliente_id} onAgenda={onAgenda} autoFocus
            onElegir={(c) => setCliente({ nombre: c.nombre, cliente_id: c.cliente_id })} />
        </div>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <label className="flex flex-col gap-1 text-[13px] text-gypi-dim">Código (sugerido, lo podés cambiar)
            <input className="g-input font-bold" value={codigo} maxLength={30} autoCapitalize="characters" spellCheck={false}
              aria-invalid={!valido} aria-describedby="codigo-ayuda"
              onChange={(e) => { setTocado(true); setCodigo(e.target.value.toUpperCase()); }} />
          </label>
          <label className="flex flex-col gap-1 text-[13px] text-gypi-dim">Fecha
            <input className="g-input" type="date" value={fecha} onChange={(e) => e.target.value && cambiarFecha(e.target.value)} />
          </label>
        </div>
        <div id="codigo-ayuda" className={`-mt-1 text-[12px] ${valido ? "text-gypi-dim" : "text-gypi-red"}`}>
          {valido ? "P-Año-Número-Versión. Ej.: P-2027-225-1 = año 2027, presupuesto 225, 1.ª versión." : leido.error}
        </div>
        {error && <div role="alert" className="text-[13px] text-gypi-red">{error}</div>}
        <button type="submit" className="g-btn g-btn-primary" disabled={!valido || enviando}>{enviando ? "Creando…" : cliente.nombre ? "Crear presupuesto" : "Crear sin cliente por ahora"}</button>
      </form>
    </Modal>
  );
}

export default function PresupuestosScreen({ onCerrar = null, buscarInicial = "" }) {
  const [lista, setLista] = useState(null);
  const [siguiente, setSiguiente] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [error, setError] = useState(null);
  // buscarInicial: viene de 🤝 Comercial → Clientes → "Ver sus presupuestos"
  const [buscar, setBuscar] = useState(buscarInicial || "");
  const [filtro, setFiltro] = useState("todos");
  const [nuevo, setNuevo] = useState(false);
  const [abierto, setAbierto] = useState(null);
  const [datos, setDatos] = useState(null);
  const [clientes, setClientes] = useState(null);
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
    if (abierto === null || datos) return;
    pedir("/api/presupuestos?articulos=1").then((d) => setDatos({ articulos: d.articulos || [], costoHora: d.costo_hora ?? null })).catch((e) => setError(e.message));
  }, [abierto, datos]);
  // La agenda de clientes, una vez: al crear o abrir un presupuesto
  useEffect(() => {
    if ((abierto === null && !nuevo) || clientes) return;
    pedir("/api/presupuestos?clientes=1").then((d) => setClientes(d.clientes || [])).catch(() => setClientes([]));
  }, [abierto, nuevo, clientes]);
  // Un cliente nuevo o con datos corregidos queda en la lista sin volver a pedirla
  const enAgenda = useCallback((c) => {
    setClientes((prev) => {
      const resto = (prev || []).filter((x) => x.clave !== c.clave && !(c.cliente_id && x.cliente_id === c.cliente_id));
      return [...resto, c].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    });
  }, []);
  // Un precio confirmado pasa a ser el último del artículo también acá
  const precioConfirmado = useCallback((sku, ultimo) => {
    setDatos((prev) => prev && ({ ...prev, articulos: prev.articulos.map((a) => (a.sku === sku ? { ...a, ultimo } : a)) }));
  }, []);

  const cuenta = useMemo(() => cuentaPorEstado(lista || []), [lista]);
  const visibles = useMemo(() => filtrarPorEstado(buscarPresupuestos(lista || [], buscar), filtro), [lista, buscar, filtro]);

  let cuerpo;
  if (abierto !== null) {
    cuerpo = datos
      ? <Editor key={abierto} id={abierto} clientes={clientes} pantallaCompleta={!!onCerrar} onAgenda={enAgenda} onAbrir={(nuevoId) => { marcarSucio(false); setAbierto(nuevoId); cargar(); }} articulos={datos.articulos} costoHora={datos.costoHora} onPrecioConfirmado={precioConfirmado} onSucio={marcarSucio} onVolver={() => { marcarSucio(false); setAbierto(null); cargar(); }} />
      : <div className="flex-1 flex items-center justify-center py-10"><Spinner /></div>;
  } else {
    cuerpo = (
      <div className="flex-1 overflow-y-auto px-[18px] pt-3 pb-28 text-gypi-text w-full max-w-[1200px] mx-auto">
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <p className="m-0 flex-1 min-w-[220px] text-[13px] text-gypi-dim">Cada presupuesto tiene su código, su cliente de la agenda, sus ítems y los materiales de cada ítem con el último precio cargado.</p>
          <button type="button" className="g-btn g-btn-primary" disabled={!!aviso || lista === null} onClick={() => setNuevo(true)}>＋ Nuevo presupuesto</button>
        </div>
        {aviso && <div role="status" className="p-3 mb-3 rounded-[10px] bg-gypi-amber/10 text-gypi-amber-ink text-[14px]">{aviso}</div>}
        {error && <div role="alert" className="p-3 mb-3 rounded-[10px] bg-gypi-red/10 text-gypi-red text-[14px]">{error}</div>}
        {lista === null && !error && <div className="flex justify-center py-10"><Spinner /></div>}
        {lista?.length > 0 && (
          <div className="flex flex-col md:flex-row md:items-center gap-2 mb-2">
            <input className="g-input w-full md:max-w-[360px]" aria-label="Buscar presupuesto" placeholder="Buscar por código o cliente" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
            <div role="group" aria-label="Filtrar por estado" className="flex gap-2 overflow-x-auto pb-1">
              <Chip active={filtro === "todos"} onClick={() => setFiltro("todos")} className="shrink-0">Todos ({cuenta.todos})</Chip>
              {Object.entries(ESTADOS).map(([k, v]) => (
                <Chip key={k} active={filtro === k} onClick={() => setFiltro(k)} className="shrink-0">{v.texto} ({cuenta[k]})</Chip>
              ))}
            </div>
          </div>
        )}
        {lista?.length === 0 && !aviso && <p className="text-[14px] text-gypi-dim">Todavía no hay presupuestos. Tocá ＋ Nuevo presupuesto para armar el primero.</p>}
        {visibles.length > 0 && (
          <div aria-hidden="true" className="hidden md:grid grid-cols-[170px_minmax(0,1fr)_110px_120px_160px] gap-3 px-3 pb-1 text-[12px] text-gypi-dim font-semibold uppercase">
            <span>Código</span><span>Cliente</span><span>Fecha</span><span>Estado</span><span className="text-right">Total</span>
          </div>
        )}
        <ul aria-label="Presupuestos" className="list-none p-0 m-0 flex flex-col gap-2">
          {visibles.map((p) => {
            const estado = ESTADOS[p.estado] || ESTADOS.borrador;
            return (
              <li key={p.id}>
                <button type="button" onClick={() => setAbierto(p.id)}
                  className="w-full min-h-[56px] text-left rounded-[12px] border border-gypi-border bg-gypi-surface px-3 py-2 cursor-pointer text-gypi-text font-body flex items-center gap-3 md:grid md:grid-cols-[170px_minmax(0,1fr)_110px_120px_160px]">
                  <span className="flex-1 min-w-0 md:contents">
                    <span className="block font-bold text-[15px] md:whitespace-nowrap"><span className="md:hidden">{p.codigo} · {p.cliente || "Sin cliente"}</span><span className="hidden md:inline">{p.codigo}</span></span>
                    <span className="hidden md:block text-[14px] truncate">{p.cliente || "Sin cliente"}</span>
                    <span className="block text-[12px] text-gypi-dim md:text-[13px]">{fechaTexto(p.fecha)}{p.version > 0 ? ` · versión ${p.version}` : ""}<span className="md:hidden">{p.actualizado_nombre ? ` · ${p.actualizado_nombre}` : ""}</span></span>
                  </span>
                  <span className="hidden md:block"><Badge variant={estado.variante}>{estado.texto}</Badge></span>
                  <span className="flex flex-col items-end gap-1">
                    <span className="font-bold text-[14px] whitespace-nowrap">{pesos(p.total)}</span>
                    <span className="md:hidden"><Badge variant={estado.variante}>{estado.texto}</Badge></span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {lista?.length > 0 && !visibles.length && <p className="text-[14px] text-gypi-dim">{buscar.trim() ? `Ninguno coincide con «${buscar}».` : "No hay presupuestos en ese estado."}</p>}
      </div>
    );
  }

  const contenido = (
    <>
      {cuerpo}
      {nuevo && <NuevoPresupuesto siguiente={siguiente} existentes={lista || []} clientes={clientes} onAgenda={enAgenda} onClose={() => setNuevo(false)} onCreado={(p) => { setNuevo(false); setAbierto(p.id); cargar(); }} />}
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
