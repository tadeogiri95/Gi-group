// app/components/planificacion/ResumenPlan.jsx — las piezas que muestra
// 📊 Carga: valorización, avisos, horas extra, el resumen del plan y guardarlo.
import { useState } from "react";
import { apiFetch } from "../../lib/supabase";
import { fechaCorta } from "../../lib/ot";
import { fmtH, sumarDias } from "../../lib/cargaPlanta";
import { nombreMes } from "../../lib/valorizacion";
import { fmtPesos } from "../../lib/costo";
import { inicioDeSemana } from "../../lib/semanaObjetivo";
import { TIPOS_PROYECTO, tipoDeOt, nombreTipo } from "../../lib/tipoProyecto";
import { textoOt } from "../../lib/nombreOt";
import { textoPeriodo } from "./comun";
import { procesosDe } from "../../lib/etapasProduccion";

// 💲 Valorización (142): precio de las OT tildadas y lo que el plan fabrica,
// por semana o por mes según cómo se ve la planificación (Tadeo, 27/10): el
// valor del período que se está viendo, el de cada semana o mes, y el total.
export function Valorizacion({ valor, conPlan, per }) {
  const fila = (key, label, v, { fuerte = false, actual = false } = {}) => (
    <tr key={key} aria-current={actual ? "true" : undefined}
      className={`border-t border-gypi-border first:border-t-0 ${actual ? "bg-gypi-amber/15" : ""}`}>
      <td className={`py-1 pr-2 ${fuerte || actual ? "font-bold" : ""}`}>{label}</td>
      <td className={`py-1 pl-2 text-right whitespace-nowrap ${fuerte || actual ? "font-bold" : ""}`}>{fmtPesos(v)}</td>
    </tr>
  );
  const porMes = per.tipo === "mes";
  const filas = porMes
    ? valor.porMes.map((m) => ({ key: m.mes, label: nombreMes(m.mes), valor: m.valor, actual: m.mes === per.desde.slice(0, 7) }))
    : valor.porSemana.map((s) => ({ key: s.desde, label: `Semana del ${fechaCorta(s.desde)}`, valor: s.valor,
      // Entre fechas: las semanas que tocan el período
      actual: per.tipo === "rango" || per.tipo === "plan" ? s.desde <= per.hasta && sumarDias(s.desde, 6) >= per.desde : s.desde === per.desde }));
  const delPeriodo = filas.filter((f) => f.actual).reduce((t, f) => t + (f.valor || 0), 0);
  return (
    <div className="g-card mb-3" aria-label="Valorización">
      <div className="g-label mb-1">💲 Valorización</div>
      <div className="flex items-baseline gap-2 mb-1">
        <div className="text-[13px] flex-1">OT tildadas con valor: {valor.conPrecio}</div>
        <div className="font-heading text-lg font-bold">{fmtPesos(valor.total)}</div>
      </div>
      {valor.estimadas > 0 && <div className="text-xs text-gypi-dim mb-1">De eso, ≈ {fmtPesos(valor.totalEstimado)} es estimado: {valor.estimadas === 1 ? "1 OT no tiene" : `${valor.estimadas} OT no tienen`} PRECIO en el Plan y se valoriza{valor.estimadas === 1 ? "" : "n"} por sus materiales.</div>}
      {valor.sinPrecio > 0 && <div className="text-xs text-gypi-dim mb-1">{valor.sinPrecio === 1 ? "1 OT tildada no tiene" : `${valor.sinPrecio} OT tildadas no tienen`} PRECIO en el Plan ni materiales para estimar su valor.</div>}
      {!conPlan ? (
        <div className="text-xs text-gypi-dim">Tildá OT para ver cuánto se fabrica cada {porMes ? "mes" : "semana"}.</div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 my-2">
            <div className="bg-gypi-surf-hi rounded-xl p-2.5" aria-label="Valor del período">
              <div className="text-xs text-gypi-dim">{textoPeriodo(per)}</div>
              <div className="text-base font-bold">{fmtPesos(delPeriodo)}</div>
            </div>
            <div className="bg-gypi-surf-hi rounded-xl p-2.5" aria-label="Total del plan">
              <div className="text-xs text-gypi-dim">Total del plan</div>
              <div className="text-base font-bold">{fmtPesos(valor.enPlan)}</div>
            </div>
          </div>
          <div className="text-xs text-gypi-dim mb-1">Cada OT reparte su valor según las horas que el plan pone en cada {porMes ? "mes" : "semana"}. {per.tipo === "rango" || per.tipo === "plan" ? "Se suman las semanas que tocan el período." : `Con ◀ ▶ arriba cambiás ${porMes ? "el mes" : "la semana"} que se ve.`}</div>
          <table className="w-full text-[13px] mb-2" aria-label={porMes ? "Valorización por mes" : "Valorización por semana"}>
            <tbody>
              {filas.map((f) => fila(f.key, f.label, f.valor, { actual: f.actual }))}
              {fila("total", "Total del plan", valor.enPlan, { fuerte: true })}
            </tbody>
          </table>
          {(valor.pasa > 0.5 || valor.hecho > 0.5 || valor.sinHoras > 0.5) && (
            <table className="w-full text-[13px]">
              <tbody>
                {valor.pasa > 0.5 && fila("pasa", "No entra en el próximo año", valor.pasa)}
                {valor.hecho > 0.5 && fila("hecho", "Ya fabricado antes", valor.hecho)}
                {valor.sinHoras > 0.5 && fila("sin", "Sin horas para repartir (faltan datos de la planilla)", valor.sinHoras)}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}

// ⚠ Avisos de la planificación: cuántas OT tildadas no tienen PRECIO (solo
// para quien ve precios) y cuántas no tienen placas, fondos ni canto en la
// planilla (sin eso no se calculan sus tiempos). Cada aviso abre la lista.
export function AvisosOt({ sinTiempos, sinPrecio }) {
  const [abierto, setAbierto] = useState(null);
  const avisos = [
    { id: "tiempos", lista: sinTiempos, texto: (n) => `${n === 1 ? "1 OT tildada no tiene" : `${n} OT tildadas no tienen`} placas, fondos ni canto: sin eso no se calculan sus tiempos y no entran en el plan.` },
    { id: "precio", lista: sinPrecio, texto: (n) => `${n === 1 ? "1 OT tildada no tiene" : `${n} OT tildadas no tienen`} PRECIO en el Plan de trabajo ni materiales para estimarlo: no suman a la valorización.` },
  ].filter((a) => a.lista.length);
  if (!avisos.length) return null;
  return (
    <div role="alert" aria-label="Avisos de la planificación" className="g-card mb-3 border-gypi-amber/60 bg-gypi-amber/10">
      {avisos.map((a) => (
        <div key={a.id} className="text-[13px] mb-1.5 last:mb-0" data-aviso={a.id}>
          <div className="flex items-start gap-2">
            <span aria-hidden="true">⚠️</span>
            <div className="flex-1"><b>{a.texto(a.lista.length)}</b></div>
            <button type="button" className="bg-transparent border-none p-0 text-xs font-bold text-gypi-amber-ink cursor-pointer min-h-[44px] whitespace-nowrap"
              aria-expanded={abierto === a.id} onClick={() => setAbierto(abierto === a.id ? null : a.id)}>
              {abierto === a.id ? "Ocultar ▲" : "Ver cuáles ▼"}
            </button>
          </div>
          {abierto === a.id && (
            <ul className="list-none m-0 mt-1 pl-6 p-0 text-xs">
              {a.lista.map((p) => <li key={p.id}>{textoOt(p)}</li>)}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

export function TipoOt({ proyecto, onCambiar }) {
  const { id, manual } = tipoDeOt(proyecto);
  const automatico = manual ? tipoDeOt({ descripcion: proyecto.descripcion }).id : id;
  return (
    <div className="flex items-center gap-2 mt-1.5 pl-[30px]">
      <label htmlFor={`tipo-${proyecto.id}`} className="text-xs text-gypi-dim whitespace-nowrap">Tipo</label>
      <select id={`tipo-${proyecto.id}`} aria-label={`Tipo de proyecto de la OT ${proyecto.ot}`} className="g-input flex-1 min-w-0"
        value={manual ? id : ""} onChange={(e) => onCambiar(e.target.value)}>
        <option value="">{automatico ? `${nombreTipo(automatico)} (automático)` : "Sin tipo (sin descripción)"}</option>
        {TIPOS_PROYECTO.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
      </select>
    </div>
  );
}

const nombreDia = (f) => new Date(`${f}T00:00:00Z`).toLocaleDateString("es-AR", { weekday: "short", timeZone: "UTC" });

function textoTarde(t) {
  const semana = t.objetivo ? `su fecha límite era el ${fechaCorta(t.objetivo)}` : "";
  if (t.motivo === "sin_capacidad") return "no entra en el próximo año con la gente cargada";
  if (t.motivo === "atrasada") return `${semana}${t.fin ? `; termina el ${fechaCorta(t.fin)}` : ""}`;
  const hasta = `fecha límite el ${fechaCorta(t.objetivo)}`;
  if (t.motivo === "no_llega") return `${hasta}; ni con sábados y domingos llega: termina el ${fechaCorta(t.fin)}`;
  return `${hasta}; termina el ${fechaCorta(t.fin)}`;
}

const cuantas = (n) => (n === 1 ? "1 OT" : `${n} OT`);
const personasTxt = (n) => (n === 1 ? "1 persona" : `${n} personas`);

/**
 * Cartel de horas extra, arriba de todo (Tadeo, 24/11: "debe resaltarse esa
 * necesidad para que visualmente se entienda rápido"): cada día extra con
 * cuántas personas y en qué proceso.
 */
export function CartelHorasExtra({ dias }) {
  const total = dias.reduce((t, d) => t + d.horas, 0);
  return (
    <div role="alert" aria-label="Horas extra necesarias" className="rounded-xl border-2 border-gypi-red bg-gypi-red/10 p-3 mb-3">
      <div className="font-heading text-lg font-bold text-gypi-red mb-1">⏱ Hacen falta {fmtH(total)} de horas extra</div>
      <div className="text-[13px] text-gypi-dim mb-2">Para que las OT lleguen a su fecha límite, en {dias.length === 1 ? "1 día" : `${dias.length} días`} que hoy no se trabajan:</div>
      <ul className="list-none m-0 p-0 text-[14px]">
        {dias.map((d) => (
          <li key={d.fecha} className="py-1 border-t border-gypi-red/30 first:border-t-0">
            <b>{nombreDia(d.fecha)} {fechaCorta(d.fecha)}</b>: {personasTxt(d.personas)}, {fmtH(d.horas)}
            <span className="block text-[13px]">{d.procesos.map((x) => `${x.personas} en ${x.nombre} (${fmtH(x.horas)})`).join(" · ")}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 2,4 → "2,4 semanas"; 0,3 → "1,5 días" (semana de 5 días hábiles). */
function textoSemanas(sem) {
  if (!Number.isFinite(sem)) return "sin horas disponibles";
  if (sem < 1) return `${(Math.round(sem * 5 * 10) / 10).toLocaleString("es-AR")} días`;
  return `${(Math.round(sem * 10) / 10).toLocaleString("es-AR")} semanas`;
}

/**
 * Qué frena el plan en el período (Tadeo, 24/11): lo más ocupado entre cada
 * máquina, Armado y la gente. Si la gente tiene horas libres pero otra cosa
 * está llena, lo dice: sumar gente no hace llegar más OT.
 */
export function FrenoDelPlan({ carga, params, total = null }) {
  const c = carga.cuello;
  const pct = (u) => (Number.isFinite(u) ? `${Math.round(u * 100)} %` : "sin horas disponibles");
  // Etapas de gente (Armado y las configuradas así, 09/12)
  const gentes = carga.gentes || [carga.armado];
  const g = gentes.find((x) => x.id === c.id);
  const procesos = procesosDe(params);
  const fila = procesos.filter((q) => q.activo !== false).map((q) => q.nombre).join(" → ");
  const qc = procesos.find((q) => q.id === c.id);
  const porque = g
    ? `${g.ots > 1 ? `hasta ${g.ots} OT a la vez` : "va de a una OT por vez"}, con hasta ${g.personas === 1 ? `1 ${g.id === "armado" ? "armador" : "persona"}` : `${g.personas} ${g.id === "armado" ? "armadores" : "personas"}`} en total`
    : c.id === "gente" ? "no alcanzan las horas de los operarios"
      : `cada máquina hace una OT a la vez${carga.maquinas.find((m) => m.id === c.id)?.cantidad > 1 ? ` (hay ${carga.maquinas.find((m) => m.id === c.id).cantidad})` : ""}`;
  const libres = Math.max(0, carga.disponibles - carga.necesarias);
  const genteTraba = c.id !== "gente" && carga.uso != null && Number.isFinite(c.uso) && c.uso - carga.uso > 0.15 && libres > 0.5;
  return (
    <div className="rounded-lg border border-gypi-border p-2 mt-1 text-[13px]" aria-label="Lo que frena el plan">
      <div>🔻 En este período frena: <b>{c.nombre}</b> ({pct(c.uso)} ocupado): {porque}.</div>
      {total?.cuello && (
        <div className="mt-1" aria-label="Lo que frena toda la carga">
          📦 En toda la carga ({carga.ots.length === 1 ? "1 OT tildada" : `${carga.ots.length} OT tildadas`}) frena: <b>{total.cuello.nombre}</b>, {textoSemanas(total.cuello.semanas)} de trabajo.
          <div className="text-xs text-gypi-dim">
            {total.procesos.map((p) => `${p.nombre} ${textoSemanas(p.semanas)}${p.puestos > 1 ? ` (${p.puestos} ${p.id === "armado" ? "armadores" : p.gente ? "personas" : "máquinas"})` : ""}`).join(" · ")}.
            {" "}Es la cuenta de tu archivo de capacidad: horas de cada proceso ÷ máquinas (o armadores), con todas las OT juntas. El de este período cambia según la semana que mirás, porque el plan arranca cada OT por el corte.
          </div>
        </div>
      )}
      {genteTraba && (
        <div className="text-gypi-dim mt-1">
          La gente tiene {fmtH(libres)} libres, pero no se pueden usar para adelantar OT: el plan va en fila ({fila}, una OT a la vez en cada máquina). Para que lleguen más OT hay que destrabar {c.nombre}{g && qc ? (qc.legacy
            ? ` (por ejemplo, en ⚙ Parámetros subir el máximo de armadores por OT, hoy ${params.max_armadores_ot || 1}, o las OT a la vez en Armado, hoy ${params.ots_armado_paralelo || 1})`
            : ` (por ejemplo, en Configuración → Etapas subir el máximo de personas por OT, hoy ${qc.max_por_ot || 1}, o las OT a la vez, hoy ${qc.ot_a_la_vez || 1})`) : ""}, no sumar gente.
        </div>
      )}
    </div>
  );
}

// Resumen de todo el plan: hasta cuándo va, horas extra por semana (según
// fechas objetivo) y las OT que no llegan a su semana.
export function ResumenHorizonte({ plan, base, modo, ots = [] }) {
  const porId = new Map(ots.map((p) => [p.id, p]));
  const horasExtra = plan.diasExtra.reduce((t, d) => t + d.horas, 0);
  const dias = (Date.parse(`${plan.hasta}T00:00:00Z`) - Date.parse(`${plan.desde}T00:00:00Z`)) / 86400000 + 1;
  const semanas = Math.ceil(dias / 7);
  const vencidas = plan.tarde.filter((t) => t.motivo === "atrasada");
  const noLlegan = plan.tarde.filter((t) => t.motivo !== "atrasada");
  return (
    <div className="mb-2 text-[13px]" aria-label="Resumen del plan">
      {plan.segmentos.length > 0 && (
        <div className="mb-2">🗓 El plan va del <b>{fechaCorta(plan.desde)}</b> al <b>{fechaCorta(plan.hasta)}</b> ({semanas === 1 ? "1 semana" : `${semanas} semanas`}).</div>
      )}
      {base === "objetivo" && plan.diasExtra.length > 0 && (
        <div className="mb-2" aria-label="Horas extra por semana">
          <div className="font-bold text-gypi-red mb-1">⏱ Horas extra en todo el plan (todas las semanas): {fmtH(horasExtra)}</div>
          <ul className="list-none m-0 p-0">
            {plan.extraPorSemana.map((s) => (
              <li key={s.desde}>
                Semana del {fechaCorta(s.desde)}: <b>{fmtH(s.horas)}</b>
                <span className="text-gypi-dim"> ({plan.diasExtra.filter((d) => inicioDeSemana(d.fecha, modo) === s.desde).map((d) => `${nombreDia(d.fecha)} ${fechaCorta(d.fecha)}`).join(", ")})</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!plan.tarde.length && plan.segmentos.length > 0 && (
        <div className="font-bold text-gypi-green mb-2">
          {base === "capacidad" ? "✅ Con el horario normal todas las OT llegan a su fecha límite." : plan.diasExtra.length ? "✅ Con esas horas extra todas las OT llegan a su fecha límite." : "✅ Todas las OT llegan a su fecha límite sin horas extra."}
        </div>
      )}
      {/* Las que ya estaban vencidas, aparte (Tadeo, 24/11): ninguna hora extra las salva */}
      {noLlegan.length > 0 && (
        <div className="mb-2" aria-label="OT que no llegan a su fecha límite">
          <div className="font-bold text-gypi-red mb-1">{base === "capacidad" ? `🔴 ${cuantas(noLlegan.length)} ${noLlegan.length === 1 ? "termina" : "terminan"} después de su fecha límite` : `🔴 ${cuantas(noLlegan.length)} no ${noLlegan.length === 1 ? "llega" : "llegan"} a su fecha límite`}</div>
          <ul className="list-none m-0 p-0">
            {noLlegan.map((t) => <li key={t.id} className="text-gypi-red-ink">{textoOt(porId.get(t.id) || t)}: {textoTarde(t)}</li>)}
          </ul>
        </div>
      )}
      {vencidas.length > 0 && (
        <div className="mb-2" aria-label="OT ya vencidas">
          <div className="font-bold text-gypi-red mb-1">⚫ {cuantas(vencidas.length)} ya {vencidas.length === 1 ? "tenía" : "tenían"} la fecha límite vencida antes de hoy</div>
          <div className="text-xs text-gypi-dim mb-1">No hay horas extra que las hagan llegar: conviene ponerles fecha nueva o terminarlas primero.</div>
          <ul className="list-none m-0 p-0">
            {vencidas.map((t) => <li key={t.id} className="text-gypi-red-ink">{textoOt(porId.get(t.id) || t)}: {textoTarde(t)}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}

export function FinDeCadaOt({ plan, ots, limites }) {
  const fin = (id) => plan.finPorOt.get(id);
  const pendiente = new Set(plan.pendientes.map((p) => p.id));
  return (
    <ul className="list-none m-0 p-0 mt-2 text-xs text-gypi-dim" aria-label="Fin de cada OT">
      {ots.filter((p) => fin(p.id)).map((p) => (
        pendiente.has(p.id)
          ? <li key={p.id}>{textoOt(p)} avanza hasta el {fechaCorta(fin(p.id))} y no termina en el próximo año</li>
          : <li key={p.id}>{textoOt(p)} termina el {fechaCorta(fin(p.id))}{limites.get(p.id) && fin(p.id) > limites.get(p.id) ? ` · después de su fecha límite (${fechaCorta(limites.get(p.id))})` : ""}</li>
      ))}
    </ul>
  );
}

const fechaHora = (iso) => new Date(iso).toLocaleString("es-AR", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "America/Argentina/Buenos_Aires" });

export function EstadoGuardado({ guardado, faltaMigracion, empleados }) {
  if (faltaMigracion) return <div role="alert" className="text-[13px] text-gypi-red mb-2">Para guardar el plan falta correr la migración 138 en Supabase.</div>;
  if (!guardado) return null;
  const nombre = (id) => (empleados || []).find((e) => e.id === id)?.nombre;
  if (guardado.estado === "confirmado") {
    const quien = nombre(guardado.confirmado_por);
    return (
      <div role="status" className="text-[13px] font-bold text-gypi-green mb-2">
        ✅ Plan confirmado{guardado.confirmado_at ? ` el ${fechaHora(guardado.confirmado_at)}` : ""}{quien ? ` por ${quien}` : ""}. La planta lo ve en 📅 Plan de la semana.
      </div>
    );
  }
  return <div role="status" className="text-[13px] text-gypi-amber-ink font-bold mb-2">📝 Hay un borrador guardado{guardado.updated_at ? ` (${fechaHora(guardado.updated_at)})` : ""}. La planta todavía no lo ve.</div>;
}

export function GuardarPlan({ cuerpo, confirmado, onGuardado, onFaltaMigracion }) {
  const [enviando, setEnviando] = useState(null);
  const [error, setError] = useState(null);
  const guardar = async (estado) => {
    setEnviando(estado); setError(null);
    try {
      const r = await apiFetch("/api/planificacion", { method: "POST", body: JSON.stringify(cuerpo(estado)) });
      const d = await r.json().catch(() => ({}));
      if (r.status === 409) onFaltaMigracion();
      if (!r.ok) throw new Error(d.error || "No se pudo guardar el plan.");
      onGuardado(d.plan);
    } catch (e) {
      setError(e.message);
    } finally {
      setEnviando(null);
    }
  };
  return (
    <div className="mt-3">
      {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => guardar("borrador")} disabled={!!enviando} className="g-btn g-btn-secondary">
          {enviando === "borrador" ? "Guardando…" : confirmado ? "Volver a borrador" : "Guardar borrador"}
        </button>
        <button type="button" onClick={() => guardar("confirmado")} disabled={!!enviando} className="g-btn g-btn-primary">
          {enviando === "confirmado" ? "Confirmando…" : confirmado ? "Confirmar de nuevo" : "Confirmar plan"}
        </button>
      </div>
      <div className="text-xs text-gypi-dim mt-1">El borrador lo ve solo gerencia. Al confirmar, la planta ve qué OT y qué etapa toca cada día. Confirmar reemplaza, desde hoy, el plan confirmado anterior.</div>
    </div>
  );
}

const pctTexto = (u) => (Number.isFinite(u) ? `${Math.round(u * 100)} %` : "—");
/** Rojo desde 100 %, ámbar desde 85 %, verde abajo. */
const colorCarga = (u) => (!Number.isFinite(u) || u >= 0.995 ? "red" : u >= 0.85 ? "amber" : "green");
const CLASE_TEXTO = { red: "text-gypi-red", amber: "text-gypi-amber-ink", green: "text-gypi-green" };
const CLASE_BARRA = { red: "bg-gypi-red", amber: "bg-gypi-amber", green: "bg-gypi-green" };
// Ancho de la barra de a 5 % (clases escritas enteras para que Tailwind las genere; sin style sueltos)
const ANCHOS = ["w-[0%]", "w-[5%]", "w-[10%]", "w-[15%]", "w-[20%]", "w-[25%]", "w-[30%]", "w-[35%]", "w-[40%]", "w-[45%]", "w-[50%]", "w-[55%]", "w-[60%]", "w-[65%]", "w-[70%]", "w-[75%]", "w-[80%]", "w-[85%]", "w-[90%]", "w-[95%]", "w-[100%]"];
const CLASE_BORDE = { red: "border-gypi-red", amber: "border-gypi-amber", green: "border-gypi-green" };

/** Procesos de la línea (máquinas y Armado) con su carga, el más cargado primero en `linea`. */
export function procesosLinea(carga) {
  const filas = [
    ...carga.maquinas.map((m) => ({ id: m.id, nombre: m.nombre, puestos: m.cantidad, paradas: m.paradas, necesarias: m.necesarias, disponibles: m.disponibles, extra: m.extra, uso: m.uso, tipo: "maquina" })),
    // Armado y las etapas de gente configuradas (09/12)
    ...(carga.gentes || [carga.armado]).filter((g) => g.activo).map((g) => ({ id: g.id, nombre: g.nombre, puestos: g.personas, paradas: 0, necesarias: g.necesarias, disponibles: g.disponibles, extra: g.extra, uso: g.uso, tipo: "armado" })),
  ];
  const linea = filas.reduce((a, b) => (!a || b.uso > a.uso ? b : a), null);
  return { filas, linea };
}

function Recuadro({ label, color, children, aria }) {
  return (
    <div className={`rounded-xl border-2 ${CLASE_BORDE[color]} bg-gypi-surf-hi p-3`} aria-label={aria}>
      <div className="text-xs text-gypi-dim font-semibold uppercase tracking-wide">{label}</div>
      {children}
    </div>
  );
}

/**
 * ③ arriba de todo (Tadeo, 02/12: "pasa casi desapercibido"): tres recuadros
 * grandes. Carga de la planta = el proceso más cargado de la línea (no la
 * gente); cuello de botella; gente ocupada con las horas ociosas y el aviso
 * de línea desbalanceada.
 */
export function TableroCarga({ carga, total = null }) {
  const { linea } = procesosLinea(carga);
  if (!linea) return null;
  const usoGente = carga.uso;
  const ociosas = Math.max(0, carga.disponibles - carga.necesarias);
  // Si hay menos gente que puestos, la que frena es la gente
  const frenaGente = usoGente != null && (!Number.isFinite(linea.uso) ? false : usoGente > linea.uso);
  const cuello = frenaGente
    ? { nombre: "Gente (operarios)", uso: usoGente, extra: carga.extra, libres: ociosas }
    : { nombre: linea.nombre, uso: linea.uso, extra: linea.extra, libres: Math.max(0, linea.disponibles - linea.necesarias) };
  const c = colorCarga(cuello.uso);
  const desbalance = !frenaGente && usoGente != null && Number.isFinite(linea.uso) && linea.uso - usoGente > 0.15 && ociosas > 0.5;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3" aria-label="Tablero de la carga">
      <Recuadro label="Carga de la planta" color={c} aria="Carga de la línea">
        <div className={`font-heading text-3xl font-bold ${CLASE_TEXTO[c]}`}>{pctTexto(cuello.uso)}</div>
        <div className="text-xs text-gypi-dim">La carga del cuello de botella: la planta no puede sacar más que eso.</div>
      </Recuadro>
      <Recuadro label="Cuello de botella" color={c} aria="Cuello de botella">
        <div className={`font-heading text-2xl font-bold ${CLASE_TEXTO[c]}`}>{cuello.nombre}</div>
        <div className="text-[13px]">{cuello.extra > 0.05 ? <b className="text-gypi-red">Faltan {fmtH(cuello.extra)}</b> : `Le quedan ${fmtH(cuello.libres)} libres`} en el período</div>
        {/* Tadeo, 13/12: "¿cómo el cuello puede tener horas libres?". Es la
            etapa más cargada, no la que está al 100 %: lo libre son ratos de espera. */}
        {!frenaGente && cuello.extra <= 0.05 && cuello.libres > 0.5 && (
          <div className="text-xs text-gypi-dim mt-0.5">Es la etapa más cargada ({pctTexto(cuello.uso)}). Esas horas libres son ratos en que espera que le llegue trabajo (por ejemplo al arrancar el plan o entre OT): no adelantan nada. Con más gente o máquinas acá, el plan termina antes.</div>
        )}
        {total?.cuello && <div className="text-xs text-gypi-dim mt-0.5">En toda la carga: {total.cuello.nombre}</div>}
      </Recuadro>
      <Recuadro label="Gente ocupada" color={frenaGente ? c : desbalance ? "amber" : "green"} aria="Gente ocupada">
        <div className={`font-heading text-3xl font-bold ${desbalance ? "text-gypi-amber-ink" : ""}`}>{pctTexto(usoGente)}</div>
        <div className="text-xs text-gypi-dim">{fmtH(carga.necesarias)} de {fmtH(carga.disponibles)} de los operarios{ociosas > 0.5 ? ` · ${fmtH(ociosas)} ociosas` : ""}</div>
        {frenaGente && <div className="text-xs font-semibold text-gypi-red mt-1">Hay menos gente que puestos: las máquinas esperan operarios.</div>}
        {desbalance && <div className="text-xs font-semibold text-gypi-amber-ink mt-1">⚠ Línea desbalanceada: sobra gente y falta {linea.nombre}. Sumar gente no adelanta OT.</div>}
      </Recuadro>
    </div>
  );
}

/** Carga de cada proceso de la línea con una barra (el cuello en rojo). */
export function BarrasProcesos({ carga, horasMaquina }) {
  const { filas, linea } = procesosLinea(carga);
  return (
    <div className="g-card mb-3" aria-label="Horas de máquina">
      <div className="g-label mb-1">🏭 Carga de cada proceso</div>
      <div className="text-xs text-gypi-dim mb-2">
        Horas que el plan le pone a cada proceso contra las que tiene: las horas en que la planta está abierta ({fmtH(horasMaquina)} en el período) × las máquinas, o × los armadores que pueden trabajar a la vez.
      </div>
      <ul className="list-none m-0 p-0">
        {filas.map((f) => {
          const color = colorCarga(f.uso);
          const ancho = ANCHOS[Number.isFinite(f.uso) ? Math.min(20, Math.round(f.uso * 20)) : 20];
          const dif = f.disponibles - f.necesarias;
          return (
            <li key={f.id} className="py-1.5 border-t border-gypi-border first:border-t-0" aria-label={`Carga de ${f.nombre}`}>
              <div className="flex items-baseline gap-2 text-[13px]">
                <span className={`flex-1 ${f.id === linea?.id ? "font-bold" : ""}`}>
                  <span>{f.nombre}</span>{f.puestos > 1 ? ` (${f.puestos}${f.tipo === "armado" ? (f.id === "armado" ? " armadores" : " personas") : ""})` : ""}
                  {f.id === linea?.id && <span className="ml-1 text-xs font-bold text-gypi-red">⚠ cuello</span>}
                  {f.paradas > 0 && <span className="block text-xs text-gypi-red">{f.paradas === 1 ? "1 parada" : `${f.paradas} paradas`}</span>}
                </span>
                <span className="text-gypi-dim">{fmtH(f.necesarias)} de {fmtH(f.disponibles)}</span>
                <span className={`font-bold w-14 text-right ${CLASE_TEXTO[color]}`}>{pctTexto(f.uso)}</span>
              </div>
              <div className="h-2.5 rounded-full bg-gypi-border mt-1 overflow-hidden" role="presentation">
                <div className={`h-full rounded-full ${CLASE_BARRA[color]} ${ancho}`} />
              </div>
              <div className={`text-xs mt-0.5 ${dif < -0.05 ? "text-gypi-red font-semibold" : "text-gypi-dim"}`}>{dif < -0.05 ? `Faltan ${fmtH(-dif)}` : `Libres ${fmtH(dif)}`}</div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function Dato({ label, valor }) {
  return (
    <div className="bg-gypi-surf-hi rounded-xl p-2.5">
      <div className="text-xs text-gypi-dim">{label}</div>
      <div className="text-base font-bold">{valor}</div>
    </div>
  );
}
