'use client';
// app/components/InduccionScreen.jsx — Equipo → 🎓 Inducción (sugerencia H1
// del manual de gerencia, 20/12; migración 247; /api/induccion; reglas en
// app/lib/induccion.js). Las personas nuevas (últimos 60 días) primero, con
// el checklist de su puesto; el jefe tilda lo que ya sabe y la firma.
import { useCallback, useEffect, useMemo, useState } from "react";
import { sb, apiFetch } from "../lib/supabase";
import { hoyArg } from "../lib/dates";
import { ID_PLANTILLAS, PLANTILLAS, avance, esNuevo, pasosDe, pasosDePuesto, plantillaPropuesta } from "../lib/induccion";
import { useApagado } from "../hooks/useApagado";
import { Chip } from "./ui";
import { useToast } from "./ui/Toast";

const fechaCorta = (ts) => (ts ? String(ts).slice(0, 10).split("-").reverse().join("/") : "");

async function postInduccion(body) {
  const res = await apiFetch("/api/induccion", { method: "POST", body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || d.error) throw new Error(d.error || "No se pudo guardar");
  return d.fila;
}

function Persona({ emp, fila, onCambio, abierta, onAbrir, puesto = null }) {
  const toast = useToast();
  const [guardando, setGuardando] = useState(false);
  // Lo de su puesto del catálogo (puestos de trabajo, parte 4) se suma a la plantilla
  const extra = pasosDePuesto(puesto);
  const plantilla = fila?.plantilla || plantillaPropuesta(emp, { puesto: puesto?.nombre });
  const opciones = { sinFichaje: useApagado("fichaje") };
  const a = avance(fila, plantilla, extra, opciones);
  const hacer = async (body) => {
    setGuardando(true);
    try { onCambio(emp.id, await postInduccion({ empleado_id: emp.id, ...body })); } catch (e) { toast.error(e.message); }
    setGuardando(false);
  };
  return (
    <li className={`rounded-xl border bg-gypi-surface ${a.firmada ? "border-gypi-green" : "border-gypi-border"}`}>
      <button type="button" onClick={onAbrir} aria-expanded={abierta} className="w-full min-h-[48px] p-3 flex items-center gap-2 text-left bg-transparent border-none cursor-pointer">
        <span className="flex-1 min-w-0">
          <span className="block text-[14px] font-bold text-gypi-text truncate">{emp.nombre}</span>
          <span className="block text-[12px] text-gypi-dim">{puesto ? `${puesto.nombre} · ` : ""}{PLANTILLAS[plantilla].nombre}{emp.created_at ? ` · entró el ${fechaCorta(emp.created_at)}` : ""}</span>
        </span>
        <span className={`text-[12px] font-bold ${a.firmada ? "text-gypi-green" : a.completa ? "text-gypi-amber-ink" : "text-gypi-dim"}`}>
          {a.firmada ? "✅ Firmada" : `${a.hechos}/${a.total}`}
        </span>
      </button>
      {abierta && (
        <div className="px-3 pb-3 flex flex-col gap-2">
          <label className="text-[12px] font-semibold text-gypi-dim flex flex-col gap-1">
            Puesto
            <select className="g-input" aria-label={`Puesto de ${emp.nombre}`} value={plantilla} disabled={guardando} onChange={(e) => hacer({ plantilla: e.target.value })}>
              {ID_PLANTILLAS.map((id) => <option key={id} value={id}>{PLANTILLAS[id].nombre}</option>)}
            </select>
          </label>
          <ul className="list-none p-0 m-0 flex flex-col gap-1">
            {pasosDe(plantilla, extra, opciones).map((p) => {
              const hecho = fila?.pasos?.[p.id];
              return (
                <li key={p.id}>
                  <label className="flex items-start gap-2 min-h-[44px] text-[13px] cursor-pointer">
                    <input type="checkbox" className="mt-1" checked={!!hecho} disabled={guardando} onChange={(e) => hacer({ plantilla, paso: p.id, hecho: e.target.checked })} />
                    <span className="flex-1">{p.texto}{hecho?.at ? <span className="block text-[12px] text-gypi-dim">✓ {fechaCorta(hecho.at)}{hecho.por ? ` · ${hecho.por}` : ""}</span> : null}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          {a.firmada ? (
            <p className="m-0 text-[13px] text-gypi-green font-semibold">✍ Firmada por {fila.firmada_por_nombre} el {fechaCorta(fila.firmada_at)}</p>
          ) : (
            <button type="button" className="g-btn g-btn-primary" disabled={guardando || !a.completa} onClick={() => hacer({ plantilla, firmar: true })}>
              {a.completa ? "✍ Firmar la inducción (jefe)" : `Faltan ${a.total - a.hechos} para poder firmar`}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

export default function InduccionScreen() {
  const [empleados, setEmpleados] = useState(null);
  const [filas, setFilas] = useState(new Map());
  const [aviso, setAviso] = useState(null);
  const [verTodos, setVerTodos] = useState(false);
  const [abierta, setAbierta] = useState(null);
  const cargar = useCallback(async () => {
    try {
      const [emps, res] = await Promise.all([
        // Con puesto_id (migración 250) se suma la inducción del puesto; sin ella, como antes
        sb.get("empleados?activo=eq.true&select=id,nombre,rol,area,es_instalador,es_mantenimiento,created_at,puesto_id&order=nombre.asc")
          .catch(() => sb.get("empleados?activo=eq.true&select=id,nombre,rol,es_instalador,es_mantenimiento,created_at&order=nombre.asc")),
        apiFetch("/api/induccion").then((r) => r.json().catch(() => ({}))),
      ]);
      setEmpleados(emps || []);
      if (res.falta_migracion) setAviso(res.error);
      else if (res.error) setAviso(res.error);
      setFilas(new Map((res.filas || []).map((f) => [f.empleado_id, f])));
    } catch (e) { setAviso(e.message); setEmpleados([]); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  // Los puestos del catálogo (migración 249), para sumar su inducción
  const [puestos, setPuestos] = useState(new Map());
  useEffect(() => {
    apiFetch("/api/puestos").then((r) => r.json().catch(() => ({}))).then((d) => {
      if (d?.ok) setPuestos(new Map((d.puestos || []).map((p) => [p.id, p])));
    }).catch(() => {});
  }, []);
  const hoy = hoyArg();
  const lista = useMemo(() => {
    const todos = empleados || [];
    const enCurso = (e) => filas.has(e.id) && !filas.get(e.id).firmada_at;
    return verTodos ? todos : todos.filter((e) => esNuevo(e, hoy) || enCurso(e));
  }, [empleados, filas, verTodos, hoy]);
  if (!empleados) return <div role="status" className="p-4 text-[13px] text-gypi-dim">Cargando…</div>;
  return (
    <section aria-label="Inducción" className="font-body flex-1 overflow-y-auto px-[18px] pb-[110px]">
      <p className="text-[13px] text-gypi-dim m-0 mb-2">
        El checklist de cada persona nueva según su puesto. En la primera semana, el jefe tilda lo que ya sabe hacer y la firma. Cada paso está en el Manual del empleado (elegí su puesto arriba del manual).
      </p>
      {aviso && <div role="alert" className="text-[13px] text-gypi-red mb-2">{aviso}</div>}
      <div className="flex gap-2 mb-3">
        <Chip active={!verTodos} onClick={() => setVerTodos(false)}>Nuevos y en curso</Chip>
        <Chip active={verTodos} onClick={() => setVerTodos(true)}>Todos</Chip>
      </div>
      {lista.length === 0 ? (
        <div className="g-card text-center text-[13px] text-gypi-dim">No entró nadie en los últimos 60 días. Tocá Todos para ver al resto.</div>
      ) : (
        <ul className="list-none p-0 m-0 flex flex-col gap-2">
          {lista.map((e) => (
            <Persona key={e.id} emp={e} fila={filas.get(e.id)} puesto={e.puesto_id ? puestos.get(e.puesto_id) || null : null} abierta={abierta === e.id} onAbrir={() => setAbierta(abierta === e.id ? null : e.id)}
              onCambio={(id, fila) => setFilas((m) => new Map(m).set(id, fila))} />
          ))}
        </ul>
      )}
    </section>
  );
}
