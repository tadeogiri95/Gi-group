'use client';
// app/components/UsoEquipo.jsx — Equipo → 📱 Uso de Gypi (auditoría 22/12,
// U1): quién carga, quién entra y no carga, y quién no la usa, en los últimos
// 7 o 30 días. Solo gerencia. Reglas en app/lib/usoEquipo.js; datos de
// /api/reportes/uso-equipo. 📲 Avisos en el celular (auditoría 24/12, U5):
// quién no los tiene y una hoja con su código para instalar Gypi en un minuto.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { useAuth } from "../context/AuthContext";
import { imprimirTarjetas, linkPersonal } from "../lib/tarjetasQR";
import { ESTADOS_USO, PASOS_CELULAR, PERIODOS, porArea, textoUltimo, tipoUso } from "../lib/usoEquipo";
import { useApagado } from "../hooks/useApagado";
import { Chip, Spinner } from "./ui";
import UsoPantallas from "./UsoPantallas";

const miles = (n) => Number(n || 0).toLocaleString("es-AR");
const NOMBRE_SIN_DATO = { vacaciones: "Vacaciones", ingresos: "Ingresos a Gypi" };

function Persona({ p, hoy }) {
  return (
    <li className="px-3.5 py-2.5 border-t border-gypi-border">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[14px] font-semibold text-gypi-text min-w-0">{p.nombre}</span>
        <span className="text-[12px] text-gypi-dim shrink-0">{p.ultimo ? `Último uso: ${textoUltimo(p.ultimo, hoy)}` : "Sin ingresos registrados"}</span>
      </div>
      {(p.vacaciones || p.sin_activar) && (
        <p className="m-0 mt-0.5 text-[12px] font-semibold text-gypi-amber-ink">
          {[p.vacaciones && "🏖️ De vacaciones hoy", p.sin_activar && "🔑 Todavía no activó su cuenta"].filter(Boolean).join(" · ")}
        </p>
      )}
      {p.hizo.length > 0 && (
        <p className="m-0 mt-0.5 text-[13px] text-gypi-dim leading-snug">
          {p.hizo.map((h) => `${tipoUso(h.tipo).icono} ${tipoUso(h.tipo).label}: ${miles(h.n)}`).join(" · ")}
          {` · ${p.dias} ${p.dias === 1 ? "día" : "días"} con cargas`}
        </p>
      )}
    </li>
  );
}

// 📲 Avisos en el celular (U5): quién no los tiene y la hoja para instalar Gypi
function Celulares({ datos }) {
  const { empresa } = useAuth() || {};
  const [error, setError] = useState(null);
  const { con, total, sin } = datos;
  const imprimir = (gente) => {
    setError(null);
    if (!empresa?.slug) { setError("No pude armar el link de la empresa. Recargá la página y probá de nuevo."); return; }
    imprimirTarjetas({
      titulo: "Gypi en tu celular",
      empresa: empresa.nombre_corto || empresa.nombre || "",
      tarjetas: gente.map((p) => ({
        nombre: p.nombre,
        detalle: `Legajo ${p.legajo}`,
        link: linkPersonal(window.location.origin, empresa.slug, p.legajo),
        pie: PASOS_CELULAR,
      })),
    }).catch((err) => setError(err.message));
  };
  return (
    <section aria-label="Avisos en el celular" className="rounded-xl border border-gypi-border bg-gypi-surface p-3.5 flex flex-col gap-2.5">
      <h3 className="m-0 text-[14px] font-bold text-gypi-text">📲 Avisos en el celular: {con} de {total}</h3>
      {sin.length ? (
        <>
          <p className="m-0 text-[13px] text-gypi-dim leading-snug">
            {sin.length === 1 ? "A 1 persona" : `A ${sin.length} personas`} no le llegan los avisos de Gypi (tareas, pedidos, el recordatorio). Imprimí la hoja: cada uno escanea su código, instala Gypi y prende los avisos en un minuto.
          </p>
          <ul className="m-0 p-0 list-none text-[13px] text-gypi-text">
            {[...new Set(sin.map((p) => p.area))].map((area) => ({ area, personas: sin.filter((p) => p.area === area) })).map((g) => (
              <li key={g.area} className="py-1 border-t border-gypi-border">
                <span className="font-semibold">{g.area}:</span>{" "}
                {g.personas.map((p) => `${p.nombre}${p.sin_activar ? " (sin activar)" : ""}`).join(", ")}
              </li>
            ))}
          </ul>
          <div className="flex gap-2 flex-wrap">
            <button type="button" className="g-btn g-btn-primary" onClick={() => imprimir(sin)}>🖨️ Imprimir hojas para los {sin.length}</button>
          </div>
        </>
      ) : (
        <p className="m-0 text-[13px] text-gypi-text">✓ Todos tienen los avisos prendidos en el celular.</p>
      )}
      {error && <p role="alert" className="m-0 text-[13px] text-gypi-red-ink">{error}</p>}
    </section>
  );
}

// 🔔 Recordatorio de los miércoles (U2): prender, apagar y probar en el propio celular
function Recordatorio({ inicial }) {
  const [activo, setActivo] = useState(inicial.activo);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);
  const con = inicial.para.filter((p) => p.celular);
  const sin = inicial.para.filter((p) => !p.celular);

  const mandar = async (accion) => {
    setOcupado(true);
    setAviso(null);
    try {
      const r = await apiFetch("/api/reportes/uso-equipo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "No se pudo guardar. Probá de nuevo.");
      if (accion !== "probar") setActivo(d.activo);
      else if (d.enviados) setAviso({ texto: "✓ Aviso enviado. Tiene que llegar a tu celular en unos segundos." });
      else setAviso({ mal: true, texto: "No salió. Fijate que tu celular tenga los avisos activados: abrí Gypi en el celular y tocá Activar." });
    } catch (err) { setAviso({ mal: true, texto: err.message }); }
    setOcupado(false);
  };

  return (
    <section aria-label="Recordatorio de los miércoles" className="rounded-xl border border-gypi-border bg-gypi-surface p-3.5 flex flex-col gap-2.5">
      <h3 className="m-0 text-[14px] font-bold text-gypi-text">🔔 Recordatorio de los miércoles: {activo ? "prendido" : "apagado"}</h3>
      <p className="m-0 text-[13px] text-gypi-dim leading-snug">A las 7 de la mañana, Gypi le avisa al celular a quien lleva una semana sin cargar nada. No les llega a gerencia ni a quien está de vacaciones.</p>
      <p className="m-0 text-[13px] text-gypi-text">
        {inicial.para.length ? `Hoy les tocaría a ${inicial.para.length}: ${con.length} con los avisos activados en el celular y ${sin.length} sin activar.` : "Hoy no le tocaría a nadie."}
      </p>
      {sin.length > 0 && (
        <details className="text-[13px] text-gypi-dim">
          <summary className="cursor-pointer min-h-[44px] flex items-center font-semibold">Ver a quiénes no les llega</summary>
          <p className="m-0 mb-1.5">Tienen que entrar a Gypi en su celular y tocar "Activar" en el cartel de notificaciones.</p>
          <p className="m-0">{sin.map((p) => p.nombre).join(", ")}.</p>
        </details>
      )}
      <div className="flex gap-2 flex-wrap">
        <button type="button" className={`g-btn ${activo ? "g-btn-secondary" : "g-btn-primary"}`} disabled={ocupado} onClick={() => mandar(activo ? "desactivar" : "activar")}>{activo ? "Apagar" : "Prender el recordatorio"}</button>
        <button type="button" className="g-btn g-btn-secondary" disabled={ocupado} onClick={() => mandar("probar")}>Probar en mi celular</button>
      </div>
      {aviso && <p role={aviso.mal ? "alert" : "status"} className={`m-0 text-[13px] ${aviso.mal ? "text-gypi-red-ink" : "text-gypi-text"}`}>{aviso.texto}</p>}
    </section>
  );
}

// ⏰ Aviso del mediodía (auditoría 25/12, U10): si una etapa no escaneó nada en
// la mañana, le llega a su supervisor (el del organigrama)
function AvisoEscaneo({ inicial }) {
  const [activo, setActivo] = useState(inicial.activo);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState(null);

  const cambiar = async () => {
    setOcupado(true);
    setError(null);
    try {
      const r = await apiFetch("/api/reportes/uso-equipo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: activo ? "escaneo_desactivar" : "escaneo_activar" }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "No se pudo guardar. Probá de nuevo.");
      setActivo(d.activo);
    } catch (err) { setError(err.message); }
    setOcupado(false);
  };

  return (
    <section aria-label="Aviso del mediodía al supervisor" className="rounded-xl border border-gypi-border bg-gypi-surface p-3.5 flex flex-col gap-2.5">
      <h3 className="m-0 text-[14px] font-bold text-gypi-text">⏰ Aviso del mediodía al supervisor: {activo ? "prendido" : "apagado"}</h3>
      <p className="m-0 text-[13px] text-gypi-dim leading-snug">De lunes a viernes a las 12, si una etapa no escaneó nada en la mañana, Gypi le avisa al celular a su supervisor. No avisa en feriados ni si toda la gente de la etapa está de vacaciones.</p>
      <ul className="m-0 p-0 list-none text-[13px] text-gypi-text">
        {inicial.etapas.map((x) => (
          <li key={x.codigo} className="py-1 border-t border-gypi-border">
            <span className="font-semibold">{x.nombre}:</span>{" "}
            {x.para.length ? x.para.map((p) => `${p.nombre}${p.celular ? "" : " (sin avisos en el celular)"}`).join(", ") : "sin supervisor"}
          </li>
        ))}
      </ul>
      {inicial.etapas.some((x) => !x.para.some((p) => p.celular)) && (
        <p className="m-0 text-[13px] text-gypi-amber-ink">⚠ Si ningún supervisor de la etapa tiene los avisos en el celular, le llega a gerencia.</p>
      )}
      <div>
        <button type="button" className={`g-btn ${activo ? "g-btn-secondary" : "g-btn-primary"}`} disabled={ocupado} onClick={cambiar}>{activo ? "Apagar el aviso" : "Prender el aviso"}</button>
      </div>
      {error && <p role="alert" className="m-0 text-[13px] text-gypi-red-ink">{error}</p>}
    </section>
  );
}

export default function UsoEquipo() {
  const sinFichaje = useApagado("fichaje"); // apagado no es "nadie lo usa" (N14)
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [dias, setDias] = useState(PERIODOS[0]);
  const [elegido, setElegido] = useState(null);

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const r = await apiFetch("/api/reportes/uso-equipo");
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.periodos) throw new Error(d.error || "No se pudo leer el uso de Gypi");
      setDatos(d);
    } catch (err) { setError(err.message); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  if (error) {
    return (
      <div className="p-[18px]">
        <p role="alert" className="m-0 mb-3 text-[14px] text-gypi-red-ink">{error}</p>
        <button type="button" className="g-btn g-btn-secondary" onClick={cargar}>Probar de nuevo</button>
      </div>
    );
  }
  if (!datos) return <div className="flex justify-center py-10"><Spinner /></div>;

  const { personas, usos } = datos.periodos[dias];
  const cuantos = (id) => personas.filter((p) => p.estado === id).length;
  const estado = elegido || (ESTADOS_USO.find((x) => cuantos(x.id))?.id ?? "nada");
  const grupos = porArea(personas, estado);
  const conUso = usos.filter((u) => u.n > 0);
  const sinUso = usos.filter((u) => !u.n && !(sinFichaje && u.tipo === "fichar") && !datos.sin_dato.includes(u.tipo));

  return (
    <div className="flex-1 overflow-y-auto px-[18px] pb-8">
      <div className="max-w-[900px] mx-auto flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="m-0 font-heading text-[18px] font-bold text-gypi-text">📱 Uso de Gypi</h2>
          <div className="flex gap-2">
            {PERIODOS.map((n) => <Chip key={n} active={dias === n} onClick={() => setDias(n)}>Últimos {n} días</Chip>)}
          </div>
        </div>

        {datos.sin_dato.length > 0 && (
          <p role="status" className="m-0 p-3 rounded-xl bg-gypi-surf-hi text-[13px] text-gypi-amber-ink">
            ⚠ No pude leer: {datos.sin_dato.map((t) => NOMBRE_SIN_DATO[t] || tipoUso(t).label).join(", ")}. Alguien puede figurar sin uso por eso.
          </p>
        )}
        {datos.truncado && <p role="status" className="m-0 text-[13px] text-gypi-amber-ink">⚠ Hay demasiados registros y no entraron todos: los números pueden quedar cortos.</p>}

        <div className="grid grid-cols-3 gap-2">
          {ESTADOS_USO.map((x) => (
            <button key={x.id} type="button" aria-pressed={estado === x.id} onClick={() => setElegido(x.id)}
              className={`min-h-[88px] px-3 py-2.5 rounded-xl border-2 bg-gypi-surface text-left cursor-pointer font-body ${estado === x.id ? "border-gypi-amber" : "border-gypi-border"}`}>
              <span className="block font-heading text-[26px] font-bold leading-none text-gypi-text tabular-nums">{cuantos(x.id)}</span>
              <span className="block mt-1.5 text-[13px] text-gypi-dim leading-tight"><span aria-hidden="true">{x.icono}</span> {x.label}</span>
            </button>
          ))}
        </div>

        <section aria-label={ESTADOS_USO.find((x) => x.id === estado).label} className="flex flex-col gap-3">
          {!grupos.length && <p className="m-0 text-[14px] text-gypi-dim">Nadie en este grupo.</p>}
          {grupos.map((g) => (
            <div key={g.area} className="rounded-xl border border-gypi-border bg-gypi-surface overflow-hidden">
              <h3 className="m-0 px-3.5 py-2.5 text-[14px] font-bold text-gypi-text flex justify-between gap-2">
                <span>{g.area}</span><span className="font-semibold text-gypi-dim">{g.personas.length} de {g.total}</span>
              </h3>
              <ul className="m-0 p-0 list-none">{g.personas.map((p) => <Persona key={p.id} p={p} hoy={datos.hoy} />)}</ul>
            </div>
          ))}
        </section>

        {datos.celulares && <Celulares datos={datos.celulares} />}

        {datos.recordatorio && <Recordatorio inicial={datos.recordatorio} />}

        {datos.aviso_escaneo && <AvisoEscaneo inicial={datos.aviso_escaneo} />}

        <section aria-label="Para qué se usó" className="rounded-xl border border-gypi-border bg-gypi-surface p-3.5">
          <h3 className="m-0 mb-2 text-[14px] font-bold text-gypi-text">Para qué se usó</h3>
          {!conUso.length && <p className="m-0 text-[13px] text-gypi-dim">Nadie cargó nada en estos días.</p>}
          <ul className="m-0 p-0 list-none">
            {conUso.map((u) => (
              <li key={u.tipo} className="flex justify-between gap-2 py-1.5 text-[14px] text-gypi-text">
                <span><span aria-hidden="true">{tipoUso(u.tipo).icono}</span> {tipoUso(u.tipo).label}</span>
                <span className="text-gypi-dim tabular-nums">{u.personas} {u.personas === 1 ? "persona" : "personas"} · {miles(u.n)} {u.n === 1 ? "vez" : "veces"}</span>
              </li>
            ))}
          </ul>
          {sinUso.length > 0 && <p className="m-0 mt-2 text-[13px] text-gypi-dim">Nadie lo usó: {sinUso.map((u) => tipoUso(u.tipo).label).join(", ")}.</p>}
        </section>

        {/* Punto 4 del plan para simplificar Gypi (29/12): qué pantallas abre la oficina */}
        <UsoPantallas dias={dias} />

        <p className="m-0 text-[12px] text-gypi-dim">No cuenta lo que Gypi hace solo ni las vacaciones que cargó gerencia. Solo ve esta pantalla gerencia.</p>
      </div>
    </div>
  );
}
