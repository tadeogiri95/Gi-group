"use client";
// app/components/BalanceoLinea.jsx — Producción → ⚖️ Balanceo (Tadeo, 03/12).
// Simulador de balanceo de línea: arranca con los números de hoy (Parámetros
// de planificación, la grilla de horarios y la carga de las OT abiertas) y
// deja probar puestos, minutos por panel, horas y eficiencia sin guardar nada
// en la base. Lo probado se recuerda en este navegador. El cálculo está en
// app/lib/balanceoLinea.js.
import { useEffect, useMemo, useState } from "react";
import { sb, sbGetAll } from "../lib/supabase";
import { useAuth } from "../context/AuthContext";
import { otsEnPausa } from "../lib/pausaOt";
import { leerAvanceYHoras } from "../lib/otEnCursoDatos";
import { piezasConManual } from "../lib/avanceManual";
import { leerOperariosPlanta } from "../lib/ganttPlan";
import { operariosDePlanta, leerPiezasPlan, panelesPorOt, modulosPorOt, fueraDelCalculo } from "../lib/cargaPlanta";
import {
  CLAVE_PLANIFICACION, normalizarParametros, divisionPlan, otsPlanificables, etapasPlanDe, procesosDeEmpresa, leerNumero,
} from "../lib/planificacion";
import { conProcesos } from "../lib/etapasProduccion";
import { TIPOS_FUERA, ausenciasDe } from "../lib/capacidadReal";
import { hoyArg } from "../lib/dates";
import { escenarioActual, sinLosQueFaltan, diasHabilesSemana, simularBalanceo, sugerencia, cambiarEtapa, limpiarEscenario, conTotal, puestoDe, textoGente, ocupaEtapa, personasDe } from "../lib/balanceoLinea";
import { Chip, Button } from "./ui";
import { Cargando, FueraDelCalculo } from "./planificacion/comun";
import { usePuestosCatalogo } from "../lib/usePuestosCatalogo";

const ANCHOS = ["w-[0%]", "w-[5%]", "w-[10%]", "w-[15%]", "w-[20%]", "w-[25%]", "w-[30%]", "w-[35%]", "w-[40%]", "w-[45%]", "w-[50%]", "w-[55%]", "w-[60%]", "w-[65%]", "w-[70%]", "w-[75%]", "w-[80%]", "w-[85%]", "w-[90%]", "w-[95%]", "w-[100%]"];
const ancho = (u) => ANCHOS[Math.max(0, Math.min(20, Math.round((u || 0) * 20)))];
const colorUso = (e) => (e.esCuello ? "red" : e.uso >= 0.85 ? "amber" : "green");
const BARRA = { red: "bg-gypi-red", amber: "bg-gypi-amber", green: "bg-gypi-green" };

const num = (v, d = 0) => (Number.isFinite(v) ? v.toLocaleString("es-AR", { maximumFractionDigits: d }) : "—");
const pct = (u) => `${Math.round((u || 0) * 100)} %`;

function leerLocal(clave) {
  try { return JSON.parse(localStorage.getItem(clave) || "null"); } catch { return null; }
}
function guardarLocal(clave, valor) {
  try { if (valor == null) localStorage.removeItem(clave); else localStorage.setItem(clave, JSON.stringify(valor)); } catch { /* sin almacenamiento */ }
}

/** Campo numérico que acepta coma; avisa hacia arriba solo con un número válido. */
function Numero({ label, valor, onCambiar, min = 0, max = 100000, unidad = "", id }) {
  const [texto, setTexto] = useState(String(valor ?? "").replace(".", ","));
  useEffect(() => { setTexto((t) => (leerNumero(t) === valor ? t : String(valor ?? "").replace(".", ","))); }, [valor]);
  return (
    <label htmlFor={id} className="block text-xs text-gypi-dim">
      {label}
      <span className="flex items-center gap-1.5 mt-0.5">
        <input id={id} className="g-input w-full" inputMode="decimal" value={texto}
          onChange={(e) => {
            setTexto(e.target.value);
            const n = leerNumero(e.target.value);
            if (n != null && n >= min && n <= max) onCambiar(n);
          }} />
        {unidad && <span className="text-xs text-gypi-dim whitespace-nowrap">{unidad}</span>}
      </span>
    </label>
  );
}

function Puestos({ etapa, onCambiar }) {
  const p = puestoDe(etapa);
  return (
    <div className="flex items-center gap-2" role="group" aria-label={`Puestos de ${etapa.nombre}`}>
      <Button size="sm" variant="secondary" aria-label={`Un puesto menos en ${etapa.nombre}`} disabled={etapa.puestos <= 0} onClick={() => onCambiar({ puestos: etapa.puestos - 1 })}>−</Button>
      <span className="text-sm font-bold min-w-[96px] text-center">{etapa.puestos} {etapa.puestos === 1 ? p.uno : p.varios}</span>
      <Button size="sm" variant="secondary" aria-label={`Un puesto más en ${etapa.nombre}`} disabled={etapa.puestos >= 30} onClick={() => onCambiar({ puestos: etapa.puestos + 1 })}>+</Button>
    </div>
  );
}

/** Personas por máquina (11/12: en cualquier etapa de máquinas; la canteadora de siempre, 1 o 2). */
function PersonasMaquina({ etapa, factor, onCambiar }) {
  const v = personasDe(etapa);
  const tope = etapa.dosPersonas ? 2 : 10;
  return (
    <div>
      <div className="flex items-center gap-2" role="group" aria-label={`Personas por máquina en ${etapa.nombre}`}>
        <Button size="sm" variant="secondary" aria-label={`Una persona menos por máquina en ${etapa.nombre}`} disabled={v <= 1} onClick={() => onCambiar({ personasPorPuesto: v - 1 })}>−</Button>
        <span className="text-sm font-bold min-w-[120px] text-center">{v} {v === 1 ? "persona" : "personas"} por máquina</span>
        <Button size="sm" variant="secondary" aria-label={`Una persona más por máquina en ${etapa.nombre}`} disabled={v >= tope} onClick={() => onCambiar({ personasPorPuesto: v + 1 })}>+</Button>
      </div>
      <div className="text-xs text-gypi-dim mt-1">
        {etapa.dosPersonas ? `Con 2 personas tarda el ${num((etapa.factorDos ?? factor) * 100)} % (${etapa.legacy ? "Parámetros" : "Configuración → Etapas"}).` : "Más personas usan más gente pero no acortan el tiempo de esta máquina."}
      </div>
    </div>
  );
}

/** Cuántas personas hay en la línea y cuántas usa cada escenario (11/12). */
function CuentaPersonas({ actual, simulado }) {
  const { hay, usa, faltan, sobran } = simulado.gente;
  if (hay == null) return null;
  return (
    <div className="g-card mb-3" aria-label="Personas">
      <div className="g-label mb-1">👥 Personas</div>
      <div className="text-sm">
        Hay <b>{num(hay)}</b> operarios en la línea. Hoy se usan {num(actual.gente.usa)}; en este escenario, <b>{num(usa)}</b>.
      </div>
      {faltan > 0 ? (
        <div role="alert" className="text-sm text-gypi-red font-semibold mt-1">
          Faltan {num(faltan)} {faltan === 1 ? "persona" : "personas"}: el escenario usa gente que no hay. Sacá {faltan === 1 ? "una" : faltan} de otra etapa o contá con {faltan === 1 ? "alguien más" : "más gente"}.
        </div>
      ) : sobran > 0 ? (
        <div className="text-xs text-gypi-dim mt-1">Quedan {num(sobran)} sin ocupar en el escenario (en su puesto no hace falta más gente).</div>
      ) : (
        <div className="text-xs text-gypi-dim mt-1">Están todos ocupados.</div>
      )}
    </div>
  );
}

function Comparar({ actual, simulado }) {
  const filas = [
    { label: "Paneles por día de la línea", a: num(actual.ritmoDia), s: num(simulado.ritmoDia), mejor: simulado.ritmoDia - actual.ritmoDia },
    { label: "Días hábiles para toda la carga", a: num(actual.diasCarga, 1), s: num(simulado.diasCarga, 1), mejor: actual.diasCarga - simulado.diasCarga },
    { label: "Cuello de botella", a: actual.cuello?.nombre || "—", s: simulado.cuello?.nombre || "—", mejor: 0 },
    { label: "Balanceo (tiempo de la gente que trabaja)", a: pct(actual.balance), s: pct(simulado.balance), mejor: simulado.balance - actual.balance },
    { label: "Personas que usa", a: num(actual.gente?.usa ?? actual.personas), s: num(simulado.gente?.usa ?? simulado.personas), mejor: 0 },
  ];
  return (
    <div className="g-card mb-3" aria-label="Hoy contra lo simulado">
      <div className="g-label mb-2">📊 Hoy contra lo simulado</div>
      <table className="w-full text-[13px]">
        <thead><tr className="text-xs text-gypi-dim"><th className="text-left font-normal py-1" /><th className="text-right font-normal">Hoy</th><th className="text-right font-normal">Simulado</th></tr></thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.label} className="border-t border-gypi-border">
              <td className="py-1.5 pr-2">{f.label}</td>
              <td className="text-right text-gypi-dim">{f.a}</td>
              <td className={`text-right font-bold ${f.mejor > 1e-6 ? "text-gypi-green" : f.mejor < -1e-6 ? "text-gypi-red" : ""}`}>{f.s}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function BalanceoLinea({ empresaId }) {
  const { divisiones = [], etapas: etapasEmpresa = [] } = useAuth();
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [soloConSemana, setSoloConSemanaEstado] = useState(() => leerLocal(`gypi-balanceo-carga-${empresaId}`) === "semana");
  const setSoloConSemana = (v) => { setSoloConSemanaEstado(v); guardarLocal(`gypi-balanceo-carga-${empresaId}`, v ? "semana" : "todas"); };
  const claveEsc = `gypi-balanceo-${empresaId}`;
  const [cambios, setCambiosEstado] = useState(() => leerLocal(claveEsc));
  const setCambios = (esc) => { setCambiosEstado(esc); guardarLocal(claveEsc, esc); };
  // Vacaciones de esta semana (Tadeo, 12/12): por defecto se descuentan
  const [conVacaciones, setConVacacionesEstado] = useState(() => leerLocal(`gypi-balanceo-vac-${empresaId}`) !== "no");
  const setConVacaciones = (v) => { setConVacacionesEstado(v); guardarLocal(`gypi-balanceo-vac-${empresaId}`, v ? "si" : "no"); };

  useEffect(() => {
    if (!empresaId) return;
    let vivo = true;
    (async () => {
      try {
        const rows = await sb.get(`config_sistema?clave=eq.${CLAVE_PLANIFICACION}&select=valor&limit=1`).catch(() => null);
        const params = normalizarParametros(rows?.[0]?.valor);
        const semana = diasHabilesSemana(hoyArg());
        const [proy, emp, av, pz, paus, sols] = await Promise.all([
          sbGetAll(`proyectos?empresa_id=eq.${empresaId}&estado=neq.cerrado&order=id.asc`, { maxFilas: 20000 }),
          leerOperariosPlanta(`empresa_id=eq.${empresaId}&`, "id,legajo,nombre,rol,division,diagrama,activo"),
          leerAvanceYHoras(empresaId).catch(() => ({ avance: [], piezas: [] })),
          // Siempre todas las piezas: el simulador cuenta paneles
          leerPiezasPlan(sbGetAll, `empresa_id=eq.${empresaId}&`, { modo_calculo: "paneles" }),
          sbGetAll(`pausas_ot?empresa_id=eq.${empresaId}&hasta=is.null&select=ot`, { maxFilas: 20000 }).catch(() => ({ data: [] })),
          sbGetAll(`solicitudes?empresa_id=eq.${empresaId}&estado=eq.aprobado&tipo=in.(${TIPOS_FUERA.join(",")})&fecha=lte.${semana[4]}&or=(fecha_hasta.gte.${semana[0]},fecha.gte.${semana[0]})&select=empleado_id,legajo,tipo,estado,fecha,fecha_hasta&order=id.asc`, { maxFilas: 5000 }).catch(() => ({ data: [] })),
        ]);
        if (!vivo) return;
        setDatos({ params, proyectos: proy.data || [], empleados: emp.data || [], avance: av.avance || [], piezasEscaneo: av.piezasEscaneo || av.piezas || [], piezasPlan: pz, pausadas: otsEnPausa(paus.data), solicitudes: sols.data || [] });
      } catch (e) {
        if (vivo) setError(e.message || "No se pudieron leer los datos.");
      }
    })();
    return () => { vivo = false; };
  }, [empresaId]);

  const catalogoPuestos = usePuestosCatalogo();
  const base = useMemo(() => {
    if (!datos) return null;
    // Con etapas configuradas (Configuración → Etapas, "Se planifica"), la línea es la de ellas
    const params = conProcesos(datos.params, etapasEmpresa, divisiones);
    const configurada = params !== datos.params;
    const division = divisionPlan(divisiones, params.division_id);
    const ots = otsPlanificables(datos.proyectos, divisiones, division)
      .filter((p) => !datos.pausadas.has(String(p.ot)) && (!soloConSemana || p.fecha_objetivo));
    const codigos = configurada ? params.etapas : etapasPlanDe(etapasEmpresa, division, params.etapas);
    const nombres = configurada ? null : Object.fromEntries(procesosDeEmpresa(etapasEmpresa, codigos, params).map((q) => [q.id, q.nombre]));
    const todos = operariosDePlanta(datos.empleados, divisiones, division, params);
    const semana = sinLosQueFaltan(todos, ausenciasDe(datos.solicitudes, todos), hoyArg());
    const escenario = escenarioActual({
      proyectos: ots, params,
      operarios: conVacaciones ? semana.quedan : todos,
      paneles: datos.piezasPlan?.length ? panelesPorOt(datos.piezasPlan, codigos) : null,
      avance: datos.avance, piezas: piezasConManual(datos.piezasEscaneo, datos.proyectos),
      modulos: modulosPorOt(datos.piezasPlan), nombres,
    });
    // Quiénes no cuentan o no suman horas (Tadeo, 13/12)
    return { ...escenario, semana, fuera: fueraDelCalculo(datos.empleados, divisiones, division, params, etapasEmpresa, catalogoPuestos) };
  }, [datos, divisiones, etapasEmpresa, soloConSemana, conVacaciones, catalogoPuestos]);

  const esc = useMemo(() => (base ? limpiarEscenario(cambios, base) : null), [base, cambios]);
  const metaDia = Number(cambios?.metaDia) > 0 ? Number(cambios.metaDia) : null;
  const actual = useMemo(() => (base ? simularBalanceo(base, { metaDia }) : null), [base, metaDia]);
  const simulado = useMemo(() => (esc ? simularBalanceo(esc, { metaDia }) : null), [esc, metaDia]);
  const idea = useMemo(() => (esc ? sugerencia(esc, { metaDia }) : null), [esc, metaDia]);

  if (error) return <div role="alert" className="px-[18px] py-4 text-sm text-gypi-red">{error}</div>;
  if (!esc) return <div className="px-[18px]"><Cargando /></div>;

  const guardar = (nuevo) => setCambios({ ...nuevo, metaDia: cambios?.metaDia ?? null });
  const etapa = (id, c) => guardar(cambiarEtapa(esc, id, c));
  const tocado = Boolean(cambios);
  const faltaTiempo = esc.etapas.filter((e) => e.activo && e.paneles > 0 && !(e.minPanel > 0));
  const porId = Object.fromEntries(simulado.etapas.map((e) => [e.id, e]));
  const nombreDe = (id) => esc.etapas.find((x) => x.id === id)?.nombre || "otro puesto";

  return (
    <div className="flex-1 overflow-y-auto px-[18px] pb-24 pt-3">
      <div className="max-w-3xl">
      <div className="g-card mb-3">
        <div className="g-label mb-1">⚖️ Simulador de balanceo de línea</div>
        <p className="text-xs text-gypi-dim m-0">
          Arranca con los números de hoy de la planta. Cambiá puestos, tiempos u horas y mirá qué pasa: nada de lo que toques acá cambia los Parámetros ni el plan.
          La línea saca paneles al ritmo de la etapa más lenta (el cuello de botella); las demás esperan.
        </p>
        <div className="flex gap-2 flex-wrap mt-2" role="group" aria-label="Qué carga simular">
          <Chip active={!soloConSemana} onClick={() => setSoloConSemana(false)}>Todas las OT abiertas</Chip>
          <Chip active={soloConSemana} onClick={() => setSoloConSemana(true)}>Solo las que tienen semana</Chip>
        </div>
        <div className="text-xs text-gypi-dim mt-2">
          {esc.totalManual ? `Simulando ${num(esc.total)} paneles cargados a mano.`
            : `${num(base.ots)} OT con trabajo pendiente: ${num(base.total)} paneles.`}
          {base.sinDatos > 0 && ` ${base.sinDatos} OT sin placas ni despiece no se cuentan.`}
        </div>
        {(base.semana.fuera.length > 0 || base.semana.parcial.length > 0) && (
          <div className="mt-2">
            <div className="flex gap-2 flex-wrap" role="group" aria-label="Vacaciones de esta semana">
              <Chip active={conVacaciones} onClick={() => setConVacaciones(true)}>🏖️ Sin los que faltan esta semana</Chip>
              <Chip active={!conVacaciones} onClick={() => setConVacaciones(false)}>Con todo el personal</Chip>
            </div>
            <div className="text-xs text-gypi-dim mt-1">
              {base.semana.fuera.length > 0 && `${conVacaciones ? "No se cuentan" : "Faltan casi toda la semana"}: ${base.semana.fuera.map((f) => `${f.nombre} (${f.dias} de 5 días)`).join(", ")}. `}
              {base.semana.parcial.length > 0 && `Faltan algún día pero se cuentan: ${base.semana.parcial.map((f) => `${f.nombre} (${f.dias} día${f.dias === 1 ? "" : "s"})`).join(", ")}.`}
            </div>
          </div>
        )}
        {tocado && <Button className="mt-2" size="sm" variant="secondary" onClick={() => setCambios(null)}>↺ Volver a los números de hoy</Button>}
      </div>

      <div className="g-card mb-3" aria-label="Jornada y carga">
        <div className="g-label mb-2">🕘 Jornada y carga</div>
        <div className="grid grid-cols-2 gap-2">
          <Numero id="bal-horas" label="Horas por día" unidad="h" min={1} max={24} valor={esc.horasDia} onCambiar={(v) => guardar({ ...esc, horasDia: v })} />
          <Numero id="bal-dias" label="Días por semana" unidad="días" min={1} max={7} valor={esc.diasSemana} onCambiar={(v) => guardar({ ...esc, diasSemana: v })} />
          <Numero id="bal-ef" label="Eficiencia" unidad="%" min={1} max={100} valor={esc.eficiencia} onCambiar={(v) => guardar({ ...esc, eficiencia: v })} />
          <Numero id="bal-total" label="Paneles a simular" unidad="paneles" min={0} max={10000000} valor={Math.round(esc.total)} onCambiar={(v) => guardar(conTotal(esc, v))} />
          <Numero id="bal-meta" label="Meta: paneles por día (opcional)" unidad="por día" min={0} max={100000} valor={metaDia ?? ""}
            onCambiar={(v) => setCambios({ ...(cambios || esc), metaDia: v > 0 ? v : null })} />
        </div>
        {simulado.takt != null && (
          <div className="text-xs text-gypi-dim mt-2">
            Para sacar {num(metaDia)} paneles por día, cada etapa tiene que despachar un panel cada {num(simulado.takt, 2)} min.
          </div>
        )}
      </div>

      <CuentaPersonas actual={actual} simulado={simulado} />
      <FueraDelCalculo fuera={base.fuera} />

      {simulado.sinGente.length > 0 && (
        <div role="alert" className="g-card mb-3 text-sm text-gypi-red">
          Nadie hace {simulado.sinGente.map((e) => e.nombre).join(", ")}: la línea no puede terminar esos paneles. Cargá ese puesto en la ficha de quien lo hace (Personal) o probá sumar personas acá.
        </div>
      )}

      {faltaTiempo.length > 0 && (
        <div role="alert" className="g-card mb-3 text-sm text-gypi-red">
          Falta el tiempo por panel de {faltaTiempo.map((e) => e.nombre).join(", ")}: cargalo acá o en {faltaTiempo.some((e) => e.legacy) ? "Planificación → ⚙ Parámetros" : "Configuración → Etapas"}.
        </div>
      )}

      {simulado.cuello && (
        <div className="g-card mb-3" aria-label="Resultado">
          <div className="g-label mb-1">🎯 Resultado</div>
          <div className="text-base font-bold">La línea saca {num(simulado.ritmoDia)} paneles por día</div>
          <div className="text-sm">
            Frena <b>{simulado.cuello.nombre}</b>. Toda la carga lleva {num(simulado.diasCarga, 1)} días hábiles (unas {num(simulado.semanasCarga, 1)} semanas).
          </div>
          <div className="text-xs text-gypi-dim mt-1">
            La gente de la línea trabaja el {pct(simulado.balance)} del tiempo; el resto espera a la etapa que frena.
          </div>
        </div>
      )}

      {idea && (
        <div className="g-card mb-3" aria-label="Sugerencia">
          <div className="g-label mb-1">💡 Para probar</div>
          <div className="text-sm">
            Con {idea.texto}{/canteadora/.test(idea.texto) ? "" : ` en ${idea.nombre}`}, la línea pasa de {num(idea.ritmoAntes)} a {num(idea.ritmoDespues)} paneles por día.
            {idea.de && (idea.de.libre
              ? ` Esa persona puede salir de ${idea.de.nombre}, donde sobra y tiene ese puesto cargado.`
              : ` Esa persona puede salir de ${idea.de.nombre}, que espera: igual quedan ${num(idea.de.ritmo)} por día.`)}
            {!idea.de && esc.etapas.some((e) => e.gente) && (idea.faltaGente
              ? ` Hoy nadie que sobre o que espere tiene ${idea.nombre} como puesto (1°, 2° o 3°): haría falta una persona más, o cargarle ese puesto en la ficha a alguien.`
              : ` Nadie de otra etapa que espera tiene ${idea.nombre} como puesto; quedan ${num(idea.libresLinea)} sin ocupar: fijate si alguno puede.`)}
          </div>
        </div>
      )}

      <ul className="list-none m-0 p-0" aria-label="Etapas de la línea">
        {esc.etapas.filter((e) => e.activo).map((e) => {
          const r = porId[e.id];
          return (
            <li key={e.id} className="g-card mb-3" aria-label={`Etapa ${e.nombre}`}>
              <div className="flex items-baseline gap-2 mb-2">
                <span className={`flex-1 text-[15px] ${r?.esCuello ? "font-bold" : "font-semibold"}`}>{e.nombre}</span>
                {r?.esCuello && <span className="text-xs font-bold text-gypi-red">⚠ cuello de botella</span>}
              </div>
              <div className="grid grid-cols-2 gap-2 mb-2">
                <Numero id={`bal-min-${e.id}`} label={e.dosPersonas ? "Minutos por panel (con 1 persona)" : "Minutos por panel"} unidad="min" min={0} max={600}
                  valor={e.minPanel} onCambiar={(v) => etapa(e.id, { minPanel: v })} />
                <div className="text-xs text-gypi-dim">
                  Paneles que pasan
                  <div className="text-sm font-bold text-gypi-text mt-1.5">{num(e.paneles)}</div>
                </div>
              </div>
              {e.gente && (
                <div className="text-xs text-gypi-dim mb-2">
                  👥 {textoGente(e.gente, nombreDe, ocupaEtapa(e))}
                  {e.deSinPuesto > 0 && <span className="block text-gypi-amber-ink">Nadie tiene este puesto: la {e.deSinPuesto === 1 ? "hace el único" : `hacen los ${e.deSinPuesto}`} sin puesto fijo, que también {e.deSinPuesto === 1 ? "arma" : "arman"}.</span>}
                  {ocupaEtapa(e) > e.gente.total + (e.deSinPuesto || 0) && <span className="block text-gypi-red font-semibold">Usa {ocupaEtapa(e) - e.gente.total - (e.deSinPuesto || 0)} más de las que tiene: salen de otra etapa (mirá 👥 Personas).</span>}
                </div>
              )}
              <div className="flex items-center gap-3 flex-wrap mb-2">
                <Puestos etapa={e} onCambiar={(c) => etapa(e.id, c)} />
                {e.tipo === "maquina" && <PersonasMaquina etapa={e} factor={esc.factorCanteadora} onCambiar={(c) => etapa(e.id, c)} />}
              </div>
              {r ? (
                <>
                  <div className="flex items-baseline gap-2 text-[13px]">
                    <span className="flex-1">Puede sacar {num(r.ritmoDia)} paneles por día · {num(r.horas, 1)} h de trabajo</span>
                    <span className="font-bold">{pct(r.uso)}</span>
                  </div>
                  <div className="h-2.5 rounded-full bg-gypi-border mt-1 overflow-hidden" role="presentation">
                    <div className={`h-full rounded-full ${BARRA[colorUso(r)]} ${ancho(r.uso)}`} />
                  </div>
                  <div className="text-xs text-gypi-dim mt-1">
                    {r.esCuello ? "Trabaja todo el tiempo: marca el ritmo de la línea."
                      : `Trabaja el ${pct(r.uso)} del tiempo y espera ${num(r.espera, 1)} h${e.puestos > 1 ? " entre todos sus puestos" : ""}.`}
                    {r.llega === false && <span className="block text-gypi-red font-semibold">No llega a la meta: harían falta {r.puestosMeta} {r.puestosMeta === 1 ? puestoDe(e).uno : puestoDe(e).varios}{e.dosPersonas && e.personasPorPuesto !== 2 ? " (o una 2ª persona)" : ""}.</span>}
                    {r.llega === true && <span className="block text-gypi-green">Llega a la meta.</span>}
                  </div>
                </>
              ) : (
                <div className="text-xs text-gypi-dim">Sin trabajo para simular en esta etapa.</div>
              )}
            </li>
          );
        })}
      </ul>

      {actual && <Comparar actual={actual} simulado={simulado} />}
      </div>
    </div>
  );
}
