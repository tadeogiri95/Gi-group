// app/components/minuta/Campos.jsx — los campos de un renglón de la minuta:
// caja con sugerencias, semáforo, cliente y proyecto, tipo de feedback e instaladores.
import { useEffect, useId, useMemo, useState } from "react";
import { SEMAFOROS, listaInstaladores, textoInstaladores, datosDeOt } from "../../lib/minutas";
import { Chip } from "../ui";
import { textoRenglonOt } from "../../lib/nombreOt";
import { MAX_SUGERENCIAS, OTRO, normal } from "./comun";

/**
 * Caja de texto que sugiere de una lista y deja escribir lo que no está.
 * Con el teclado: ↓ / ↑ recorren las opciones, Enter elige y Esc cierra.
 * nuevo: { texto: (q) => string, onNuevo: (q) => void } agrega al final la
 * opción de dar de alta lo escrito cuando no está en la lista.
 */
export function Sugerencias({ label, value, onChange, opciones, onElegir, placeholder = "", disabled = false, nuevo = null }) {
  const [abierto, setAbierto] = useState(false);
  const [activa, setActiva] = useState(-1);
  const idLista = useId();
  const lista = useMemo(() => {
    const q = normal(value).trim();
    if (!q) return [];
    const l = opciones.filter((o) => normal(`${o.label} ${o.detalle || ""}`).includes(q)).slice(0, MAX_SUGERENCIAS);
    if (nuevo && !opciones.some((o) => normal(o.label).trim() === q)) {
      l.push({ valor: "__nuevo", label: nuevo.texto(String(value).trim()), esNuevo: true });
    }
    return l;
  }, [value, opciones, nuevo]);
  useEffect(() => { setActiva(-1); }, [value]);
  const elegir = (o) => {
    if (o.esNuevo) nuevo.onNuevo(String(value).trim());
    else onElegir(o);
    setAbierto(false);
    setActiva(-1);
  };
  const visible = abierto && lista.length > 0;
  function tecla(e) {
    if (e.key === "Escape") { setAbierto(false); return; }
    if (!lista.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setAbierto(true); setActiva((i) => (i + 1) % lista.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setAbierto(true); setActiva((i) => (i <= 0 ? lista.length - 1 : i - 1)); }
    else if (e.key === "Enter" && visible && activa >= 0) { e.preventDefault(); elegir(lista[activa]); }
  }
  return (
    <div className="relative">
      <input
        className="g-input w-full"
        aria-label={label}
        role="combobox"
        aria-expanded={visible}
        aria-controls={idLista}
        aria-autocomplete="list"
        aria-activedescendant={visible && activa >= 0 ? `${idLista}-${activa}` : undefined}
        placeholder={placeholder || label}
        value={value || ""}
        disabled={disabled}
        onChange={(e) => { onChange(e.target.value); setAbierto(true); }}
        onKeyDown={tecla}
        onFocus={() => setAbierto(true)}
        onBlur={() => setTimeout(() => setAbierto(false), 150)}
      />
      {visible && (
        <ul id={idLista} role="listbox" aria-label={`Sugerencias de ${label}`} className="absolute z-20 left-0 right-0 mt-1 max-h-64 overflow-auto rounded-lg border border-gypi-border bg-gypi-bg shadow-lg list-none p-1 m-0">
          {lista.map((o, i) => (
            <li key={o.valor} id={`${idLista}-${i}`} role="option" aria-selected={i === activa}
              onMouseDown={(e) => e.preventDefault()} onClick={() => elegir(o)} onMouseEnter={() => setActiva(i)}
              className={`cursor-pointer px-2 py-2 rounded-md text-[14px] min-h-[44px] ${i === activa ? "bg-gypi-surf-hi" : ""} ${o.esNuevo ? "text-gypi-cyan font-semibold" : "text-gypi-text"}`}>
              <span className={o.esNuevo ? "" : "font-semibold"}>{o.label}</span>
              {o.detalle && <span className="block text-[12px] text-gypi-mute">{o.detalle}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Con un botón adentro va como div: un <label> le pondría su texto de nombre
export function Campo({ label, children, ancho = false, div = false }) {
  const Tag = div ? "div" : "label";
  return (
    <Tag className={`flex flex-col gap-1 text-[12px] text-gypi-mute ${ancho ? "sm:col-span-2" : ""}`}>
      <span>{label}</span>
      {children}
    </Tag>
  );
}

/** Los tres colores del estado. */
export function Semaforo({ value, onChange, disabled }) {
  return (
    <div role="group" aria-label="Estado" className="flex gap-1">
      {SEMAFOROS.map((s) => (
        <button key={s.id} type="button" disabled={disabled} aria-pressed={value === s.id} aria-label={s.label}
          onClick={() => onChange(value === s.id ? null : s.id)}
          className={`min-h-[44px] flex-1 rounded-lg border text-[13px] cursor-pointer ${value === s.id ? "border-gypi-text bg-gypi-surf-hi font-bold" : "border-gypi-border bg-transparent"}`}>
          {s.punto} {s.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Diseño y técnica: el primer eslabón, muchas veces sin OT todavía
 * (presupuesto, diseño, relevamiento). Se elige la OT si ya existe; si no,
 * el cliente (o se agrega uno nuevo) y se escribe el proyecto.
 */
export function ClienteProyecto({ it, cambiar, listas, disabled }) {
  const [buscar, setBuscar] = useState("");
  const clientes = useMemo(() => listas.clientes.map((c) => ({ valor: c, label: c })), [listas.clientes]);
  const nuevo = useMemo(() => ({
    texto: (q) => `＋ Agregar nuevo cliente "${q}"`,
    onNuevo: (q) => { cambiar({ cliente: q }); listas.agregarCliente(q); },
  }), [cambiar, listas]);
  return (
    <>
      <Campo label="OT (si ya tiene)" div>
        {it.ot ? (
          <div className="flex items-center gap-2 min-h-[44px]">
            <span className="text-[14px] font-semibold flex-1 min-w-0">{textoRenglonOt(it, listas?.porOt)}{it.division ? ` · ${it.division}` : ""}</span>
            {!disabled && <button type="button" className="min-h-[44px] px-2 bg-transparent border-none text-gypi-red-ink cursor-pointer text-[13px]" onClick={() => cambiar({ ot: null, division: null })}>✕ Quitar</button>}
          </div>
        ) : (
          <Sugerencias label="OT (si ya tiene)" value={buscar} disabled={disabled} opciones={listas.ots}
            onChange={setBuscar} onElegir={(o) => { setBuscar(""); cambiar(datosDeOt(o.dato)); }} placeholder="Sin OT todavía: dejalo vacío" />
        )}
      </Campo>
      <Campo label="Cliente" div>
        <Sugerencias label="Cliente" value={it.cliente || ""} disabled={disabled} opciones={clientes} nuevo={nuevo}
          onChange={(v) => cambiar({ cliente: v })} onElegir={(o) => cambiar({ cliente: o.label })} placeholder="Buscá o agregá el cliente" />
      </Campo>
      <Campo label="Proyecto">
        <input className="g-input w-full" aria-label="Proyecto" value={it.proyecto || ""} maxLength={200} disabled={disabled} onChange={(e) => cambiar({ proyecto: e.target.value })} />
      </Campo>
    </>
  );
}

/** Tipo de feedback: los de siempre, los agregados y "Otro" para escribir uno nuevo que queda en la lista. */
export function TipoFeedback({ it, cambiar, listas, disabled }) {
  const [otro, setOtro] = useState(null);
  const tipos = it.tipo && !listas.tiposFeedback.includes(it.tipo) ? [...listas.tiposFeedback, it.tipo] : listas.tiposFeedback;
  const agregar = () => {
    const t = String(otro || "").trim();
    if (!t) return;
    cambiar({ tipo: t });
    listas.agregarTipoFeedback(t);
    setOtro(null);
  };
  return (
    <Campo label="Tipo" div>
      {otro === null ? (
        <select className="g-input w-full" aria-label="Tipo de feedback" value={it.tipo || ""} disabled={disabled}
          onChange={(e) => (e.target.value === OTRO ? setOtro("") : cambiar({ tipo: e.target.value || null }))}>
          <option value="">Elegí</option>
          {tipos.map((t) => <option key={t} value={t}>{t}</option>)}
          <option value={OTRO}>Otro…</option>
        </select>
      ) : (
        <div className="flex gap-1">
          <input className="g-input w-full" aria-label="Nuevo tipo de feedback" placeholder="Escribí el tipo" value={otro} maxLength={40} autoFocus
            onChange={(e) => setOtro(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); agregar(); } else if (e.key === "Escape") setOtro(null); }} />
          <button type="button" className="g-btn g-btn-primary" disabled={!otro.trim()} onClick={agregar}>Agregar</button>
          <button type="button" aria-label="Cancelar tipo nuevo" className="min-h-[44px] min-w-[44px] bg-transparent border-none text-gypi-mute cursor-pointer" onClick={() => setOtro(null)}>✕</button>
        </div>
      )}
    </Campo>
  );
}

/**
 * Instaladores de una instalación en curso: se tildan del equipo de
 * instaladores (empleados marcados como instalador) y con "Otro…" se escribe
 * a alguien de producción o nuevo.
 */
export function Instaladores({ it, cambiar, listas, disabled }) {
  const [otro, setOtro] = useState(null);
  const elegidos = listaInstaladores(it.datos?.instaladores);
  const poner = (lista) => cambiar({ datos: { ...it.datos, instaladores: textoInstaladores(lista) } });
  const alternar = (n) => poner(elegidos.includes(n) ? elegidos.filter((x) => x !== n) : [...elegidos, n]);
  const equipo = listas.instaladores || [];
  const extras = elegidos.filter((n) => !equipo.some((p) => p.label === n));
  const agregar = () => {
    const n = String(otro || "").trim();
    if (n) poner([...elegidos, n]);
    setOtro(null);
  };
  return (
    <Campo label="Instaladores" ancho div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Instaladores">
        {equipo.map((p) => (
          <Chip key={p.valor} active={elegidos.includes(p.label)} aria-pressed={elegidos.includes(p.label)} disabled={disabled} onClick={() => alternar(p.label)}>{p.label}</Chip>
        ))}
        {extras.map((n) => (
          <Chip key={n} active aria-pressed="true" aria-label={`Sacar a ${n}`} disabled={disabled} onClick={() => alternar(n)}>{n} ✕</Chip>
        ))}
        {otro === null ? (
          !disabled && <Chip onClick={() => setOtro("")}>＋ Otro…</Chip>
        ) : (
          <span className="flex gap-1 w-full">
            <input className="g-input w-full" aria-label="Otro instalador" placeholder="Nombre (de producción o nuevo)" value={otro} maxLength={60} autoFocus
              onChange={(e) => setOtro(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); agregar(); } else if (e.key === "Escape") setOtro(null); }} />
            <button type="button" className="g-btn g-btn-primary" disabled={!otro.trim()} onClick={agregar}>Agregar</button>
            <button type="button" aria-label="Cancelar otro instalador" className="min-h-[44px] min-w-[44px] bg-transparent border-none text-gypi-mute cursor-pointer" onClick={() => setOtro(null)}>✕</button>
          </span>
        )}
      </div>
      {!equipo.length && <span className="text-[12px] text-gypi-mute">No hay instaladores marcados en Equipo: usá "Otro…" o marcá "Es instalador" en la ficha de cada uno.</span>}
    </Campo>
  );
}
