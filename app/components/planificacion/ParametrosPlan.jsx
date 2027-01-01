// app/components/planificacion/ParametrosPlan.jsx — 🗓 Planificación →
// ⚙ Parámetros de la planta (config_sistema clave "planificacion").
import { useEffect, useState } from "react";
import { sb, sbGetAll } from "../../lib/supabase";
import { operariosDePlanta, personalPlanta, PUESTOS_PLANTA, fueraDelCalculo } from "../../lib/cargaPlanta";
import { leerOperariosPlanta } from "../../lib/ganttPlan";
import {
  CLAVE_PLANIFICACION, ETAPAS_PLAN, PARAMETROS, GRUPOS_PARAMETROS, leerNumero, errorParametro,
  normalizarParametros, normalizarFeriados, divisionPlan, etapasPlanDe, MODOS_MECANIZADO,
  RELACIONES_TIPO, MODOS_CALCULO, UNIDADES_PANEL, calculoProceso,
} from "../../lib/planificacion";
import { TIPOS_PROYECTO, TIPO_GLOBAL } from "../../lib/tipoProyecto";
import { Chip } from "../ui";
import { errorInstalacion } from "../../lib/instalacionPlan";
import { CLASES_DT, errorDisenoTecnica } from "../../lib/disenoTecnicaPlan";
import { conComa, Cargando, FueraDelCalculo } from "./comun";
import { usePuestosCatalogo } from "../../lib/usePuestosCatalogo";
import { conProcesos, resumenPlanEtapa } from "../../lib/etapasProduccion";
import { anioConFeriados } from "../../lib/feriadosNacionales";

/** Con etapas configuradas (09/12) esto se carga en cada etapa de Configuración → Etapas. */
const EN_CADA_ETAPA = new Set(["min_placa", "min_metro_canto", "min_mecanizado", "min_armado_gabinete", "min_panel_corte", "min_panel_canto",
  "min_panel_mecanizado", "min_panel_armado", "maquinas_corte", "maquinas_cnc", "personas_canteadora", "pct_tiempo_canteadora_2", "max_armadores_ot", "ots_armado_paralelo"]);

// ─── Parámetros ─────────────────────────────────────────────────────────────

/** Los tiempos de "Placas, metros y gabinetes" (con "Paneles" no se usan). */
const SOLO_MEDIDAS = new Set(["min_placa", "min_metro_canto", "min_mecanizado", "min_armado_gabinete", "pct_mecanizado"]);
/** Minutos por panel ↔ paneles por hora (60 ÷ el otro). */
const invertir = (n) => (n > 0 ? Math.round((60 / n) * 1000) / 1000 : null);
const textoPanel = (minutos, unidad) => conComa(unidad === "hora" ? invertir(minutos) : minutos);

const TIPOS_TABLA = [...TIPOS_PROYECTO, TIPO_GLOBAL];

function RelacionesPorTipo({ textos, errores, onChange }) {
  const cambiar = (tipo, rel, valor) => onChange((t) => ({ ...t, [tipo]: { ...t[tipo], [rel]: valor } }));
  return (
    <div aria-label="Relaciones por tipo de proyecto">
      <div className="text-[13px] font-bold mb-1">Por tipo de proyecto</div>
      <div className="text-xs text-gypi-dim mb-2">Vienen cargados con el estudio de la planta (mecanizados de las OT con mecanizado). Gabinetes por placa se usa cuando la OT no tiene módulos ni etiquetas de módulo. &quot;Sin tipo&quot; es para las OT sin descripción.</div>
      <table className="w-full text-[13px]">
        <thead><tr className="text-gypi-dim text-left"><th className="font-normal">Tipo</th>{RELACIONES_TIPO.map((r) => <th key={r.id} className="font-normal">{r.label}</th>)}</tr></thead>
        <tbody>
          {TIPOS_TABLA.map((t) => (
            <tr key={t.id} className="border-t border-gypi-border align-top">
              <td className="py-1.5 pr-2">
                {t.nombre}
                {errores[t.id] && <div className="text-xs text-gypi-red">{errores[t.id]}</div>}
              </td>
              {RELACIONES_TIPO.map((r) => (
                <td key={r.id} className="py-1 pr-1">
                  <input className="g-input w-full" inputMode="decimal" aria-label={`${r.label} de ${t.nombre}`}
                    value={textos[t.id][r.id]} onChange={(e) => cambiar(t.id, r.id, e.target.value)} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ParametrosPlan({ empresaId, cfg, divisiones, etapas, onGuardado }) {
  // Equivalencia por paneles (Tadeo, 02/12): cómo se calculan las horas y en qué unidad se cargan los tiempos por panel
  const [modoCalc, setModoCalc] = useState(cfg.modo_calculo || "medidas");
  const [unidadPanel, setUnidadPanel] = useState(cfg.unidad_panel || "min");
  const [perforado, setPerforado] = useState(cfg.perforado_ensamble !== false);
  const [refuerzo, setRefuerzo] = useState(cfg.refuerzo_otras === true);
  const [textos, setTextos] = useState(() => Object.fromEntries(PARAMETROS.map((p) => [p.id,
    p.panel ? textoPanel(cfg[p.id], cfg.unidad_panel || "min") : conComa(cfg[p.id])])));
  const cambiarUnidad = (u) => {
    if (u === unidadPanel) return;
    // Lo escrito pasa a la otra unidad (3 min por panel = 20 paneles por hora)
    setTextos((t) => ({ ...t, ...Object.fromEntries(PARAMETROS.filter((p) => p.panel).map((p) => {
      const n = leerNumero(t[p.id]);
      return [p.id, n == null ? t[p.id] : conComa(invertir(n))];
    })) }));
    setUnidadPanel(u);
  };
  const [divisionId, setDivisionId] = useState(cfg.division_id || divisionPlan(divisiones, null)?.id || "");
  const division = divisionPlan(divisiones, divisionId);
  const [elegidas, setElegidas] = useState(() => etapasPlanDe(etapas, division, cfg.etapas));
  // O2 (28/11): los procesos que la empresa no hace (no suman horas ni ocupan máquinas)
  const [sinProceso, setSinProceso] = useState(() => new Set(cfg.sin_proceso || []));
  const [modoMec, setModoMec] = useState(cfg.modo_mecanizado || "tipo");
  const [textosTipo, setTextosTipo] = useState(() => Object.fromEntries(TIPOS_TABLA.map((t) => [t.id,
    Object.fromEntries(RELACIONES_TIPO.map((r) => [r.id, conComa(cfg.por_tipo?.[t.id]?.[r.id])]))])));
  const [feriados, setFeriados] = useState(() => cfg.feriados || []);
  // 🔧 Instalación (parte 42): instaladores por OT y gabinetes por persona por día de cada tipo
  const [textosInst, setTextosInst] = useState(() => ({
    personas_por_ot: conComa(cfg.instalacion?.personas_por_ot),
    gab_por_dia: Object.fromEntries(TIPOS_TABLA.map((t) => [t.id, conComa(cfg.instalacion?.gab_por_dia?.[t.id])])),
  }));
  // 📐 Diseño y Técnica (parte 47): días de Diseño, jornada, horas por tipo × clase y arquitectas
  const [textosDt, setTextosDt] = useState(() => textosDisenoTecnica(cfg.diseno_tecnica));
  const [estado, setEstado] = useState(null);
  const [guardando, setGuardando] = useState(false);

  // Los tiempos por panel se guardan siempre en minutos por panel
  const valores = Object.fromEntries(PARAMETROS.map((p) => {
    const n = leerNumero(textos[p.id]);
    return [p.id, p.panel && unidadPanel === "hora" && n != null ? invertir(n) : n];
  }));
  const errores = Object.fromEntries(PARAMETROS.map((p) => {
    const txt = textos[p.id].trim();
    if (txt && leerNumero(txt) == null) return [p.id, "Escribí solo el número"];
    if (p.panel && unidadPanel === "hora" && txt && valores[p.id] == null) return [p.id, "Tiene que ser más que 0"];
    if (p.panel && unidadPanel === "hora" && valores[p.id] != null && errorParametro(p, valores[p.id])) return [p.id, "Tiene que ser 0,5 o más"];
    return [p.id, errorParametro(p, valores[p.id])];
  }));
  const valoresTipo = Object.fromEntries(TIPOS_TABLA.map((t) => [t.id,
    Object.fromEntries(RELACIONES_TIPO.map((r) => [r.id, leerNumero(textosTipo[t.id][r.id])]))]));
  const erroresTipo = Object.fromEntries(TIPOS_TABLA.map((t) => [t.id, RELACIONES_TIPO.map((r) => {
    const txt = textosTipo[t.id][r.id].trim(), v = valoresTipo[t.id][r.id];
    if (!txt) return `${r.label}: falta el número`;
    return v == null ? `${r.label}: escribí solo el número` : (errorParametro(r, v) ? `${r.label}: ${errorParametro(r, v)}` : null);
  }).filter(Boolean).join(" · ")]));
  const valoresInst = {
    personas_por_ot: leerNumero(textosInst.personas_por_ot),
    gab_por_dia: Object.fromEntries(TIPOS_TABLA.map((t) => [t.id, leerNumero(textosInst.gab_por_dia[t.id])])),
  };
  const erroresInst = {
    personas_por_ot: !textosInst.personas_por_ot.trim() ? "Falta el número"
      : valoresInst.personas_por_ot == null ? "Escribí solo el número" : errorInstalacion("personas", valoresInst.personas_por_ot, { entero: true }),
    ...Object.fromEntries(TIPOS_TABLA.map((t) => [t.id, textosInst.gab_por_dia[t.id].trim() && valoresInst.gab_por_dia[t.id] == null
      ? "Escribí solo el número" : errorInstalacion("gab_por_dia", valoresInst.gab_por_dia[t.id])])),
  };
  const { valores: valoresDt, errores: erroresDt } = leerDisenoTecnica(textosDt);
  // Etapas de Configuración → Etapas con el tilde "Se planifica" (09/12): mandan sobre los 4 procesos de abajo
  const conf = conProcesos(normalizarParametros({ ...cfg, division_id: division?.id || null }), etapas, divisiones);
  const configuradas = !!conf?.procesos;
  const conPaneles = configuradas ? conf.procesos.some((q) => q.calculo === "paneles") : modoCalc === "paneles";
  const todosApagados = !configuradas && ETAPAS_PLAN.every((ep) => sinProceso.has(ep.id));
  const hayError = todosApagados || Object.values(errores).some(Boolean) || Object.values(erroresTipo).some(Boolean) || Object.values(erroresInst).some(Boolean)
    || Object.values(erroresDt).some(Boolean);
  const productivas = (etapas || []).filter((e) => e.codigo > 0);

  const guardar = async () => {
    if (hayError) return;
    setGuardando(true);
    setEstado(null);
    const valor = { ...valores, modo_calculo: modoCalc, unidad_panel: unidadPanel, perforado_ensamble: perforado, refuerzo_otras: refuerzo, modo_mecanizado: modoMec, por_tipo: valoresTipo, division_id: division?.id || null, etapas: elegidas, sin_proceso: ETAPAS_PLAN.map((ep) => ep.id).filter((id) => sinProceso.has(id)), feriados: normalizarFeriados(feriados), instalacion: valoresInst, diseno_tecnica: valoresDt };
    try {
      const rows = await sb.get(`config_sistema?clave=eq.${CLAVE_PLANIFICACION}&select=clave&limit=1`);
      if (rows?.length) await sb.patch(`config_sistema?clave=eq.${CLAVE_PLANIFICACION}`, { valor });
      else await sb.post("config_sistema", { clave: CLAVE_PLANIFICACION, valor });
      onGuardado(normalizarParametros(valor));
      setEstado("✅ Parámetros guardados");
    } catch (e) {
      setEstado(`No se pudo guardar: ${e.message}`);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <section aria-label="Parámetros de la planificación">
      <div className="text-[13px] text-gypi-dim mb-3 leading-normal">
        Con estos datos Gypi calcula cuántas horas lleva cada OT y cuántas horas tiene la planta por semana.
      </div>

      <div className="g-card mb-3.5">
        <div className="g-label mb-2">🪵 División y etapas</div>
        <label htmlFor="plan-division" className="text-xs text-gypi-dim block mb-1">División que se planifica</label>
        <select id="plan-division" className="g-input w-full mb-3" value={division?.id || ""} onChange={(e) => setDivisionId(e.target.value)}>
          <option value="">Elegí la división</option>
          {(divisiones || []).filter((d) => d.id).map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
        </select>
        {configuradas ? <>
          <div className="text-xs text-gypi-dim mb-2">Gypi planifica con las etapas que tienen el tilde &quot;Se planifica&quot; en Configuración → Etapas, en este orden. Sus tiempos, máquinas y personas se cargan ahí.</div>
          {conf.procesos.map((q, i) => (
            <div key={q.id} className="text-[13px] mb-1.5"><b>{i + 1}. {q.icon ? `${q.icon} ` : ""}{q.nombre}</b><span className="block text-xs text-gypi-dim">{resumenPlanEtapa(q)}</span></div>
          ))}
        </> : <>
        <div className="text-xs text-gypi-dim mb-2">Gypi calcula las horas con cuatro procesos: {ETAPAS_PLAN.map((ep) => calculoProceso({ modo_calculo: modoCalc }, ep.id)).join(", ")}. Elegí cuál de tus etapas hace cada uno (se ve con su nombre en el plan y el Gantt), o marcá los que tu planta no hace.</div>
        {ETAPAS_PLAN.map((ep) => {
          const no = sinProceso.has(ep.id);
          const cambiar = (v) => {
            const s = new Set(sinProceso);
            if (v === "no") s.add(ep.id); else s.delete(ep.id);
            setSinProceso(s);
            setElegidas({ ...elegidas, [ep.id]: v && v !== "no" ? Number(v) : null });
          };
          return (
            <div key={ep.id} className="mb-2">
              <div className="flex items-baseline gap-1.5 mb-1">
                <label htmlFor={`plan-etapa-${ep.id}`} className="text-xs text-gypi-dim">{ep.nombre} es la etapa…</label>
                <span className="text-xs text-gypi-dim">(se calcula {calculoProceso({ modo_calculo: modoCalc }, ep.id)})</span>
              </div>
              <select id={`plan-etapa-${ep.id}`} className="g-input w-full" value={no ? "no" : (elegidas[ep.id] ?? "")} onChange={(e) => cambiar(e.target.value)}>
                <option value="">Ninguna</option>
                <option value="no">🚫 Mi planta no hace este proceso</option>
                {productivas.map((e) => <option key={e.codigo} value={e.codigo}>{e.icon ? `${e.icon} ` : ""}{e.nombre}</option>)}
              </select>
            </div>
          );
        })}
        {todosApagados && <div role="alert" className="text-[13px] text-gypi-red">Tiene que quedar al menos un proceso: si no, no hay nada que planificar.</div>}
        </>}
      </div>

      {GRUPOS_PARAMETROS.filter((g) => (g.id !== "paneles" || conPaneles) && !(configuradas && g.id === "maquinas")).map((g) => (
        <div key={g.id} className="g-card mb-3.5">
          <div className="g-label mb-2">{g.titulo}</div>
          {g.id === "tiempos" && !configuradas && (
            <div className="mb-3">
              <div className="text-[13px] font-bold mb-1">Calcular las horas por</div>
              <div className="flex gap-2 flex-wrap" role="group" aria-label="Cómo se calculan las horas">
                {MODOS_CALCULO.map((m) => <Chip key={m.id} active={modoCalc === m.id} onClick={() => setModoCalc(m.id)}>{m.label}</Chip>)}
              </div>
              <div className="text-xs text-gypi-dim mt-1">{MODOS_CALCULO.find((m) => m.id === modoCalc)?.ayuda}</div>
            </div>
          )}
          {g.id === "paneles" && configuradas && (
            <div className="text-xs text-gypi-dim mb-3">Para las etapas que se calculan por paneles: cómo estimar los paneles de las OT sin despiece cargado.</div>
          )}
          {g.id === "paneles" && !configuradas && (
            <div className="mb-3">
              <div className="text-xs text-gypi-dim mb-2">Horas de cada proceso = paneles que pasan por él × tiempo por panel. Las máquinas de abajo (seccionadoras, CNC, canteadora con 2 personas) se siguen usando.</div>
              <div className="text-[13px] font-bold mb-1">Cargar los tiempos en</div>
              <div className="flex gap-2 flex-wrap" role="group" aria-label="Unidad de los tiempos por panel">
                {UNIDADES_PANEL.map((u) => <Chip key={u.id} active={unidadPanel === u.id} onClick={() => cambiarUnidad(u.id)}>{u.label}</Chip>)}
              </div>
            </div>
          )}
          {g.id === "relaciones" && (configuradas || modoCalc !== "paneles") && (
            <div className="mb-3">
              <div className="text-[13px] font-bold mb-1">Cómo se calculan los mecanizados</div>
              <div className="flex gap-2 flex-wrap" role="group" aria-label="Cálculo de los mecanizados">
                {MODOS_MECANIZADO.map((m) => <Chip key={m.id} active={modoMec === m.id} onClick={() => setModoMec(m.id)}>{m.label}</Chip>)}
              </div>
              <div className="text-xs text-gypi-dim mt-1">{MODOS_MECANIZADO.find((m) => m.id === modoMec)?.ayuda} Si la planilla trae MECANIZADOS, se usa ese número.</div>
            </div>
          )}
          {PARAMETROS.filter((p) => p.grupo === g.id && (p.id !== "pct_mecanizado" || modoMec === "porcentaje") && (configuradas ? !EN_CADA_ETAPA.has(p.id) : modoCalc !== "paneles" || !SOLO_MEDIDAS.has(p.id))).map((p) => (
            <div key={p.id} className="mb-3">
              <label htmlFor={`plan-${p.id}`} className="text-[13px] font-bold block mb-1">{p.label} <span className="font-normal text-gypi-dim">({p.panel ? (unidadPanel === "hora" ? "paneles por hora" : "min por panel") : p.unidad})</span></label>
              <input id={`plan-${p.id}`} className="g-input w-full" inputMode="decimal" value={textos[p.id]}
                onChange={(e) => setTextos({ ...textos, [p.id]: e.target.value })} placeholder="Sin cargar" />
              {errores[p.id] ? <div className="text-xs text-gypi-red mt-1">{errores[p.id]}</div>
                : p.ayuda && <div className="text-xs text-gypi-dim mt-1">{p.ayuda}</div>}
            </div>
          ))}
          {g.id === "paneles" && (
            <label className="flex items-start gap-2 text-[13px] mb-1">
              <input type="checkbox" className="mt-0.5 w-5 h-5" checked={perforado} onChange={(e) => setPerforado(e.target.checked)} />
              <span><b>Contar el perforado de ensamble</b><span className="block text-xs text-gypi-dim">Cada panel que va en un módulo cuenta también como mecanizado (minifix, tarugos, bisagras). Solo cambia las OT con despiece cargado; en las estimadas manda el % de arriba.</span></span>
            </label>
          )}
          {g.id === "relaciones" && <RelacionesPorTipo textos={textosTipo} errores={erroresTipo} onChange={setTextosTipo} />}
          {g.id === "personal" && (
            // Tadeo, 21/12: alguien de Aluminio con 2° puesto en Armado de Muebles
            <label className="flex items-start gap-2 text-[13px] cursor-pointer min-h-[44px] mb-2">
              <input type="checkbox" className="mt-0.5 w-5 h-5" checked={refuerzo} onChange={(e) => setRefuerzo(e.target.checked)} />
              <span><b>Contar gente de otras divisiones</b> con puesto 2° o 3° en esta línea
                <span className="block text-xs text-gypi-dim">Apagado, solo se muestran como refuerzo posible. Prendido, cuentan en Planificación, Gantt, Trello y Balanceo con ese puesto, su horario y sus vacaciones.</span></span>
            </label>
          )}
          {g.id === "personal" && <PersonalPorPuesto empresaId={empresaId} divisiones={divisiones} division={division} valores={{ ...(configuradas ? { ...valores, procesos: conf.procesos } : valores), refuerzo_otras: refuerzo }} />}
        </div>
      ))}

      <InstalacionParametros textos={textosInst} errores={erroresInst} onChange={setTextosInst} />

      <DisenoTecnicaParametros empresaId={empresaId} textos={textosDt} errores={erroresDt} onChange={setTextosDt} />

      <FeriadosPlan feriados={feriados} onChange={setFeriados} />

      {estado && <div role="status" className="text-[13px] text-gypi-dim mb-2">{estado}</div>}
      <button type="button" onClick={guardar} disabled={guardando || hayError} className="g-btn g-btn-primary w-full">
        {guardando ? "Guardando…" : "Guardar parámetros"}
      </button>
    </section>
  );
}

// 🔧 Instalación (parte 42; app/lib/instalacionPlan.js): con esto Gypi calcula
// los días de obra de cada OT = gabinetes ÷ (gabinetes por persona por día) ÷
// instaladores, de a medio día. En el Detalle de la OT se corrige a mano.
function InstalacionParametros({ textos, errores, onChange }) {
  return (
    <div className="g-card mb-3.5" aria-label="Parámetros de la instalación">
      <div className="g-label mb-2">🔧 Instalación</div>
      <div className="text-xs text-gypi-dim mb-3">Días de obra de cada OT = gabinetes ÷ gabinetes que instala una persona por día ÷ instaladores que van. Se redondea de a medio día. En el Detalle de la OT se puede corregir a mano.</div>
      <label htmlFor="inst-personas" className="text-[13px] font-bold block mb-1">Instaladores por OT <span className="font-normal text-gypi-dim">(personas, si la OT no dice otra cosa)</span></label>
      <input id="inst-personas" className="g-input w-full" inputMode="numeric" value={textos.personas_por_ot}
        onChange={(e) => onChange((t) => ({ ...t, personas_por_ot: e.target.value }))} />
      {errores.personas_por_ot && <div className="text-xs text-gypi-red mt-1">{errores.personas_por_ot}</div>}
      <div className="text-[13px] font-bold mt-3 mb-1">Gabinetes que instala una persona por día</div>
      <div className="text-xs text-gypi-dim mb-2">Por tipo de proyecto. Vacío = las OT de ese tipo usan &quot;Sin tipo&quot;; si también está vacío, hay que poner los días a mano.</div>
      <table className="w-full text-[13px]">
        <tbody>
          {TIPOS_TABLA.map((t) => (
            <tr key={t.id} className="border-t border-gypi-border align-top">
              <td className="py-1.5 pr-2">
                {t.nombre}
                {errores[t.id] && <div className="text-xs text-gypi-red">{errores[t.id]}</div>}
              </td>
              <td className="py-1 w-[40%]">
                <input className="g-input w-full" inputMode="decimal" placeholder="Sin cargar" aria-label={`Gabinetes que instala una persona por día en ${t.nombre}`}
                  value={textos.gab_por_dia[t.id]} onChange={(e) => onChange((x) => ({ ...x, gab_por_dia: { ...x.gab_por_dia, [t.id]: e.target.value } }))} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// 📐 Diseño y Técnica (parte 47; app/lib/disenoTecnicaPlan.js): Diseño lleva
// días hábiles fijos; Técnica, las horas de la tabla tipo × clase A/B/C. Las
// arquitectas se eligen del personal con qué % de su tiempo hace Técnica.
function textosDisenoTecnica(dt) {
  return {
    dias_diseno: conComa(dt?.dias_diseno),
    horas_dia: conComa(dt?.horas_dia),
    horas: Object.fromEntries(TIPOS_TABLA.map((t) => [t.id, Object.fromEntries(CLASES_DT.map((c) => [c, conComa(dt?.horas?.[t.id]?.[c])]))])),
    arquitectas: (dt?.arquitectas || []).map((a) => ({ id: a.id, pct_tecnica: conComa(a.pct_tecnica) })),
  };
}

function leerDisenoTecnica(t) {
  const num = (txt) => leerNumero(txt);
  const err = (txt, campo, opts) => {
    if (!String(txt ?? "").trim()) return null;
    const n = num(txt);
    return n == null ? "Escribí solo el número" : errorDisenoTecnica(campo, n, opts);
  };
  const valores = {
    dias_diseno: num(t.dias_diseno),
    horas_dia: num(t.horas_dia),
    horas: Object.fromEntries(TIPOS_TABLA.map((x) => [x.id, Object.fromEntries(CLASES_DT.map((c) => [c, num(t.horas[x.id][c])]))])),
    arquitectas: t.arquitectas.map((a) => ({ id: a.id, pct_tecnica: num(a.pct_tecnica) })),
  };
  const errores = {
    dias_diseno: !t.dias_diseno.trim() ? "Falta el número" : err(t.dias_diseno, "dias_diseno"),
    horas_dia: !t.horas_dia.trim() ? "Falta el número" : err(t.horas_dia, "horas_dia"),
    ...Object.fromEntries(TIPOS_TABLA.map((x) => [`h_${x.id}`, CLASES_DT.map((c) => {
      const e = err(t.horas[x.id][c], "horas_tecnica");
      return e ? `${c}: ${e}` : null;
    }).filter(Boolean).join(" · ") || null])),
    ...Object.fromEntries(t.arquitectas.map((a) => [`a_${a.id}`, !String(a.pct_tecnica).trim() ? "Falta el %" : err(a.pct_tecnica, "pct_tecnica", { entero: true })])),
  };
  return { valores, errores };
}

function DisenoTecnicaParametros({ empresaId, textos, errores, onChange }) {
  const [personal, setPersonal] = useState(null);
  const [nueva, setNueva] = useState("");
  useEffect(() => {
    if (!empresaId) return;
    let vivo = true;
    sbGetAll(`empleados?empresa_id=eq.${empresaId}&activo=eq.true&select=id,nombre&order=nombre.asc`, { maxFilas: 2000 })
      .then((r) => { if (vivo) setPersonal(r?.data || []); })
      .catch(() => { if (vivo) setPersonal([]); });
    return () => { vivo = false; };
  }, [empresaId]);
  const nombre = (id) => (personal || []).find((e) => String(e.id) === String(id))?.nombre || "Persona que ya no está activa";
  const elegidas = new Set(textos.arquitectas.map((a) => String(a.id)));
  const libres = (personal || []).filter((e) => !elegidas.has(String(e.id)));
  const cambiarHoras = (tipo, clase, valor) => onChange((t) => ({ ...t, horas: { ...t.horas, [tipo]: { ...t.horas[tipo], [clase]: valor } } }));
  const cambiarPct = (id, valor) => onChange((t) => ({ ...t, arquitectas: t.arquitectas.map((a) => (a.id === id ? { ...a, pct_tecnica: valor } : a)) }));
  const agregar = () => {
    if (!nueva) return;
    onChange((t) => ({ ...t, arquitectas: [...t.arquitectas, { id: nueva, pct_tecnica: "100" }] }));
    setNueva("");
  };
  const quitar = (id) => onChange((t) => ({ ...t, arquitectas: t.arquitectas.filter((a) => a.id !== id) }));

  return (
    <div className="g-card mb-3.5" aria-label="Parámetros de Diseño y Técnica">
      <div className="g-label mb-2">📐 Diseño y Técnica</div>
      <div className="text-xs text-gypi-dim mb-3">Diseño (relevamiento, diseño y aprobación) lleva siempre los mismos días hábiles. Técnica lleva las horas de la tabla según el tipo de proyecto y la clase A, B o C de la OT. En el Detalle de la OT se pueden corregir a mano.</div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor="dt-dias" className="text-[13px] font-bold block mb-1">Días de Diseño <span className="font-normal text-gypi-dim">(días hábiles)</span></label>
          <input id="dt-dias" className="g-input w-full" inputMode="decimal" value={textos.dias_diseno}
            onChange={(e) => onChange((t) => ({ ...t, dias_diseno: e.target.value }))} />
          {errores.dias_diseno && <div className="text-xs text-gypi-red mt-1">{errores.dias_diseno}</div>}
        </div>
        <div>
          <label htmlFor="dt-horas-dia" className="text-[13px] font-bold block mb-1">Jornada <span className="font-normal text-gypi-dim">(horas por día)</span></label>
          <input id="dt-horas-dia" className="g-input w-full" inputMode="decimal" value={textos.horas_dia}
            onChange={(e) => onChange((t) => ({ ...t, horas_dia: e.target.value }))} />
          {errores.horas_dia ? <div className="text-xs text-gypi-red mt-1">{errores.horas_dia}</div>
            : <div className="text-xs text-gypi-dim mt-1">8:30 a 17:30 = 9 horas.</div>}
        </div>
      </div>

      <div className="text-[13px] font-bold mt-3 mb-1">Horas de Técnica por tipo y clase</div>
      <div className="text-xs text-gypi-dim mb-2">Horas de una arquitecta para hacer la planilla técnica de una OT. Vacío = las OT de ese tipo usan &quot;Sin tipo&quot;; si también está vacío, hay que poner las horas a mano en la OT.</div>
      <table className="w-full text-[13px]">
        <thead><tr className="text-gypi-dim text-left"><th className="font-normal">Tipo</th>{CLASES_DT.map((c) => <th key={c} className="font-normal">Clase {c}</th>)}</tr></thead>
        <tbody>
          {TIPOS_TABLA.map((t) => (
            <tr key={t.id} className="border-t border-gypi-border align-top">
              <td className="py-1.5 pr-2">
                {t.nombre}
                {errores[`h_${t.id}`] && <div className="text-xs text-gypi-red">{errores[`h_${t.id}`]}</div>}
              </td>
              {CLASES_DT.map((c) => (
                <td key={c} className="py-1 pr-1">
                  <input className="g-input w-full" inputMode="decimal" placeholder="—" aria-label={`Horas de Técnica de ${t.nombre} clase ${c}`}
                    value={textos.horas[t.id][c]} onChange={(e) => cambiarHoras(t.id, c, e.target.value)} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="text-[13px] font-bold mt-3 mb-1">Arquitectas</div>
      <div className="text-xs text-gypi-dim mb-2">Qué parte de su tiempo hace Técnica; el resto es Diseño. Cada una hace una planilla por vez.</div>
      {textos.arquitectas.length === 0 && <div className="text-xs text-gypi-dim mb-2">Todavía no hay arquitectas elegidas.</div>}
      {textos.arquitectas.map((a) => {
        const pct = leerNumero(a.pct_tecnica);
        return (
          <div key={a.id} className="mb-2">
          <div className="flex items-center gap-2">
            <span className="flex-1 min-w-0 text-[13px] truncate">{personal ? nombre(a.id) : "…"}</span>
            <input className="g-input w-[90px]" inputMode="numeric" aria-label={`% de Técnica de ${personal ? nombre(a.id) : "la arquitecta"}`}
              value={a.pct_tecnica} onChange={(e) => cambiarPct(a.id, e.target.value)} />
            <span className="text-xs text-gypi-dim w-[120px]">{pct != null && pct >= 0 && pct <= 100 ? `% Técnica · ${100 - pct} % Diseño` : "% Técnica"}</span>
            <button type="button" className="g-btn g-btn-secondary" aria-label={`Quitar a ${personal ? nombre(a.id) : "la arquitecta"}`} onClick={() => quitar(a.id)}>✕</button>
          </div>
            {errores[`a_${a.id}`] && <div className="text-xs text-gypi-red mt-1">{errores[`a_${a.id}`]}</div>}
          </div>
        );
      })}
      <div className="flex gap-2">
        <select className="g-input flex-1" aria-label="Elegir arquitecta" value={nueva} onChange={(e) => setNueva(e.target.value)} disabled={!personal}>
          <option value="">{personal ? "Elegí una persona del personal" : "Cargando personal…"}</option>
          {libres.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
        </select>
        <button type="button" className="g-btn g-btn-secondary" disabled={!nueva} onClick={agregar}>➕ Agregar</button>
      </div>
    </div>
  );
}

// Feriados (Tadeo, 01/11): ese día no se planifica aunque la grilla de
// horarios tenga horas; en el Gantt queda vacío como un fin de semana.
function FeriadosPlan({ feriados, onChange }) {
  const [fecha, setFecha] = useState("");
  const [nombre, setNombre] = useState("");
  const agregar = () => {
    if (!fecha) return;
    onChange(normalizarFeriados([...feriados, { fecha, nombre }]));
    setFecha("");
    setNombre("");
  };
  const corta = (f) => `${Number(f.slice(8, 10))}/${Number(f.slice(5, 7))}/${f.slice(0, 4)}`;
  return (
    <section className="g-card mb-3.5" aria-label="Feriados">
      <div className="g-label mb-2">📅 Feriados</div>
      <div className="text-xs text-gypi-dim mb-2">El plan sigue la grilla de horarios. Un feriado no se trabaja aunque la grilla tenga horas, salvo que el plan le ponga horas extra.</div>
      {!anioConFeriados(new Date().getFullYear()) && <div role="alert" className="text-xs text-gypi-red mb-2">⚠ Gypi todavía no tiene los feriados nacionales de {new Date().getFullYear()}: cargalos acá abajo o avisale a soporte.</div>}
      <div className="text-xs text-gypi-dim mb-2">Los feriados nacionales (Carnaval, Semana Santa, 24/3, 9/7…) ya están incluidos solos. Acá cargá solo los días propios de la empresa, como un cierre de planta o un feriado provincial.</div>
      <div className="flex flex-wrap gap-2 mb-2">
        <input type="date" aria-label="Fecha del feriado" className="g-input flex-1 min-w-0" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        <input aria-label="Nombre del feriado" className="g-input flex-1 min-w-0" placeholder="Nombre (opcional)" value={nombre} onChange={(e) => setNombre(e.target.value)} />
        <button type="button" className="g-btn" onClick={agregar} disabled={!fecha}>Agregar</button>
      </div>
      {feriados.length === 0 ? <div className="text-xs text-gypi-dim">No hay días propios cargados.</div> : (
        <ul className="list-none m-0 p-0">
          {feriados.map((f) => (
            <li key={f.fecha} className="flex items-center justify-between border-t border-gypi-border py-1 text-[13px]">
              <span><b>{corta(f.fecha)}</b>{f.nombre ? ` · ${f.nombre}` : ""}</span>
              <button type="button" className="g-btn min-h-11" aria-label={`Quitar el feriado del ${corta(f.fecha)}`} onClick={() => onChange(feriados.filter((x) => x.fecha !== f.fecha))}>✕</button>
            </li>
          ))}
        </ul>
      )}
      <div className="text-xs text-gypi-dim mt-2">Se guarda con &quot;Guardar parámetros&quot;.</div>
    </section>
  );
}

// Operarios de la grilla por puesto (ficha de cada uno) contra lo que piden
// las máquinas. Los de "Otra línea" no cuentan para la planificación.
function PersonalPorPuesto({ empresaId, divisiones, division, valores }) {
  const [empleados, setEmpleados] = useState(null);
  const catalogoPuestos = usePuestosCatalogo();
  useEffect(() => {
    if (!empresaId) return;
    let vivo = true;
    leerOperariosPlanta(`empresa_id=eq.${empresaId}&`, "id,nombre,rol,division,diagrama,activo").then((r) => { if (vivo) setEmpleados(r.data || []); }).catch(() => { if (vivo) setEmpleados([]); });
    return () => { vivo = false; };
  }, [empresaId]);
  if (empleados === null) return <Cargando />;
  const otraLinea = operariosDePlanta(empleados.filter((e) => e.puesto_planta === "otra_linea")
    .map((e) => ({ ...e, puesto_planta: null })), divisiones, division).length;
  const p = personalPlanta(operariosDePlanta(empleados, divisiones, division, valores), valores);
  const sinMigracion = empleados.length > 0 && empleados.every((e) => e.puesto_planta === undefined);
  const nombrePuesto = (id) => (valores.procesos || PUESTOS_PLANTA).find((x) => x.id === id)?.nombre || id;
  const fila = (nombre, hay, hacen) => (
    <tr key={nombre} className="border-t border-gypi-border">
      <td className="py-1 pr-2">{nombre}</td>
      <td className="py-1 px-2 text-right font-bold">{hay}</td>
      <td className="py-1 pl-2 text-right text-gypi-dim">{hacen ?? "—"}</td>
    </tr>
  );
  return (
    <div className="mt-1" aria-label="Operarios por puesto">
      <div className="text-[13px] font-bold mb-1">Operarios de la grilla de horarios ({p.total})</div>
      {sinMigracion ? (
        <div className="text-xs text-gypi-dim mb-2">Falta correr la migración 140 para cargar el puesto de cada operario.</div>
      ) : (
        <div className="text-xs text-gypi-dim mb-2">El puesto se elige en la ficha de cada operario (Personal → editar). Los de Otra línea, como Puertas, no se planifican.</div>
      )}
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-xs text-gypi-dim text-left">
            <th className="font-normal pr-2">Puesto</th>
            <th className="font-normal px-2 text-right">Hay</th>
            <th className="font-normal pl-2 text-right">Hacen falta</th>
          </tr>
        </thead>
        <tbody>
          {valores.procesos
            // Etapas configuradas (09/12): una fila por etapa; la de Armado (o la primera de gente) con los que arman
            ? valores.procesos.map((q) => (q.id === p.idArmado ? fila(q.nombre, p.armadores, null)
              : fila(q.nombre, p.categorizados && q.id in p.porPuesto ? p.porPuesto[q.id] : "—", q.tipo_puesto === "maquina" ? p.necesarios[q.id] : null)))
            : PUESTOS_PLANTA.filter((x) => x.id !== "otra_linea" && x.id !== "armado").map((x) => fila(x.nombre, p.categorizados ? p.porPuesto[x.id] : "—", p.necesarios[x.id]))}
          {(!valores.procesos || !valores.procesos.some((q) => q.id === p.idArmado)) && fila("Armado", p.armadores, null)}
          {p.categorizados && p.sinPuesto > 0 && fila("Sin puesto (arman)", p.sinPuesto, null)}
          {otraLinea > 0 && fila("Otra línea (no se planifica)", otraLinea, null)}
        </tbody>
      </table>
      {!p.categorizados && p.total > 0 && (
        <div className="text-xs text-gypi-dim mt-2">Nadie tiene puesto todavía: arman los que sobran de las máquinas.</div>
      )}
      {p.movidos.length > 0 && (
        // 2° y 3° puesto (10/12): los que sobran en su máquina y pasan a otro puesto
        <div className="text-xs text-gypi-dim mt-2" aria-label="Pasan a otro puesto">
          Sobran en su máquina y pasan a su otro puesto: {p.movidos.map((m) => `${m.operario.nombre || "Operario"} (${nombrePuesto(m.de)} → ${nombrePuesto(m.a)})`).join(", ")}.
        </div>
      )}
      {p.avisos.map((a) => <div key={a} role="alert" className="text-xs text-gypi-red mt-1">⚠ {a}</div>)}
      {/* Quiénes no cuentan o no suman horas (Tadeo, 13/12) */}
      <div className="mt-2"><FueraDelCalculo fuera={fueraDelCalculo(empleados, divisiones, division, valores, null, catalogoPuestos)} /></div>
    </div>
  );
}
