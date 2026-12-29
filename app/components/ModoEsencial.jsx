'use client';
// app/components/ModoEsencial.jsx — Modo "Lo esencial" (29/12; reglas en
// app/lib/modoEsencial.js). Cada persona de la oficina lo prende para sí
// misma. Con el modo prendido, "Ver todo" muestra lo escondido por un rato.
//   <ModoEsencial />            → la tarjeta de Más, con el interruptor
//   <ModoEsencial compacto />   → solo "Ver todo / Volver a lo esencial" (menú de la izquierda)
import { useContext, useState } from "react";
import { AuthContext } from "../context/AuthContext";
import { puedeModoEsencial } from "../lib/modoEsencial";

export default function ModoEsencial({ compacto = false }) {
  // Sin la sesión cargada (pruebas, pantallas sueltas) no aparece
  const auth = useContext(AuthContext);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  if (!auth?.elegirModoEsencial || !puedeModoEsencial(auth.usuario)) return null;
  const { modoEsencial, elegirModoEsencial, verTodo, elegirVerTodo } = auth;

  const botonVerTodo = (
    <button type="button" onClick={() => elegirVerTodo(!verTodo)} aria-pressed={verTodo}
      className="min-h-[44px] px-3 rounded-xl border border-gypi-border bg-gypi-surface text-[13px] font-semibold text-gypi-text cursor-pointer font-body text-left">
      {verTodo ? "← Volver a lo esencial" : "👁 Ver todo"}
    </button>
  );

  if (compacto) {
    if (!modoEsencial) return null;
    return <div className="flex flex-col px-2 mt-1">{botonVerTodo}</div>;
  }

  const cambiar = async () => {
    if (guardando) return;
    setGuardando(true);
    setError("");
    const err = await elegirModoEsencial(!modoEsencial);
    if (err) setError(err);
    setGuardando(false);
  };

  return (
    <section aria-label="Lo esencial" className="g-card flex flex-col gap-2">
      <h3 className="m-0 font-heading text-[15px] font-bold text-gypi-text">✨ Lo esencial</h3>
      <p className="m-0 text-[13px] text-gypi-dim">
        {modoEsencial
          ? "Ves solo las pantallas de todos los días. Lo demás sigue estando: tocá “Ver todo”."
          : "Prendelo para ver solo las pantallas de todos los días. A los demás no les cambia nada."}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" role="switch" aria-checked={modoEsencial} disabled={guardando} onClick={cambiar}
          className={`min-h-[44px] px-3 rounded-xl border text-[13px] font-semibold cursor-pointer font-body ${modoEsencial ? "border-gypi-amber bg-gypi-amber/10 text-gypi-text" : "border-gypi-border bg-gypi-surface text-gypi-dim"}`}>
          {modoEsencial ? "✓ Prendido" : "Prender"}
        </button>
        {modoEsencial && botonVerTodo}
      </div>
      {error && <div role="alert" className="text-[13px] text-gypi-red">{error}</div>}
    </section>
  );
}
