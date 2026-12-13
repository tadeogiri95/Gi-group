'use client';
// app/components/PlanEtapaCampos.jsx — En Configuración → Etapas: si la etapa
// se planifica y cómo (etapas configurables, 09/12; migración 231). Lo usan
// Planificación, Gantt, Balanceo, Panel, Trello y OT (partes 2 a 5).
import { Chip } from "./ui";
import { CALCULOS_ETAPA, PANELES_ETAPA, TIPOS_PUESTO } from "../lib/etapasProduccion";
import { cambiarTiempoEn } from "../lib/etapasForm";

const NUMERO = "g-input w-24";

function Numero({ id, label, valor, onCambio, ayuda }) {
  return (
    <div className="mb-2.5">
      <label className="g-label mb-1 block" htmlFor={id}>{label}</label>
      <input id={id} className={NUMERO} inputMode="numeric" value={valor} onChange={(e) => onCambio(e.target.value)} />
      {ayuda && <div className="text-xs text-gypi-dim mt-1">{ayuda}</div>}
    </div>
  );
}

/** plan: el formulario de formDePlan; onCambio(planNuevo). */
export default function PlanEtapaCampos({ plan, onCambio }) {
  const set = (k, v) => onCambio({ ...plan, [k]: v });
  const calculo = CALCULOS_ETAPA.find((c) => c.id === plan.calculo) || CALCULOS_ETAPA[0];
  const tipo = TIPOS_PUESTO.find((t) => t.id === plan.tipo_puesto) || TIPOS_PUESTO[0];

  return (
    <div className="rounded-xl border border-gypi-border bg-gypi-surf-lo p-3 mb-3">
      <label className="flex items-center gap-2 text-[13px] font-bold cursor-pointer min-h-[44px]">
        <input type="checkbox" checked={plan.planifica} onChange={(e) => set("planifica", e.target.checked)} className="w-5 h-5" />
        📅 Se planifica
      </label>
      <div className="text-xs text-gypi-dim mb-2">
        Compite por horas en Planificación, Gantt, Balanceo y el Panel de control. Pinto, lustre o control suelen quedar sin tilde.
      </div>
      {plan.planifica && <>
        <div className="g-label mb-1.5">Las horas se calculan por</div>
        <div className="flex flex-wrap gap-1.5 mb-2.5">
          {CALCULOS_ETAPA.map((c) => (
            <Chip key={c.id} active={plan.calculo === c.id} onClick={() => set("calculo", c.id)}>{c.label}</Chip>
          ))}
        </div>
        {plan.calculo === "paneles" && <>
          <div className="g-label mb-1.5">Qué paneles pasan por esta etapa</div>
          <div className="flex flex-wrap gap-1.5 mb-2.5">
            {PANELES_ETAPA.map((p) => (
              <Chip key={p.id} active={plan.paneles === p.id} onClick={() => set("paneles", p.id)}>{p.label}</Chip>
            ))}
          </div>
        </>}
        <label className="g-label mb-1 block" htmlFor="plan-etapa-tiempo">
          {plan.calculo === "ot" ? "Tiempo por OT" : "Tiempo"}
        </label>
        <div className="flex flex-wrap items-center gap-1.5 mb-1">
          <input id="plan-etapa-tiempo" className={NUMERO} inputMode="decimal" value={plan.tiempo} onChange={(e) => set("tiempo", e.target.value)} placeholder="Ej: 1,5" />
          <Chip active={plan.tiempo_en === "min"} onClick={() => onCambio(cambiarTiempoEn(plan, "min"))}>min por {calculo.unidad}</Chip>
          {plan.calculo !== "ot" && (
            <Chip active={plan.tiempo_en === "hora"} onClick={() => onCambio(cambiarTiempoEn(plan, "hora"))}>{calculo.plural} por hora</Chip>
          )}
        </div>
        <div className="text-xs text-gypi-dim mb-2.5">Con toda la gente del puesto trabajando. Se guarda en minutos por {calculo.unidad}.</div>

        <div className="g-label mb-1.5">La hacen</div>
        <div className="flex flex-wrap gap-1.5 mb-1">
          {TIPOS_PUESTO.map((t) => (
            <Chip key={t.id} active={plan.tipo_puesto === t.id} onClick={() => set("tipo_puesto", t.id)}>{t.label}</Chip>
          ))}
        </div>
        <div className="text-xs text-gypi-dim mb-2.5">{tipo.ayuda}</div>
        {plan.tipo_puesto === "maquina" ? <div className="flex flex-wrap gap-x-4">
          <Numero id="plan-etapa-puestos" label="Cantidad de máquinas" valor={plan.puestos} onCambio={(v) => set("puestos", v)} />
          <Numero id="plan-etapa-personas" label="Personas por máquina" valor={plan.personas_maquina} onCambio={(v) => set("personas_maquina", v)} ayuda="Las que necesita siempre." />
          <Numero id="plan-etapa-dos" label="Con 2 personas tarda (%)" valor={plan.pct_dos_personas ?? ""} onCambio={(v) => set("pct_dos_personas", v)}
            ayuda="Ej: 50 = la mitad. Vacío si una 2ª persona no la acelera (corte, CNC). Gypi suma la 2ª solo si hace falta." />
        </div> : <div className="flex flex-wrap gap-x-4">
          <Numero id="plan-etapa-max" label="Máximo de personas por OT" valor={plan.max_por_ot} onCambio={(v) => set("max_por_ot", v)} />
          <Numero id="plan-etapa-paralelo" label="OT a la vez" valor={plan.ot_a_la_vez} onCambio={(v) => set("ot_a_la_vez", v)} />
        </div>}
      </>}
    </div>
  );
}
