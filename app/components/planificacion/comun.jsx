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
