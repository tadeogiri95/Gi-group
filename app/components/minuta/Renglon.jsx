// app/components/minuta/Renglon.jsx — 🔁 revisión de ayer y cada renglón de
// la minuta (completo, en el panel o corto en la lista).
import { useEffect, useState } from "react";
import { AREAS_FEEDBACK, ESTADOS_DYT, LISTO, URGENCIAS, VECES_A_GERENCIA, datosDeOt, textoSeguimiento } from "../../lib/minutas";
import { textoRevision, TIPOS_REVISION, ESTADO_PEDIDO, SECCION_REVISION } from "../../lib/minutasRevision";
import { Chip } from "../ui";
import { otCompleta, textoRenglonOt } from "../../lib/nombreOt";
import { resumenRenglon } from "../../lib/minutaVivo";
import { Sugerencias, Campo, Semaforo, ClienteProyecto, TipoFeedback, Instaladores } from "./Campos";

/**
 * 🔁 Revisión de ayer (155): lo que hay que mirar de la minuta anterior, ya
 * cargado. Se contesta con un toque: ¿se mitigó?, ¿se cumplió?, ¿se hizo?
 */
export function RevisionAyer({ items, cambiar, sacar, disabled, anterior, porOt = null }) {
  const rev = items.filter((it) => it.seccion === SECCION_REVISION);
  if (!rev.length) return null;
  const fechaAyer = rev[0]?.datos?.fecha_ayer || anterior;
  const contestadas = rev.filter((it) => it.datos?.resultado).length;
  return (
    <section className="g-card p-3 mb-3" aria-label="Revisión de ayer">
      <h2 className="text-[15px] font-bold m-0 mb-1">🔁 Revisión de la minuta anterior{fechaAyer ? <span className="text-[12px] font-normal text-gypi-mute"> · {fechaAyer.slice(8, 10)}/{fechaAyer.slice(5, 7)}</span> : null}</h2>
      <p className="text-[12px] text-gypi-mute m-0 mb-2">Contestadas {contestadas} de {rev.length}. Lo que siga abierto, sumalo abajo con "↩ Sigue abierto".</p>
      {TIPOS_REVISION.map((t) => {
        const l = rev.filter((it) => it.tipo === t.id);
        if (!l.length) return null;
        return (
          <div key={t.id} className="mb-2" role="group" aria-label={t.titulo}>
            <h3 className="text-[14px] font-bold m-0 mb-1">{t.titulo} <span className="font-normal text-[12px] text-gypi-mute">{t.pregunta}</span></h3>
            <div className="flex flex-col gap-1.5">
              {l.map((it) => {
                const res = it.datos?.resultado || null;
                const marcar = (v) => cambiar(it.id, { datos: { ...it.datos, resultado: res === v ? null : v } });
                const punto = it.semaforo === "rojo" ? "🔴 " : it.semaforo === "amarillo" ? "🟡 " : "";
                return (
                  <div key={it.id} className={`rounded-xl border p-2 ${res === "si" ? "border-gypi-green bg-gypi-green/5" : res === "no" ? "border-gypi-red bg-gypi-red/5" : "border-gypi-border"}`}>
                    <div className="text-[13px]">{t.id === "alerta" ? punto : ""}{textoRevision(it, porOt) || "Sin detalle"}</div>
                    <div className="text-[12px] text-gypi-mute">
                      {[it.responsable && `👤 ${it.responsable}`, it.fecha_objetivo && `📅 ${it.fecha_objetivo.slice(8, 10)}/${it.fecha_objetivo.slice(5, 7)}`, it.datos?.pedido_estado && `🛒 ${ESTADO_PEDIDO[it.datos.pedido_estado] || it.datos.pedido_estado}`, t.id === "compra" && !it.datos?.pedido_id && "🛒 no se creó pedido desde la minuta"].filter(Boolean).join(" · ")}
                    </div>
                    <div className="flex gap-1.5 mt-1">
                      <Chip active={res === "si"} disabled={disabled} color="var(--color-green)" onClick={() => marcar("si")}>{t.si}</Chip>
                      <Chip active={res === "no"} disabled={disabled} color="var(--color-red)" onClick={() => marcar("no")}>{t.no}</Chip>
                      {!disabled && <button type="button" aria-label={`Sacar de la revisión: ${textoRevision(it, porOt)}`} className="ml-auto min-h-[44px] min-w-[44px] bg-transparent border-none text-gypi-mute cursor-pointer" onClick={() => sacar(it.id)}>✕</button>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
}

/** Un renglón de una sección, con los campos que lleva esa sección. */
export function Renglon({ s, it, cambiar, sacar, listas, disabled, resolver = null, pedir = null, cabecera = null, resaltado = false, enPanel = false }) {
  const c = (campo) => s.campos.includes(campo);
  const datos = (k, v) => cambiar({ datos: { ...it.datos, [k]: v } });
  // Código · Cliente · Proyecto · Descripción, como en toda la app (02/11)
  const textoOt = it.ot ? textoRenglonOt(it, listas?.porOt) : it.proyecto || "";
  const falta = (campo) => s.obligatorios?.includes(campo) && !it[campo === "fecha" ? "fecha_objetivo" : campo] && (it.ot || it.proyecto || it.texto);
  return (
    <div className={`g-card p-3 mb-2 ${resaltado ? "border-2 border-gypi-amber shadow-md" : ""} ${it.resuelto_at ? "opacity-60" : ""}`}>
      {cabecera}
      {(textoSeguimiento(it) || it.datos?.gerencia || it.resuelto_at) && (
        <div className="flex flex-wrap gap-2 mb-2 text-[12px]">
          {textoSeguimiento(it) && <span className="text-gypi-amber-ink font-semibold">{textoSeguimiento(it)}</span>}
          {it.datos?.gerencia && <span className="text-gypi-red-ink font-semibold">🔴 {VECES_A_GERENCIA} días seguidos: lo toma Gerencia</span>}
          {it.resuelto_at && <span className="text-gypi-green-ink font-semibold">✓ Resuelto</span>}
        </div>
      )}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${enPanel ? "" : "lg:grid-cols-4"} gap-2`}>
        {c("articulo") && (
          <Campo label={s.texto} ancho>
            <Sugerencias label={s.texto} value={it.texto} disabled={disabled} opciones={listas.articulos}
              onChange={(v) => cambiar({ texto: v, datos: { ...it.datos, sku: null } })}
              onElegir={(o) => cambiar({ texto: o.label, datos: { ...it.datos, sku: o.valor } })} placeholder="Artículo del inventario o texto libre" />
          </Campo>
        )}
        {c("area") && s.id === "dyt" && (
          <Campo label="Estado">
            <select className="g-input w-full" aria-label="Estado del ítem" value={it.tipo || ""} disabled={disabled} onChange={(e) => cambiar({ tipo: e.target.value || null })}>
              {ESTADOS_DYT.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
            </select>
          </Campo>
        )}
        {c("ot") && s.id === "dyt" && <ClienteProyecto it={it} cambiar={cambiar} listas={listas} disabled={disabled} />}
        {c("ot") && s.id !== "dyt" && (
          <Campo label={s.id === "compra" ? "Para proyecto" : "OT o proyecto"} ancho={s.id !== "compra"}>
            <Sugerencias label={s.id === "compra" ? "Para proyecto" : "OT o proyecto"} value={textoOt} disabled={disabled} opciones={listas.ots}
              onChange={(v) => cambiar({ ot: null, proyecto: v })}
              onElegir={(o) => cambiar(datosDeOt(o.dato))} placeholder="Buscá la OT, el cliente o la obra" />
            {it.ot ? (
              <span className="text-[12px] text-gypi-mute">{[it.division, it.cliente].filter(Boolean).join(" · ")}</span>
            ) : s.id !== "compra" && (it.proyecto || "") !== "" ? (
              <input className="g-input w-full" aria-label="Cliente" placeholder="Cliente" value={it.cliente || ""} disabled={disabled} onChange={(e) => cambiar({ cliente: e.target.value })} />
            ) : null}
          </Campo>
        )}
        {c("semaforo") && (
          <Campo label="Estado" ancho div><Semaforo value={it.semaforo} disabled={disabled} onChange={(v) => cambiar({ semaforo: v })} /></Campo>
        )}
        {c("instaladores") && <Instaladores it={it} cambiar={cambiar} listas={listas} disabled={disabled} />}
        {s.id === "feedback" && (
          <>
            <TipoFeedback it={it} cambiar={cambiar} listas={listas} disabled={disabled} />
            <Campo label="Feedback para">
              <select className="g-input w-full" aria-label="Feedback para" value={it.area || ""} disabled={disabled} onChange={(e) => cambiar({ area: e.target.value || null })}>
                <option value="">Elegí</option>
                {AREAS_FEEDBACK.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </Campo>
          </>
        )}
        {c("proveedor") && (
          <Campo label="Proveedor">
            <Sugerencias label="Proveedor" value={it.datos?.proveedor} disabled={disabled} opciones={listas.proveedores}
              onChange={(v) => datos("proveedor", v)} onElegir={(o) => datos("proveedor", o.label)} />
          </Campo>
        )}
        {s.id === "compra" && (
          <Campo label={`Cantidad${it.datos?.unidad ? ` (${it.datos.unidad})` : ""}`}>
            <input type="number" min="0" step="any" inputMode="decimal" className="g-input w-full" aria-label="Cantidad" value={it.datos?.cantidad ?? ""} disabled={disabled}
              onChange={(e) => datos("cantidad", e.target.value === "" ? null : Number(e.target.value))} />
            {it.datos?.ots && <span className="text-[12px] text-gypi-mute">Para {String(it.datos.ots).split(",").map((o) => textoOt(otCompleta(o, listas?.porOt))).join(" / ")}</span>}
          </Campo>
        )}
        {s.id === "compra" && (
          <Campo label="Urgencia">
            <select className="g-input w-full" aria-label="Urgencia" value={it.tipo || "normal"} disabled={disabled} onChange={(e) => cambiar({ tipo: e.target.value })}>
              {URGENCIAS.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
            </select>
          </Campo>
        )}
        {c("texto") && (
          <Campo label={s.texto} ancho>
            <input className="g-input w-full" aria-label={s.texto} value={it.texto || ""} maxLength={1000} disabled={disabled} onChange={(e) => cambiar({ texto: e.target.value })} />
          </Campo>
        )}
        {c("desde") && (
          <>
            <Campo label="Desde"><input className="g-input w-full" aria-label="Desde" value={it.datos?.desde || ""} disabled={disabled} onChange={(e) => datos("desde", e.target.value)} /></Campo>
            <Campo label="Hasta"><input className="g-input w-full" aria-label="Hasta" value={it.datos?.hasta || ""} disabled={disabled} onChange={(e) => datos("hasta", e.target.value)} /></Campo>
          </>
        )}
        {c("listo") && (
          <Campo label="¿Planilla y material?">
            <select className="g-input w-full" aria-label="¿Planilla y material?" value={it.datos?.listo || ""} disabled={disabled} onChange={(e) => datos("listo", e.target.value || null)}>
              <option value="">Sin revisar</option>
              {LISTO.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select>
          </Campo>
        )}
        {c("responsable") && (
          <Campo label={`${s.responsable || "Responsable"}${s.obligatorios?.includes("responsable") ? " *" : ""}`}>
            <Sugerencias label={s.responsable || "Responsable"} value={it.responsable} disabled={disabled} opciones={listas.personas}
              onChange={(v) => cambiar({ responsable: v })} onElegir={(o) => cambiar({ responsable: o.label })} placeholder="Persona de Gypi o nombre" />
            {falta("responsable") && <span className="text-[12px] text-gypi-red-ink">Sin responsable no se registra</span>}
          </Campo>
        )}
        {c("vehiculo") && (
          <Campo label="Vehículo">
            <select className="g-input w-full" aria-label="Vehículo" value={it.datos?.vehiculo || ""} disabled={disabled} onChange={(e) => datos("vehiculo", e.target.value || null)}>
              <option value="">Sin vehículo</option>
              {listas.vehiculos.map((v) => <option key={v.valor} value={v.label}>{v.label}</option>)}
            </select>
          </Campo>
        )}
        {c("fecha") && (
          <Campo label={`${s.fecha || "Fecha objetivo"}${s.obligatorios?.includes("fecha") ? " *" : ""}`}>
            <input type="date" className="g-input w-full" aria-label={s.fecha || "Fecha objetivo"} value={it.fecha_objetivo || ""} disabled={disabled} onChange={(e) => cambiar({ fecha_objetivo: e.target.value || null })} />
            {falta("fecha") && <span className="text-[12px] text-gypi-red-ink">Sin fecha objetivo no se registra</span>}
          </Campo>
        )}
        {c("donde") && (
          <Campo label="Dónde"><input className="g-input w-full" aria-label="Dónde" value={it.datos?.donde || ""} disabled={disabled} onChange={(e) => datos("donde", e.target.value)} /></Campo>
        )}
      </div>
      {(resolver || !disabled || it.datos?.pedido_id) && (
        <div className="flex flex-wrap justify-end items-center gap-2 mt-1">
          {it.datos?.pedido_id && <span className="text-[13px] text-gypi-green-ink font-semibold">✓ Pedido creado en Compras</span>}
          {pedir && !disabled && !it.datos?.pedido_id && (
            <button type="button" onClick={pedir} className="min-h-[44px] px-3 bg-transparent border-none text-gypi-cyan cursor-pointer text-[13px] font-semibold">
              🛒 Crear pedido
            </button>
          )}
          {resolver && (
            <button type="button" onClick={resolver} aria-pressed={!!it.resuelto_at}
              className="min-h-[44px] px-3 bg-transparent border-none text-gypi-green-ink cursor-pointer text-[13px] font-semibold">
              {it.resuelto_at ? "↺ Reabrir" : "✓ Resuelto"}
            </button>
          )}
          {!disabled && <button type="button" onClick={sacar} className="min-h-[44px] px-3 bg-transparent border-none text-gypi-red-ink cursor-pointer text-[13px]">🗑 Sacar renglón</button>}
        </div>
      )}
    </div>
  );
}


/** true en pantallas anchas (computadora): el renglón abierto se edita en el panel de la derecha. */
export function useEsAncho(min = 1024) {
  const [ancho, setAncho] = useState(false);
  useEffect(() => {
    const mq = typeof window !== "undefined" && window.matchMedia ? window.matchMedia(`(min-width: ${min}px)`) : null;
    if (!mq) return undefined;
    const ver = () => setAncho(mq.matches);
    ver();
    mq.addEventListener?.("change", ver);
    return () => mq.removeEventListener?.("change", ver);
  }, [min]);
  return ancho;
}

/**
 * Un renglón en corto (03/11): una o dos líneas con todo lo cargado. Se toca
 * y se abre para editar; se abre uno solo a la vez.
 */
export function RenglonCorto({ s, it, porOt, abierto, onAbrir }) {
  const r = resumenRenglon(it, s, porOt);
  const marcas = [
    textoSeguimiento(it) && <span key="s" className="text-gypi-amber-ink font-semibold">{textoSeguimiento(it)}</span>,
    it.datos?.gerencia && <span key="g" className="text-gypi-red-ink font-semibold">🔴 Lo toma Gerencia</span>,
    it.resuelto_at && <span key="r" className="text-gypi-green-ink font-semibold">✓ Resuelto</span>,
    it.datos?.pedido_id && <span key="p" className="text-gypi-green-ink font-semibold">✓ Pedido creado</span>,
    r.falta.length > 0 && <span key="f" className="text-gypi-red-ink font-semibold">Falta {r.falta.join(" y ")}</span>,
  ].filter(Boolean);
  return (
    <button type="button" id={`renglon-${it.id}`} aria-expanded={abierto} onClick={onAbrir}
      className={`w-full text-left rounded-xl border bg-gypi-surface px-3 py-2 mb-1.5 cursor-pointer min-h-[44px] scroll-mt-16 ${abierto ? "border-2 border-gypi-amber shadow-md" : "border-gypi-border"} ${it.resuelto_at ? "opacity-60" : ""}`}>
      <span className="block text-[14px] truncate text-gypi-text">
        {r.punto && <span aria-hidden="true">{r.punto} </span>}
        {r.titulo ? <b>{r.titulo}</b> : <span className="text-gypi-mute">Renglón vacío: tocá para completarlo</span>}
      </span>
      {r.detalle && <span className="block text-[12px] text-gypi-mute truncate">{r.detalle}</span>}
      {marcas.length > 0 && <span className="flex flex-wrap gap-x-2 text-[12px]">{marcas}</span>}
    </button>
  );
}
