'use client';
// app/components/RepartoDia.jsx — Logística → Reparto del día (pedido de
// Tadeo, 27/12; migración 263).
// En la reunión de Buenos Días se decide quién va a cada obra y en qué
// vehículo. Cada vehículo de la Flota es una tarjeta (la cuadrilla del día);
// arriba quedan las personas y las obras que todavía no tienen lugar.
//   · En la PC: se arrastra el nombre o la obra hasta el vehículo.
//   · En el celular (y también en la PC): se toca el nombre o la obra y
//     después "Pasar acá" en el vehículo.
// Si el día no se guardó todavía, arranca con el plan de instalación
// confirmado; también se puede copiar lo del último día guardado.
// Arman y guardan quienes gestionan Logística; los demás miran.
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch, sbGetAll } from "../lib/supabase";
import { faltaTabla } from "../lib/compras";
import { hoyArg } from "../lib/dates";
import { linkWhatsapp, puedeGestionarLogistica } from "../lib/logistica";
import { nombreInstalador } from "../lib/planInstalacion";
import {
  AVISO_MIGRACION_REPARTO, armarTablero, copiarDia, desdePlan, elegirChofer, mismoReparto, moverOts, moverPersona,
  nombreVehiculo, obrasDe, paraGuardar, resumenReparto,
} from "../lib/repartoDia";
import { avisosReparto, mensajeWhatsapp } from "../lib/repartoAvisos";
import { esDelReparto, textoViajes } from "../lib/repartoViajes";
import ElegirOtCarga from "./ElegirOtCarga";

const sumarDias = (f, n) => {
  const d = new Date(`${f}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const fechaCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : "");
const fechaLarga = (f) => new Date(`${f}T12:00:00Z`).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const horaCorta = (ts) => (ts ? new Date(ts).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Argentina/Buenos_Aires" }) : "");
const ARRASTRE = "application/x-gypi-reparto";

/** Lo que se lleva: una persona o las OT de una obra. */
const leerArrastre = (e) => {
  try { return JSON.parse(e.dataTransfer.getData(ARRASTRE) || e.dataTransfer.getData("text/plain")); } catch { return null; }
};

function Ficha({ texto, sub, elegida, onTocar, arrastre, puede, etiqueta, icono }) {
  const clase = `inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 rounded-full border text-[14px] font-semibold text-left ${elegida ? "border-gypi-text bg-gypi-bg ring-2 ring-gypi-text" : "border-gypi-border bg-gypi-bg"} ${puede ? "cursor-grab" : "cursor-default"}`;
  const contenido = (
    <>
      <span aria-hidden="true">{icono}</span>
      <span>{texto}{sub && <span className="block text-[12px] font-normal text-gypi-dim">{sub}</span>}</span>
    </>
  );
  if (!puede) return <span className={clase}>{contenido}</span>;
  return (
    <button type="button" className={clase} aria-pressed={elegida} aria-label={etiqueta} onClick={onTocar} draggable
      onDragStart={(e) => { const d = JSON.stringify(arrastre); e.dataTransfer.setData(ARRASTRE, d); e.dataTransfer.setData("text/plain", d); e.dataTransfer.effectAllowed = "move"; }}>
      {contenido}
    </button>
  );
}

/** Zona donde se suelta lo que se arrastra (una tarjeta o el bloque de arriba). */
function useSoltar(onSoltar) {
  const [encima, setEncima] = useState(false);
  return {
    encima,
    props: onSoltar ? {
      onDragOver: (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (!encima) setEncima(true); },
      onDragLeave: () => setEncima(false),
      onDrop: (e) => { e.preventDefault(); setEncima(false); const d = leerArrastre(e); if (d) onSoltar(d); },
    } : {},
  };
}

/** Los avisos de una tarjeta o del día (vacaciones, vehículo que no circula, viajes, obras sin nadie). */
function ListaAvisos({ avisos, chico = false }) {
  if (!avisos.length) return null;
  return (
    <ul className={`m-0 p-0 list-none ${chico ? "mb-2" : ""}`}>
      {avisos.map((a) => (
        <li key={a.clave} className={`text-[13px] ${a.nivel === "rojo" ? "text-gypi-red" : "text-gypi-amber-ink"}`}>
          {a.nivel === "rojo" ? "⛔" : "⚠️"} {a.texto}
        </li>
      ))}
    </ul>
  );
}

function Tarjeta({ c, vehiculo, gente, proyectos, puede, elegido, nombreElegido, onElegir, onPasar, onChofer, onNota, avisos = [] }) {
  const { encima, props } = useSoltar(puede ? onPasar : null);
  const obras = obrasDe(c.ots, proyectos);
  const vacia = !c.personas.length && !c.ots.length;
  const titulo = c.vehiculo_id == null ? "🚶 Sin vehículo" : `🚐 ${nombreVehiculo(vehiculo)}`;
  const nombre = (id) => (gente.get(id) ? nombreInstalador(gente.get(id)) : "Persona");
  return (
    <section aria-label={c.vehiculo_id == null ? "Sin vehículo" : nombreVehiculo(vehiculo)} {...props}
      className={`p-3 rounded-[12px] border-2 bg-gypi-surface ${encima ? "border-gypi-text border-dashed" : vacia ? "border-gypi-border border-dashed" : "border-gypi-border"}`}>
      <div className="flex items-start gap-2 mb-2">
        <h3 className="m-0 flex-1 text-[15px] font-bold">{titulo}</h3>
        {vehiculo?.activo === false && <span className="text-[12px] text-gypi-red">dado de baja</span>}
      </div>
      {c.vehiculo_id == null && <p className="m-0 mb-2 text-[12px] text-gypi-dim">Van por su cuenta o ya están en la obra.</p>}
      <ListaAvisos avisos={avisos} chico />
      {puede && elegido && (
        <button type="button" onClick={() => onPasar(elegido)} className="g-btn g-btn-secondary w-full mb-2">⬇ Pasar acá {nombreElegido}</button>
      )}
      {vacia && !elegido && <p className="m-0 text-[13px] text-gypi-dim">{puede ? "Libre. Arrastrá acá gente y obras, o tocalas y después “Pasar acá”." : "Libre."}</p>}
      {c.personas.length > 0 && (
        <div className="mb-2">
          <div className="text-[12px] text-gypi-dim mb-1">Quiénes van</div>
          <div className="flex flex-wrap gap-1.5">
            {c.personas.map((p) => (
              <Ficha key={p} icono={c.chofer_id === p ? "🚗" : "👷"} texto={nombre(p)} puede={puede} elegida={elegido?.tipo === "persona" && elegido.id === p}
                etiqueta={`${nombre(p)}${c.chofer_id === p ? ", maneja" : ""}: tocá para moverlo`} arrastre={{ tipo: "persona", id: p }}
                onTocar={() => onElegir({ tipo: "persona", id: p })} />
            ))}
          </div>
        </div>
      )}
      {c.vehiculo_id != null && c.personas.length > 0 && (
        puede ? (
          <label className="flex items-center gap-2 mb-2 text-[13px]">
            <span className="text-gypi-dim">Maneja</span>
            <select className="g-input flex-1" value={c.chofer_id || ""} onChange={(e) => onChofer(e.target.value || null)} aria-label={`Quién maneja ${nombreVehiculo(vehiculo)}`}>
              <option value="">Elegí quién maneja</option>
              {c.personas.map((p) => <option key={p} value={p}>{nombre(p)}</option>)}
            </select>
          </label>
        ) : c.chofer_id ? <div className="text-[13px] mb-2">Maneja {nombre(c.chofer_id)}</div> : null
      )}
      {obras.length > 0 && (
        <div className="mb-1">
          <div className="text-[12px] text-gypi-dim mb-1">A qué obra</div>
          <div className="flex flex-wrap gap-1.5">
            {obras.map((o) => (
              <Ficha key={o.clave} icono="🏗️" texto={o.nombre} sub={`OT ${o.ots.join(", ")}${o.cliente ? ` · ${o.cliente}` : ""}`} puede={puede}
                elegida={elegido?.tipo === "obra" && elegido.clave === o.clave} etiqueta={`Obra ${o.nombre}: tocá para moverla`}
                arrastre={{ tipo: "obra", clave: o.clave, ots: o.ots, nombre: o.nombre }} onTocar={() => onElegir({ tipo: "obra", clave: o.clave, ots: o.ots, nombre: o.nombre })} />
            ))}
          </div>
        </div>
      )}
      {!vacia && c.ots.length > 0 && !c.personas.length && <div role="status" className="text-[13px] text-gypi-red mt-1">Tiene obra pero nadie va.</div>}
      {!vacia && c.personas.length > 0 && !c.ots.length && c.vehiculo_id != null && <div role="status" className="text-[13px] text-gypi-amber-ink mt-1">Va gente pero sin obra elegida.</div>}
      {puede && !vacia && (
        <input className="g-input w-full mt-2" value={c.notas || ""} maxLength={300} onChange={(e) => onNota(e.target.value)} placeholder="Nota (opcional): ej. pasa por el corralón" aria-label={`Nota de ${c.vehiculo_id == null ? "sin vehículo" : nombreVehiculo(vehiculo)}`} />
      )}
      {!puede && c.notas && <div className="text-[13px] text-gypi-dim mt-1">📝 {c.notas}</div>}
    </section>
  );
}

export default function RepartoDia({ empresaId, usuario = null, conLogistica = false }) {
  const [fecha, setFecha] = useState(hoyArg());
  const [base, setBase] = useState(null); // { vehiculos, empleados, proyectos, planItems }
  const [guardadas, setGuardadas] = useState(null); // las del día, como están en la base
  const [anterior, setAnterior] = useState(null); // { fecha, cuadrillas }
  const [cuadrillas, setCuadrillas] = useState([]);
  const [origen, setOrigen] = useState(null); // "plan" | "copia" | null
  const [extrasOts, setExtrasOts] = useState([]);
  const [extrasGente, setExtrasGente] = useState([]);
  const [elegido, setElegido] = useState(null);
  const [agregarOt, setAgregarOt] = useState(false);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [delDia, setDelDia] = useState({ vacaciones: [], viajes: [] }); // para los avisos
  const [vueltaViajes, setVueltaViajes] = useState(0); // relee los viajes después de guardar
  const puede = puedeGestionarLogistica(usuario?.rol);

  // Lo que no cambia con el día: Flota, equipo, OT y el plan de instalación
  useEffect(() => {
    if (!empresaId) return;
    let vivo = true;
    Promise.all([
      sbGetAll("vehiculos?select=id,patente,marca,modelo,tipo,responsable_id,activo&order=patente.asc,id.asc", { maxFilas: 2000 }).catch(() => ({ data: [] })),
      sbGetAll("empleados?activo=eq.true&select=id,nombre,apodo,es_instalador&order=nombre.asc,id.asc", { maxFilas: 5000 })
        .catch(() => sbGetAll("empleados?activo=eq.true&select=id,nombre,apodo&order=nombre.asc,id.asc", { maxFilas: 5000 }))
        .catch(() => ({ data: [] })),
      sbGetAll("proyectos?select=id,ot,cliente,obra,estado&order=id.desc", { maxFilas: 20000 }).catch(() => ({ data: [] })),
      apiFetch("/api/plan-instalacion").then((r) => (r.ok ? r.json() : null)).catch(() => null),
      // Para los avisos: arreglos pendientes y papeles de la Flota
      sbGetAll("vehiculo_arreglos?estado=eq.pendiente&select=id,vehiculo_id,descripcion,prioridad,estado", { maxFilas: 2000 }).catch(() => ({ data: [] })),
      sbGetAll("vehiculo_papeles?order=created_at.desc,id.desc", { maxFilas: 20000 }).catch(() => ({ data: [] })),
    ]).then(([ve, em, pr, plan, ar, pa]) => {
      if (!vivo) return;
      setBase({
        vehiculos: ve.data || [], empleados: em.data || [], proyectos: pr.data || [],
        planItems: (plan?.planes || []).flatMap((p) => p.items || []),
        arreglos: ar.data || [], papeles: pa.data || [],
      });
    });
    return () => { vivo = false; };
  }, [empresaId]);

  const cargarDia = useCallback(async () => {
    if (!empresaId) return;
    try {
      const [del, prev] = await Promise.all([
        sbGetAll(`reparto_cuadrillas?fecha=eq.${fecha}&order=orden.asc,id.asc`, { maxFilas: 500 }),
        sbGetAll(`reparto_cuadrillas?fecha=lt.${fecha}&select=fecha&order=fecha.desc`, { pageSize: 1, maxFilas: 1 }),
      ]);
      const fechaPrev = prev.data?.[0]?.fecha || null;
      const ant = fechaPrev ? await sbGetAll(`reparto_cuadrillas?fecha=eq.${fechaPrev}&order=orden.asc,id.asc`, { maxFilas: 500 }) : { data: [] };
      setGuardadas(del.data || []);
      setAnterior(fechaPrev ? { fecha: fechaPrev, cuadrillas: ant.data || [] } : null);
      setError(null);
    } catch (err) {
      setGuardadas([]);
      setAnterior(null);
      setError(faltaTabla(err, "reparto_cuadrillas") ? AVISO_MIGRACION_REPARTO : "No se pudo leer el reparto del día");
    }
  }, [empresaId, fecha]);
  useEffect(() => { setGuardadas(null); setElegido(null); setExtrasOts([]); setExtrasGente([]); setAviso(null); cargarDia(); }, [cargarDia]);

  // Vacaciones aprobadas que caen ese día y viajes de Logística (si está prendido)
  useEffect(() => {
    if (!empresaId || !puede) return;
    let vivo = true;
    Promise.all([
      sbGetAll(`solicitudes?tipo=eq.vacaciones&estado=eq.aprobado&fecha=lte.${fecha}&or=(fecha_hasta.gte.${fecha},fecha.eq.${fecha})&select=id,empleado_id,nombre_empleado,tipo,estado,fecha,fecha_hasta,motivo`, { maxFilas: 500 }).catch(() => ({ data: [] })),
      conLogistica
        ? sbGetAll(`logistica_viajes?fecha=eq.${fecha}&select=id,numero,fecha,estado,vehiculo_id,chofer_id,notas`, { maxFilas: 200 }).catch(() => ({ data: [] }))
        : Promise.resolve({ data: [] }),
    ]).then(([va, vi]) => { if (vivo) setDelDia({ vacaciones: va.data || [], viajes: vi.data || [] }); });
    return () => { vivo = false; };
  }, [empresaId, puede, fecha, conLogistica, vueltaViajes]);

  const planDelDia = useMemo(() => (base?.planItems || []).filter((i) => i.fecha === fecha), [base, fecha]);

  // Al abrir el día: lo guardado; si no hay nada, el plan de instalación confirmado
  useEffect(() => {
    if (!base || guardadas === null) return;
    if (guardadas.length || !planDelDia.length) {
      setCuadrillas(armarTablero({ vehiculos: base.vehiculos, guardadas }));
      setOrigen(null);
    } else {
      setCuadrillas(desdePlan({ items: planDelDia, fecha, vehiculos: base.vehiculos }));
      setOrigen("plan");
    }
  }, [base, guardadas, planDelDia, fecha]);

  const proyectos = useMemo(() => new Map((base?.proyectos || []).map((p) => [String(p.ot), p])), [base]);
  const gente = useMemo(() => new Map((base?.empleados || []).map((g) => [g.id, g])), [base]);
  const vehiculos = useMemo(() => new Map((base?.vehiculos || []).map((v) => [v.id, v])), [base]);
  const instaladores = useMemo(() => {
    const ids = new Set([...(base?.empleados || []).filter((g) => g.es_instalador).map((g) => g.id), ...extrasGente, ...planDelDia.map((i) => i.empleado_id).filter(Boolean)]);
    return [...ids].map((id) => gente.get(id)).filter(Boolean);
  }, [base, extrasGente, planDelDia, gente]);
  const obrasDelDia = useMemo(() => {
    const ots = [...new Set([...planDelDia.flatMap((i) => (i.ots || []).map(String)), ...extrasOts])];
    return obrasDe(ots, proyectos);
  }, [planDelDia, extrasOts, proyectos]);

  const avisos = useMemo(() => (base && puede ? avisosReparto(cuadrillas, {
    fecha, vacaciones: delDia.vacaciones, viajes: delDia.viajes, arreglos: base.arreglos, papeles: base.papeles,
    planItems: planDelDia, gente, vehiculos: base.vehiculos, proyectos,
  }) : []), [base, puede, cuadrillas, fecha, delDia, planDelDia, gente, proyectos]);
  const resumen = useMemo(() => resumenReparto(cuadrillas, { instaladores, obrasDelDia }), [cuadrillas, instaladores, obrasDelDia]);
  const guardadoTablero = useMemo(() => (base && guardadas ? armarTablero({ vehiculos: base.vehiculos, guardadas }) : []), [base, guardadas]);
  const hayCambios = guardadas !== null && !mismoReparto(cuadrillas, guardadoTablero);
  const otrasPersonas = useMemo(() => {
    const ya = new Set([...instaladores.map((g) => g.id), ...cuadrillas.flatMap((c) => c.personas)]);
    return (base?.empleados || []).filter((g) => !ya.has(g.id));
  }, [base, instaladores, cuadrillas]);

  const nombreDe = (d) => (!d ? "" : d.tipo === "persona" ? nombreInstalador(gente.get(d.id)) : d.nombre);
  const pasar = (d, a) => {
    if (!d) return;
    setCuadrillas((cs) => (d.tipo === "persona" ? moverPersona(cs, d.id, a, base?.vehiculos) : moverOts(cs, d.ots, a)));
    setElegido(null);
    setAviso(null);
  };
  const tocar = (d) => setElegido((e) => (e && e.tipo === d.tipo && (e.id ?? e.clave) === (d.id ?? d.clave) ? null : d));
  const estaAsignado = (d) => d && (d.tipo === "persona" ? cuadrillas.some((c) => c.personas.includes(d.id)) : cuadrillas.some((c) => d.ots.some((o) => c.ots.includes(o))));
  const soltarArriba = useSoltar(puede ? (d) => pasar(d, null) : null);

  const traerPlan = () => { setCuadrillas(desdePlan({ items: planDelDia, fecha, vehiculos: base.vehiculos })); setOrigen("plan"); setElegido(null); };
  const copiarAnterior = () => {
    const abiertas = new Set((base.proyectos || []).filter((p) => p.estado !== "cerrado").map((p) => String(p.ot)));
    setCuadrillas(copiarDia(anterior.cuadrillas, { vehiculos: base.vehiculos, abiertas, activos: new Set(gente.keys()) }));
    setOrigen("copia");
    setElegido(null);
  };

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    try {
      const r = await apiFetch("/api/reparto", { method: "POST", body: JSON.stringify({ fecha, cuadrillas: paraGuardar(cuadrillas) }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.error || "No se pudo guardar");
      setAviso(`✅ Reparto del ${fechaCorta(fecha)} guardado.${textoViajes(d.viajes) ? ` ${textoViajes(d.viajes)}` : ""}`);
      if (d.viajes?.error) setError(d.viajes.error);
      setVueltaViajes((n) => n + 1);
      await cargarDia();
    } catch (e) {
      setError(e.message);
    } finally {
      setGuardando(false);
    }
  };

  if (!base || guardadas === null) {
    return <div className="gypi-dots py-6" role="status" aria-label="Cargando"><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /></div>;
  }

  const ultimo = guardadas.reduce((m, g) => (!m || String(g.created_at) > String(m.created_at) ? g : m), null);
  const usadas = cuadrillas.filter((c) => c.personas.length || c.ots.length);
  const libres = cuadrillas.filter((c) => !c.personas.length && !c.ots.length);
  const ordenadas = [...usadas, ...libres];
  const tarjeta = (c) => (
    <Tarjeta key={c.clave} c={c} vehiculo={c.vehiculo_id != null ? vehiculos.get(c.vehiculo_id) : null} gente={gente} proyectos={proyectos} puede={puede}
      elegido={elegido} nombreElegido={nombreDe(elegido)} onElegir={tocar} onPasar={(d) => pasar(d, c.clave)}
      onChofer={(p) => setCuadrillas((cs) => elegirChofer(cs, c.clave, p))}
      onNota={(t) => setCuadrillas((cs) => cs.map((x) => (x.clave === c.clave ? { ...x, notas: t } : x)))}
      avisos={avisos.filter((a) => a.cuadrilla === c.clave)} />
  );

  return (
    <div className="flex-1 overflow-y-auto px-[18px] pb-28">
      <div className="flex items-center gap-2 mb-1">
        <button type="button" className="g-btn g-btn-secondary min-w-[48px]" onClick={() => setFecha(sumarDias(fecha, -1))} aria-label="Día anterior">◀</button>
        <input type="date" className="g-input flex-1" value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} aria-label="Día del reparto" />
        <button type="button" className="g-btn g-btn-secondary min-w-[48px]" onClick={() => setFecha(sumarDias(fecha, 1))} aria-label="Día siguiente">▶</button>
        {fecha !== hoyArg() && <button type="button" className="g-btn g-btn-secondary" onClick={() => setFecha(hoyArg())}>Hoy</button>}
      </div>
      <div className="text-[13px] text-gypi-dim mb-3 first-letter:uppercase">
        {fechaLarga(fecha)} · {ultimo ? `guardado${ultimo.guardado_nombre ? ` por ${ultimo.guardado_nombre}` : ""} a las ${horaCorta(ultimo.created_at)}` : "todavía sin guardar"}
      </div>

      {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
      {aviso && <div role="status" className="text-[13px] text-gypi-green-ink mb-2">{aviso}</div>}
      {origen === "plan" && <div role="status" className="text-[13px] mb-2">📋 Cargado del plan de instalación confirmado. Corregí lo que cambió y guardá.</div>}
      {origen === "copia" && anterior && <div role="status" className="text-[13px] mb-2">↩ Copiado del {fechaCorta(anterior.fecha)} (sin las OT cerradas). Corregí lo que cambió y guardá.</div>}

      <div className="flex gap-2 mb-3" role="group" aria-label="Resumen del reparto">
        {[[resumen.personas, "personas asignadas"], [resumen.vehiculos, "vehículos en uso"], [obrasDe(cuadrillas.flatMap((c) => c.ots), proyectos).length, "obras atendidas"]].map(([n, t]) => (
          <div key={t} className="flex-1 min-w-[72px] p-2 rounded-[10px] bg-gypi-bg border border-gypi-border text-center">
            <div className="text-[20px] font-extrabold font-heading">{n}</div>
            <div className="text-[12px] text-gypi-dim">{t}</div>
          </div>
        ))}
      </div>

      {delDia.viajes.some((v) => esDelReparto(v) && v.estado !== "cancelado") && (
        <p role="status" className="m-0 mb-3 text-[13px]">
          🚚 Ya están en Logística → Viajes: {delDia.viajes.filter((v) => esDelReparto(v) && v.estado !== "cancelado").map((v) => `N° ${v.numero} (${nombreVehiculo(vehiculos.get(v.vehiculo_id))})`).join(", ")}. Se actualizan solos cada vez que guardás.
        </p>
      )}

      {avisos.some((a) => !a.libre) && (
        <section aria-label="Avisos del reparto" className="p-3 mb-3 rounded-[12px] border-2 border-gypi-amber bg-gypi-surface">
          <h3 className="m-0 mb-1 text-[15px] font-bold">⚠️ Revisá antes de guardar</h3>
          <ListaAvisos avisos={avisos.filter((a) => !a.libre)} />
        </section>
      )}

      {puede && (
        <div className="flex flex-wrap gap-2 mb-3">
          {planDelDia.length > 0 && origen !== "plan" && <button type="button" className="g-btn g-btn-secondary" onClick={traerPlan}>📋 Traer del plan de instalación</button>}
          {anterior && <button type="button" className="g-btn g-btn-secondary" onClick={copiarAnterior}>↩ Copiar del {fechaCorta(anterior.fecha)}</button>}
          <button type="button" className="g-btn g-btn-secondary" onClick={() => setAgregarOt(true)}>＋ Agregar obra</button>
          {usadas.length > 0 && (
            <a className="g-btn g-btn-secondary" target="_blank" rel="noopener noreferrer"
              href={linkWhatsapp(mensajeWhatsapp(cuadrillas, { titulo: `Reparto del ${fechaLarga(fecha)}`, vehiculos: base.vehiculos, gente, proyectos }))}>
              💬 Mandar por WhatsApp
            </a>
          )}
        </div>
      )}

      {/* Lo que todavía no tiene lugar (también sirve para sacar algo de un vehículo) */}
      <section aria-label="Sin asignar" {...soltarArriba.props}
        className={`p-3 mb-3 rounded-[12px] border-2 ${soltarArriba.encima ? "border-gypi-text border-dashed" : "border-gypi-border"} bg-gypi-surface`}>
        <h3 className="m-0 mb-2 text-[15px] font-bold">Sin asignar</h3>
        {puede && elegido && estaAsignado(elegido) && (
          <button type="button" onClick={() => pasar(elegido, null)} className="g-btn g-btn-secondary w-full mb-2">⬆ Sacar {nombreDe(elegido)} del vehículo</button>
        )}
        <div className="text-[12px] text-gypi-dim mb-1">👷 Personas</div>
        {resumen.sinAsignar.length ? (
          <div className="flex flex-wrap gap-1.5 mb-2">
            {resumen.sinAsignar.map((g) => (
              <Ficha key={g.id} icono="👷" texto={nombreInstalador(g)} puede={puede} elegida={elegido?.tipo === "persona" && elegido.id === g.id}
                etiqueta={`${nombreInstalador(g)}: tocá y después elegí el vehículo`} arrastre={{ tipo: "persona", id: g.id }} onTocar={() => tocar({ tipo: "persona", id: g.id })} />
            ))}
          </div>
        ) : <p className="m-0 mb-2 text-[13px] text-gypi-dim">{instaladores.length ? "Todos los instaladores tienen lugar." : "No hay instaladores marcados en el equipo (\"Es instalador\" en la ficha de cada uno)."}</p>}
        {puede && otrasPersonas.length > 0 && (
          <select className="g-input w-full mb-3" value="" onChange={(e) => e.target.value && setExtrasGente((l) => [...l, e.target.value])} aria-label="Sumar a otra persona del equipo">
            <option value="">＋ Sumar a otra persona del equipo</option>
            {otrasPersonas.map((g) => <option key={g.id} value={g.id}>{nombreInstalador(g)}</option>)}
          </select>
        )}
        <div className="text-[12px] text-gypi-dim mb-1">🏗️ Obras de hoy sin vehículo</div>
        {resumen.obrasSueltas.length ? (
          <div className="flex flex-wrap gap-1.5">
            {resumen.obrasSueltas.map((o) => {
              const conOts = new Set(cuadrillas.flatMap((c) => c.ots));
              const sueltas = o.ots.filter((ot) => !conOts.has(ot));
              return (
                <Ficha key={o.clave} icono="🏗️" texto={o.nombre} sub={`OT ${sueltas.join(", ")}${o.cliente ? ` · ${o.cliente}` : ""}`} puede={puede}
                  elegida={elegido?.tipo === "obra" && elegido.clave === o.clave} etiqueta={`Obra ${o.nombre}: tocá y después elegí el vehículo`}
                  arrastre={{ tipo: "obra", clave: o.clave, ots: sueltas, nombre: o.nombre }} onTocar={() => tocar({ tipo: "obra", clave: o.clave, ots: sueltas, nombre: o.nombre })} />
              );
            })}
          </div>
        ) : <p className="m-0 text-[13px] text-gypi-dim">{obrasDelDia.length ? "Todas las obras del plan tienen vehículo." : "El plan de instalación no tiene obras para este día. Sumalas con “＋ Agregar obra”."}</p>}
      </section>

      {elegido && puede && <div role="status" className="text-[13px] font-bold mb-2">Elegiste {nombreDe(elegido)}: tocá “Pasar acá” en el vehículo (o tocalo de nuevo para soltarlo).</div>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {ordenadas.map(tarjeta)}
      </div>
      {!(base.vehiculos || []).some((v) => v.activo !== false) && <p className="text-[13px] text-gypi-dim mt-2">No hay vehículos en la Flota: cargalos en Mantenimiento → Flota vehicular.</p>}

      {puede && (
        <div className="sticky bottom-0 mt-3 pt-2 pb-3 bg-gypi-bg">
          {hayCambios && <div className="text-[13px] text-gypi-amber-ink mb-1">Hay cambios sin guardar.</div>}
          <button type="button" className="g-btn g-btn-primary w-full" disabled={guardando || !hayCambios} onClick={guardar}>
            {guardando ? "Guardando…" : `💾 Guardar el reparto del ${fechaCorta(fecha)}`}
          </button>

        </div>
      )}

      {agregarOt && (
        <ElegirOtCarga empresaId={empresaId} titulo="¿Qué obra se atiende?" verbo="Agregar" onClose={() => setAgregarOt(false)}
          onElegir={(ot) => {
            setExtrasOts((l) => [...new Set([...l, String(ot)])]);
            setAgregarOt(false);
            setAviso(`OT ${ot} sumada a "Obras de hoy sin vehículo".`);
          }} />
      )}
      <p className="text-[13px] text-gypi-mute mt-3 mb-0">
        Cada tarjeta es un vehículo con su gente y sus obras del día. En la PC arrastrá los nombres y las obras al vehículo; en el celular tocá el nombre y después “Pasar acá”. Para sacar a alguien, llevalo a “Sin asignar”.
      </p>
    </div>
  );
}
