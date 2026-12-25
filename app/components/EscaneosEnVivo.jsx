// app/components/EscaneosEnVivo.jsx — 🧩 Escaneos de hoy, en vivo y por puesto
// (Inicio de gerencia, pedido de Tadeo del 25/12): qué pieza pasó por cada
// puesto, de qué OT, obra, descripción y cliente, a qué hora y quién la escaneó.
// Cada escaneo avisa por el canal de la empresa (lib/avisosEnVivo.js) y la
// tarjeta se lee de nuevo; si el aviso no llega, igual se lee cada minuto.
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useRefrescoVisible } from "../hooks/useRefrescoVisible";
import { sb, sbGetAll } from "../lib/supabase";
import { hoyArg } from "../lib/dates";
import { alCambiar } from "../lib/avisosEnVivo";
import { otCompleta } from "../lib/nombreOt";
import { escaneosDelDia, escaneosPorOt, escaneosPorPuesto, inicioDelDiaArg } from "../lib/inicioGerencia";
import { Tag } from "./ui";
import NombreOt from "./NombreOt";

const TABLAS = ["pasos_pieza", "lados_pieza"];
const A_LA_VISTA = 5;
const MAX_RENGLONES = 100;

const horaArg = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Buenos_Aires" });
};
const nPiezas = (n) => `${n} pieza${n === 1 ? "" : "s"}`;

/** Qué se escaneó: la pieza, el módulo entero o la pieza con los lados que lleva. */
function textoPieza(e) {
  if (e.piezas > 1) return `Módulo ${e.modulo} (${nPiezas(e.piezas)})`;
  return `${e.pieza}${e.modulo ? ` (${e.modulo})` : ""}`;
}

function Escaneo({ e, ot, nuevo }) {
  return (
    <li className={`flex gap-2.5 py-2 px-2 -mx-2 border-b border-gypi-border last:border-b-0 ${nuevo ? "g-fade-in rounded-lg bg-gypi-green/10" : ""}`}>
      <span className="shrink-0 w-[44px] font-mono text-[13px] font-bold text-gypi-dim">{horaArg(e.hora)}</span>
      <div className="flex-1 min-w-0">
        <div className="text-[14px] font-bold text-gypi-text break-words">
          {textoPieza(e)}
          {nuevo && <span className="ml-1.5 text-[12px] font-bold text-gypi-green-ink">Nuevo</span>}
        </div>
        <NombreOt proyecto={ot} className="block text-[13px] text-gypi-text break-words" />
        {(e.quien || e.lados > 0) && (
          <div className="text-[12px] text-gypi-dim">
            {[e.quien, e.lados > 0 ? `En curso: ${e.lados} ${e.lados === 1 ? "lado pegado" : "lados pegados"}` : ""].filter(Boolean).join(" · ")}
          </div>
        )}
      </div>
    </li>
  );
}

function Puesto({ puesto, ots, nuevos }) {
  const [todos, setTodos] = useState(false);
  const lista = puesto.escaneos.slice(0, todos ? MAX_RENGLONES : A_LA_VISTA);
  const total = puesto.escaneos.length;
  return (
    <div role="group" aria-label={puesto.nombre} className="min-w-0 rounded-(--radius-md) border border-gypi-border p-3">
      <div className="flex justify-between items-center gap-2 mb-1">
        <h4 className="m-0 font-heading text-[15px] font-bold text-gypi-text min-w-0 truncate">
          {puesto.icon && <span aria-hidden="true">{puesto.icon} </span>}{puesto.nombre}
        </h4>
        <span className="shrink-0 font-mono text-[13px] font-bold text-gypi-text">{nPiezas(puesto.piezas)}</span>
      </div>
      <ul className={`m-0 p-0 px-2 list-none ${todos ? "max-h-[420px] overflow-y-auto" : ""}`}>
        {lista.map((e) => <Escaneo key={e.id} e={e} ot={otCompleta(e.ot, ots)} nuevo={nuevos.has(`${e.id}|${e.hora}`)} />)}
      </ul>
      {todos && total > MAX_RENGLONES && <p className="m-0 pt-2 text-[12px] text-gypi-dim">Y {total - MAX_RENGLONES} más.</p>}
      {total > A_LA_VISTA && (
        <button type="button" onClick={() => setTodos((v) => !v)} aria-expanded={todos}
          className="w-full min-h-11 mt-1 bg-transparent border-none font-body text-[13px] font-bold text-gypi-text cursor-pointer">
          {todos ? "Ver solo los últimos" : "Ver todos los de hoy"}
        </button>
      )}
    </div>
  );
}

export default function EscaneosEnVivo({ empresaId, etapas, vuelta = 0 }) {
  // null = todavía no se leyó o la empresa no tiene escaneo por pieza: no aparece
  const [datos, setDatos] = useState(null);
  const [ots, setOts] = useState(() => new Map());
  const [nuevos, setNuevos] = useState(() => new Set());
  const vistos = useRef(null);
  const conocidas = useRef(new Map());

  const cargar = useCallback(async () => {
    if (!empresaId) return;
    const dia = hoyArg();
    const filtro = `empresa_id=eq.${empresaId}&created_at=gte.${encodeURIComponent(inicioDelDiaArg(dia))}&select=id,pieza_id,ot,etapa,created_at,piezas_ot(nombre,modulo),empleados(nombre)&order=created_at.desc,id.desc`;
    try {
      const [pasos, lados] = await Promise.all([
        sbGetAll(`pasos_pieza?${filtro}`, { maxFilas: 5000 }),
        sbGetAll(`lados_pieza?${filtro}`, { maxFilas: 5000 }).catch(() => ({ data: [] })), // sin la 209 no hay lados
      ]);
      const filas = { pasos: pasos.data || [], lados: lados.data || [] };

      // Lo que no estaba en la lectura anterior queda marcado como nuevo
      const claves = escaneosDelDia(filas.pasos, [], { lados: filas.lados }).map((e) => `${e.id}|${e.hora}`);
      const antes = vistos.current;
      if (antes?.dia === dia) {
        const recien = claves.filter((c) => !antes.claves.has(c));
        if (recien.length) setNuevos(new Set(recien));
      }
      vistos.current = { dia, claves: new Set(claves) };
      setDatos(filas);

      // Cliente, obra y descripción de las OT que aparecen por primera vez
      const faltan = [...new Set([...filas.pasos, ...filas.lados].map((f) => String(f.ot ?? "").trim()))].filter((ot) => ot && !conocidas.current.has(ot));
      if (faltan.length) {
        const r = await sb.get(`proyectos?empresa_id=eq.${empresaId}&ot=in.(${faltan.map((o) => `%22${encodeURIComponent(o)}%22`).join(",")})&select=ot,cliente,obra,descripcion`);
        for (const p of r || []) conocidas.current.set(String(p.ot).trim(), p);
        setOts(new Map(conocidas.current));
      }
    } catch (e) {
      // Un corte de señal no borra lo que ya se ve; sin la 110 la tarjeta no aparece
      console.error("Escaneos en vivo:", e);
    }
  }, [empresaId]);

  const pedir = useRefrescoVisible(cargar, { intervaloMs: 60000 });
  useEffect(() => { conocidas.current = new Map(); cargar(); }, [cargar, vuelta]);
  useEffect(() => alCambiar(TABLAS, pedir), [pedir]);

  const escaneos = useMemo(() => (datos ? escaneosDelDia(datos.pasos, etapas || [], { lados: datos.lados }) : null), [datos, etapas]);
  const puestos = useMemo(() => escaneosPorPuesto(escaneos || [], etapas || []), [escaneos, etapas]);
  const porOt = useMemo(() => escaneosPorOt(escaneos || []), [escaneos]);
  if (!escaneos) return null;

  const activos = puestos.filter((p) => p.escaneos.length);
  const quietos = puestos.filter((p) => !p.escaneos.length);
  return (
    <section aria-label="Escaneos de hoy" className="card-hover g-card mb-4">
      <div className="flex justify-between items-center gap-2 mb-1">
        <h3 className="m-0 font-heading text-[15px] font-bold text-gypi-text">🧩 Escaneos de hoy, por puesto</h3>
        <Tag color="var(--color-empresa-primary)">{nPiezas(puestos.reduce((s, p) => s + p.piezas, 0))}</Tag>
      </div>
      <p className="m-0 mb-2.5 text-[12px] text-gypi-dim">Cada escaneo aparece solo, lo último arriba.</p>
      {activos.length === 0 ? (
        <p className="m-0 text-[13px] text-gypi-dim">Todavía no se escaneó ninguna pieza hoy.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5 mb-2.5">
            {porOt.slice(0, 8).map((r) => (
              <span key={r.ot} className="px-2.5 py-1 rounded-lg bg-gypi-surf-hi text-[12px] font-semibold text-gypi-text">OT {r.ot}: {r.cantidad}</span>
            ))}
          </div>
          <div className="grid gap-3 items-start md:grid-cols-2">
            {activos.map((p) => <Puesto key={p.etapa} puesto={p} ots={ots} nuevos={nuevos} />)}
          </div>
        </>
      )}
      {quietos.length > 0 && (
        <p className="m-0 mt-2.5 text-[12px] text-gypi-dim">Sin escaneos hoy: {quietos.map((p) => p.nombre).join(", ")}.</p>
      )}
    </section>
  );
}
