// app/components/planificacion/comun.jsx — lo que comparten las partes de
// 🗓 Planificación (PlanificacionScreen.jsx).
import { fechaCorta } from "../../lib/ot";

export const conComa = (n) => (n == null ? "" : String(n).replace(".", ","));

export function Cargando() {
  return <div className="gypi-dots py-6" role="status" aria-label="Cargando"><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /></div>;
}

export function textoPeriodo(p) {
  if (p.tipo === "mes") {
    const [a, m] = p.desde.split("-").map(Number);
    const nombre = new Date(Date.UTC(a, m - 1, 1)).toLocaleDateString("es-AR", { month: "long", timeZone: "UTC" });
    return `${nombre.charAt(0).toUpperCase()}${nombre.slice(1)} ${a}`;
  }
  if (p.tipo === "plan") return `Todo el plan: del ${fechaCorta(p.desde)} al ${fechaCorta(p.hasta)}`;
  if (p.tipo === "rango") return `Del ${fechaCorta(p.desde)} al ${fechaCorta(p.hasta)}`;
  return `Semana del ${fechaCorta(p.desde)} al ${fechaCorta(p.hasta)}`;
}

/**
 * Quiénes quedan fuera del cálculo o no suman horas (Tadeo, 13/12), de
 * fueraDelCalculo (cargaPlanta.js). Primero lo que seguro falta cargar en la
 * ficha (en rojo); después los que no cuentan por su puesto o su línea.
 */
/** Gente de otra división con 2° o 3° puesto en esta línea (Tadeo, 21/12). */
function Refuerzos({ fuera }) {
  if (!fuera?.refuerzos?.length) return null;
  const texto = fuera.refuerzos.map((r) => `${r.nombre} (${r.division} → ${r.puestos.join(", ")})`).join(", ");
  return (
    <div aria-label="Pueden venir de otra división" className="rounded-lg border border-gypi-border p-2 mb-2 text-[13px]">
      {fuera.vienen
        ? <>🤝 <b>Vienen de otra división</b> con su 2° o 3° puesto: {texto}.</>
        : <>🤝 <b>Pueden venir de otra división</b> si hace falta: {texto}. No cuentan; para contarlos, prendé &quot;Contar gente de otras divisiones&quot; en Planificación → ⚙ Parámetros → Personal.</>}
    </div>
  );
}

export function FueraDelCalculo({ fuera }) {
  if (!fuera) return null;
  if (!fuera.lista.length && !fuera.otraDivision) return <Refuerzos fuera={fuera} />;
  const graves = fuera.lista.filter((x) => x.grave);
  const otros = fuera.lista.filter((x) => !x.grave);
  return (
    <>
    <details open={graves.length > 0} aria-label="Quedan fuera del cálculo" className="rounded-lg border border-gypi-border p-2 mb-2 text-[13px]">
      <summary className="cursor-pointer font-semibold">
        {graves.length > 0 ? `⚠ ${graves.length === 1 ? "1 operario" : `${graves.length} operarios`} con datos que faltan en la ficha` : "👤 Quiénes no cuentan en el cálculo"}
        {fuera.lista.length > graves.length || fuera.otraDivision ? ` · ver todos (${fuera.lista.length + fuera.otraDivision})` : ""}
      </summary>
      {graves.length > 0 && (
        <ul aria-label="Faltan datos en la ficha" className="m-0 mt-1 pl-4 text-gypi-red">
          {graves.map((x) => <li key={`${x.id}`}><b>{x.nombre}</b>: {x.motivo}</li>)}
        </ul>
      )}
      {graves.some((x) => !/horario/.test(x.motivo)) && <div className="text-xs text-gypi-dim mt-1">La división se corrige en Personal → editar la ficha del operario.</div>}
      {otros.length > 0 && (
        <ul className="m-0 mt-1 pl-4 text-gypi-dim">
          {otros.map((x) => <li key={`${x.id}`}><b>{x.nombre}</b>: {x.motivo}</li>)}
        </ul>
      )}
      {fuera.otraDivision > 0 && (
        <div className="text-xs text-gypi-dim mt-1">
          {fuera.otraDivision === 1 ? "1 operario es" : `${fuera.otraDivision} operarios son`} de otra división (no cuentan para esta línea, está bien).
        </div>
      )}
    </details>
    <Refuerzos fuera={fuera} />
    </>
  );
}
