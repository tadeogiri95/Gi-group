'use client';
// app/components/MisColores.jsx — 🎨 Mis colores (28/12, cambio 16; migración
// 267): cada persona elige con qué tema ve Gypi, solo para ella. "El de la
// empresa" vuelve a los colores que eligió la empresa. La marca no cambia.
import { useContext, useState } from "react";
import { AuthContext } from "../context/AuthContext";
import { THEME_PRESETS } from "../lib/theme";

// Oscuro = fondo con poca luz (los temas oscuros arrancan en #0… o #1…)
const esOscuro = (p) => /^#[01]/.test(p.bg);

export default function MisColores() {
  // Sin la sesión cargada (pruebas, pantallas sueltas) no aparece
  const auth = useContext(AuthContext);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  if (!auth?.elegirTema) return null;
  const { temaPersonal, elegirTema } = auth;
  const elegir = async (tema) => {
    if (guardando || tema === temaPersonal) return;
    setGuardando(true);
    setError("");
    const err = await elegirTema?.(tema);
    if (err) setError(err);
    setGuardando(false);
  };

  const opcion = (clave, texto) => {
    const activo = (temaPersonal || null) === clave;
    return (
      <button key={clave ?? "empresa"} type="button" aria-pressed={activo} disabled={guardando} onClick={() => elegir(clave)}
        className={`min-h-[44px] px-3 rounded-xl border text-[13px] font-semibold cursor-pointer font-body ${activo ? "border-gypi-amber bg-gypi-amber/10 text-gypi-text" : "border-gypi-border bg-gypi-surface text-gypi-dim"}`}>
        {activo ? "✓ " : ""}{texto}
      </button>
    );
  };

  return (
    <section aria-label="Mis colores" className="g-card flex flex-col gap-2 mb-5">
      <h3 className="m-0 font-heading text-[15px] font-bold text-gypi-text">🎨 Mis colores</h3>
      <p className="m-0 text-[13px] text-gypi-dim">Elegí cómo ves Gypi vos. A los demás no les cambia nada.</p>
      <div className="flex flex-wrap gap-2">
        {opcion(null, "El de la empresa")}
        {Object.entries(THEME_PRESETS).map(([clave, p]) => opcion(clave, `${esOscuro(p) ? "🌙" : "☀️"} ${p.label}`))}
      </div>
      {error && <div role="alert" className="text-[13px] text-gypi-red">{error}</div>}
    </section>
  );
}
