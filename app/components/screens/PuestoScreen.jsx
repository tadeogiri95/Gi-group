"use client";
// app/components/screens/PuestoScreen.jsx — Celular fijo de un puesto (U9,
// 25/12). Queda en Corte, Canto, etc.: el operario toca su nombre y escanea,
// sin usuario ni clave. Si nadie lo usa por un rato vuelve a preguntar quién es.
import { useCallback, useEffect, useRef, useState } from "react";
import EscanearPiezas from "../EscanearPiezas";
import { leerPuesto, desactivarPuesto, marcarPuesto } from "../../lib/puestoCliente";
import { empleadosConPendientes, pendientes, fallidas, descartarFallida, sincronizar, suscribir } from "../../lib/colaOffline";
import { setColoresEmpresa } from "../../lib/theme";

export const SIN_USO_MS = 30 * 60 * 1000;
const RELEER_MS = 10 * 60 * 1000;
const ENVIAR_MS = 30 * 1000;

/** Lo escaneado sin señal, de todos los que usan este celular: se manda solo. */
function useColaDelPuesto(personas) {
  const [, avisar] = useState(0);
  useEffect(() => {
    const enviar = async () => { for (const id of empleadosConPendientes()) await sincronizar(id).catch(() => {}); };
    const cortar = suscribir(() => avisar((n) => n + 1));
    enviar();
    const t = setInterval(enviar, ENVIAR_MS);
    const alVolver = () => { avisar((n) => n + 1); enviar(); };
    const alCortar = () => avisar((n) => n + 1);
    window.addEventListener("online", alVolver);
    window.addEventListener("offline", alCortar);
    return () => {
      cortar();
      clearInterval(t);
      window.removeEventListener("online", alVolver);
      window.removeEventListener("offline", alCortar);
    };
  }, []);
  return {
    online: typeof navigator === "undefined" || navigator.onLine !== false,
    sinEnviar: empleadosConPendientes().reduce((s, id) => s + pendientes(id).length, 0),
    rechazadas: personas.flatMap((p) => fallidas(p.id).map((f) => ({ ...f, nombre: p.nombre }))),
  };
}

const Aviso = ({ titulo, texto, children }) => (
  <main className="min-h-dvh flex flex-col items-center justify-center px-6 text-center bg-gypi-bg">
    <h1 className="text-2xl font-bold text-gypi-text mb-3">{titulo}</h1>
    <p className="text-gypi-dim max-w-[380px] mb-6">{texto}</p>
    {children}
  </main>
);

function Nombres({ lista, onElegir }) {
  return (
    <div className="flex flex-col gap-2.5">
      {lista.map((p) => (
        <button key={p.id} onClick={() => onElegir(p)}
          className="w-full min-h-[64px] px-4 rounded-2xl border border-gypi-border bg-gypi-surface text-gypi-text text-[18px] font-bold text-left cursor-pointer">
          {p.nombre}
        </button>
      ))}
    </div>
  );
}

export default function PuestoScreen({ slug }) {
  const [datos, setDatos] = useState(null); // null = cargando
  const [error, setError] = useState(""); // no se pudo abrir
  const [errorSalir, setErrorSalir] = useState("");
  const [persona, setPersona] = useState(null);
  const [verTodos, setVerTodos] = useState(false);
  const [saliendo, setSaliendo] = useState(false);
  const usoEn = useRef(0);

  const cargar = useCallback(async () => {
    try {
      const d = await leerPuesto();
      if (d.empresa) setColoresEmpresa(d.empresa);
      marcarPuesto(d.activo ? d.empresa?.slug || slug : null);
      setDatos(d);
      setError("");
      if (!d.activo) setPersona(null);
    } catch (e) {
      setError(e.message || "Sin conexión");
    }
  }, [slug]);

  // Se relee cada tanto: entra gente nueva, o gestión quitó este celular
  useEffect(() => {
    cargar();
    const t = setInterval(cargar, RELEER_MS);
    return () => clearInterval(t);
  }, [cargar]);

  const alUsar = useCallback(() => { usoEn.current = Date.now(); }, []);
  const elegir = (p) => { alUsar(); setVerTodos(false); setPersona(p); };
  useEffect(() => {
    if (!persona) return undefined;
    const t = setInterval(() => { if (Date.now() - usoEn.current >= SIN_USO_MS) setPersona(null); }, 30 * 1000);
    return () => clearInterval(t);
  }, [persona]);

  const personas = datos?.personas || [];
  const { online, sinEnviar, rechazadas } = useColaDelPuesto(personas);

  const salir = async () => {
    try {
      await desactivarPuesto();
      marcarPuesto(null);
      window.location.assign(`/${slug}`);
    } catch (e) { setErrorSalir(e.message); setSaliendo(false); }
  };

  if (!datos) {
    return error
      ? <Aviso titulo="No se pudo conectar" texto="Revisá internet y probá de nuevo."><button onClick={cargar} className="g-btn g-btn-primary min-h-[48px] px-6 font-bold">Probar de nuevo</button></Aviso>
      : <main className="min-h-dvh flex items-center justify-center text-gypi-dim">Cargando…</main>;
  }
  if (!datos.activo) {
    return (
      <Aviso titulo="Este celular no está fijo en un puesto" texto="Para activarlo, alguien de gestión entra acá con su usuario y toca Equipo, Más acciones, Celular fijo por puesto.">
        <a href={`/${slug}`} className="min-h-[48px] px-6 py-3 rounded-xl bg-gypi-surface border border-gypi-border text-gypi-text font-bold no-underline">Ir al ingreso</a>
      </Aviso>
    );
  }

  const { etapa } = datos;
  const propios = personas.filter((p) => p.propio);
  const otros = personas.filter((p) => !p.propio);
  return (
    <main className="min-h-dvh flex flex-col px-4 py-6 bg-gypi-bg safe-top">
      <div className="w-full max-w-[480px] mx-auto flex-1 flex flex-col">
        <header className="text-center mb-5">
          <div className="text-[13px] text-gypi-dim uppercase tracking-wide">{datos.empresa?.nombre_corto || datos.empresa?.nombre}</div>
          <h1 className="m-0 mt-1 font-heading text-[32px] font-extrabold text-gypi-text">{etapa?.nombre || "Puesto"}</h1>
        </header>

        {errorSalir && <div role="alert" className="rounded-xl p-3 mb-3 text-[14px] bg-gypi-red/10 text-gypi-red">{errorSalir}</div>}
        {(sinEnviar > 0 || !online) && (
          <div role="status" className="rounded-xl p-3 mb-3 text-[14px] bg-gypi-amber/10 text-gypi-amber-ink">
            {online ? "" : "Sin señal. Podés seguir escaneando. "}
            {sinEnviar > 0 && `${sinEnviar === 1 ? "Hay 1 escaneo guardado: se manda" : `Hay ${sinEnviar} escaneos guardados: se mandan`} solo${sinEnviar === 1 ? "" : "s"} cuando vuelva la señal.`}
          </div>
        )}
        {rechazadas.map((f) => (
          <div key={f.op_id} role="alert" className="rounded-xl p-3 mb-3 text-[14px] bg-gypi-red/10 text-gypi-red">
            No se anotó un escaneo de {f.nombre} ({f.body?.codigo}): {f.error}
            <button onClick={() => descartarFallida(f.op_id)} className="block min-h-[44px] bg-transparent border-none p-0 font-semibold underline text-current cursor-pointer">Entendido</button>
          </div>
        ))}

        {!etapa?.por_pieza || etapa.activa === false ? (
          <p className="text-center text-[15px] text-gypi-dim">Esta etapa ya no se escanea por pieza. Avisale a tu encargado.</p>
        ) : (
          <>
            <h2 className="m-0 mb-3 text-[20px] font-bold text-gypi-text text-center">¿Quién sos? Tocá tu nombre</h2>
            <Nombres lista={propios.length ? propios : otros} onElegir={elegir} />
            {propios.length > 0 && otros.length > 0 && (
              <>
                <button onClick={() => setVerTodos((v) => !v)} aria-expanded={verTodos}
                  className="w-full min-h-[48px] my-3 bg-transparent border-none text-[15px] font-semibold text-gypi-dim underline cursor-pointer">
                  {verTodos ? "Ver menos" : "Mi nombre no está"}
                </button>
                {verTodos && <Nombres lista={otros} onElegir={elegir} />}
              </>
            )}
          </>
        )}

        <footer className="mt-auto pt-8 text-center">
          {saliendo ? (
            <div className="flex flex-wrap items-center justify-center gap-2 text-[13px] text-gypi-dim">
              ¿Sacar este celular del puesto?
              <button onClick={salir} className="min-h-[44px] px-3 rounded-lg border border-gypi-border bg-transparent text-gypi-red font-bold cursor-pointer">Sí, sacar</button>
              <button onClick={() => setSaliendo(false)} className="min-h-[44px] px-3 rounded-lg border border-gypi-border bg-transparent text-gypi-dim cursor-pointer">No</button>
            </div>
          ) : (
            <button onClick={() => setSaliendo(true)} className="min-h-[44px] text-[13px] text-gypi-dim bg-transparent border-none cursor-pointer">Dejar de usarlo en este puesto</button>
          )}
        </footer>
      </div>
      {persona && etapa?.por_pieza && (
        <EscanearPiezas key={persona.id} etapas={[etapa]} onClose={() => setPersona(null)}
          puesto={{ etapa: Number(etapa.codigo), empleadoId: persona.id, nombre: persona.nombre, alUsar }} />
      )}
    </main>
  );
}
