"use client";
// app/components/QueMeTocaHoy.jsx — "🎯 Qué me toca hoy" en el Inicio del
// operario (auditoría 17/12, N8): sus OT de hoy según el plan confirmado y su
// puesto, la etapa y las horas, si el material está o falta, y sus avisos
// (los `children`: vehículo que no circula, viaje de hoy, mantenimiento
// vencido, caja para confirmar). Sin plan ni avisos no muestra nada. Reglas
// en app/lib/queMeTocaHoy.js.
import { useContext, useEffect, useMemo, useState } from "react";
import { AuthContext } from "../context/AuthContext";
import { planEsDeMiDivision } from "../lib/planGuardado";
import { apiFetch, sb } from "../lib/supabase";
import { hoyArg } from "../lib/dates";
import { fechaCorta } from "../lib/ot";
import { mapaOts, otCompleta } from "../lib/nombreOt";
import { trabajoDelDia, materialOt, textoEtapa, textoMaterial } from "../lib/queMeTocaHoy";
import { leerMaterial } from "./PlanSemana";
import NombreOt from "./NombreOt";
import { textoPuestos } from "../lib/puestosTrabajo";

const lista = (xs) => xs.map((x) => `%22${encodeURIComponent(x)}%22`).join(",");

/** Una OT de hoy: el nombre, sus etapas con horas y el material. */
export function OtDeHoy({ ot, proyecto, material }) {
  const texto = material ? textoMaterial(material) : null;
  return (
    <li className="rounded-xl border border-gypi-border bg-gypi-surface px-3 py-2.5">
      <NombreOt proyecto={proyecto} className="block text-[15px] font-bold text-gypi-text" />
      <div className="mt-1 flex flex-wrap gap-1.5">
        {ot.etapas.map((e) => (
          <span key={e.id} className="text-[13px] font-semibold rounded-full px-2.5 py-0.5 bg-gypi-amber/15 text-gypi-amber-ink">{textoEtapa(e)}</span>
        ))}
      </div>
      {texto && <div className={`mt-1.5 text-[14px] font-semibold ${material.estado === "falta" ? "text-gypi-red-ink" : "text-gypi-green-ink"}`}>{texto}</div>}
    </li>
  );
}

export default function QueMeTocaHoy({ usuario, etapas = [], empresaId, conPlan = true, children = null }) {
  const hoy = hoyArg();
  const auth = useContext(AuthContext);
  const divisiones = auth?.divisiones;
  const [plan, setPlan] = useState(null);
  const [proyectos, setProyectos] = useState([]);
  const [material, setMaterial] = useState(null);
  // Puestos en planta, parte 4: el nombre de su puesto del catálogo (y 2°/3°)
  const [misPuestos, setMisPuestos] = useState("");
  const idEmp = usuario?.id;

  useEffect(() => {
    if (!idEmp) return undefined;
    let vivo = true;
    (async () => {
      const propios = "puesto_id" in (usuario || {}) ? [usuario]
        : await sb.get(`empleados?id=eq.${encodeURIComponent(idEmp)}&select=puesto_id,puesto_2_id,puesto_3_id&limit=1`)
          .catch(() => sb.get(`empleados?id=eq.${encodeURIComponent(idEmp)}&select=puesto_id&limit=1`)).catch(() => null);
      const yo = Array.isArray(propios) ? propios[0] : null;
      const ids = [yo?.puesto_id, yo?.puesto_2_id, yo?.puesto_3_id].filter(Boolean);
      if (!ids.length) return;
      const ps = await sb.get(`puestos_trabajo?id=in.(${ids.map(encodeURIComponent).join(",")})&select=id,nombre`).catch(() => null);
      if (vivo && Array.isArray(ps)) setMisPuestos(textoPuestos(yo, ps));
    })();
    return () => { vivo = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuando cambia la persona
  }, [idEmp]);

  useEffect(() => {
    if (!conPlan) return undefined;
    let vivo = true;
    apiFetch(`/api/planificacion?fecha=${hoy}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (vivo) setPlan(d?.plan || null); })
      .catch(() => {});
    return () => { vivo = false; };
  }, [conPlan, hoy]);

  const nombres = useMemo(() => Object.fromEntries((etapas || []).map((e) => [`e${e.codigo}`, e.nombre])), [etapas]);
  // Como el Plan de la semana: solo si el plan es de su división (o de toda la planta)
  const trabajo = useMemo(() => (planEsDeMiDivision(plan, divisiones || [], usuario?.division) ? trabajoDelDia(plan, hoy, usuario, nombres) : null), [plan, divisiones, hoy, usuario, nombres]);
  const ots = trabajo ? trabajo.ots.map((o) => o.ot).join("|") : "";

  useEffect(() => {
    if (!ots) return undefined;
    let vivo = true;
    const l = ots.split("|");
    sb.get(`proyectos?ot=in.(${lista(l)})&select=ot,cliente,obra,descripcion`)
      .then((d) => { if (vivo && Array.isArray(d)) setProyectos(d); })
      .catch(() => {});
    if (empresaId) leerMaterial(empresaId, l).then((m) => { if (vivo) setMaterial(m); }).catch(() => {});
    return () => { vivo = false; };
  }, [ots, empresaId]);

  const hayAvisos = Boolean(children) && (Array.isArray(children) ? children.some(Boolean) : true);
  if (!trabajo && !hayAvisos) return null;
  const porOt = mapaOts(proyectos);

  return (
    <section aria-label="Qué me toca hoy" className="mb-[18px]">
      <h3 className="m-0 mb-2 px-1 text-[13px] font-bold uppercase tracking-wide text-gypi-amber-ink font-heading">🎯 Qué me toca hoy</h3>
      {misPuestos && <div className="px-1 mb-2 text-[14px] text-gypi-dim">Tu puesto: <b className="text-gypi-text">{misPuestos}</b></div>}
      {trabajo && (
        <div className="mb-2.5">
          {!trabajo.esHoy && <div className="px-1 mb-1.5 text-[14px] text-gypi-dim">Hoy no tenés nada en el plan. Lo próximo, el {fechaCorta(trabajo.fecha)}:</div>}
          <ul className="list-none m-0 p-0 flex flex-col gap-2">
            {trabajo.ots.map((o) => (
              <OtDeHoy key={o.ot} ot={o} proyecto={otCompleta(o.ot, porOt)} material={material ? materialOt(o.ot, material) : null} />
            ))}
          </ul>
        </div>
      )}
      {hayAvisos && <div className="grid grid-cols-2 gap-2.5">{children}</div>}
    </section>
  );
}
