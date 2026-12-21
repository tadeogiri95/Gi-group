'use client';
// app/components/NuevaEtapaPuesto.jsx — Crear la etapa de la planta desde la
// ficha del puesto (puestos del catálogo en la planta, parte 2; Tadeo, 21/12:
// "estaría registrando 2 veces lo mismo"). Crea la etapa en Configuración →
// Etapas con cómo se planifica y la suma a la ruta de las divisiones elegidas,
// después de la etapa que se elija. Garlopa, cepilladora o prensa de Puertas:
// por panel (cada puerta con su marco) y solo en las OT de Puertas.
import { useState } from "react";
import { apiFetch } from "../lib/supabase";
import { formDePlan, planDelForm } from "../lib/etapasForm";
import { rutaDe } from "../lib/rutas";
import { Button, Chip } from "./ui";
import Field from "./ui/Field";
import PlanEtapaCampos from "./PlanEtapaCampos";

/** "Operario de garlopa" → "Garlopa"; "Armador de puertas" → "Armador de puertas". */
export function nombreEtapaDePuesto(nombre) {
  const n = String(nombre || "").trim().replace(/^(operari[oa]|maquinista|encargad[oa]) (de|del) (la |el )?/i, "");
  return n ? n.charAt(0).toUpperCase() + n.slice(1) : "";
}

/** La ruta con la etapa nueva después de "despues" (o al final). */
export function rutaConEtapa(ruta, codigo, despues) {
  const sin = ruta.filter((c) => c !== codigo);
  const i = despues != null ? sin.indexOf(Number(despues)) : -1;
  return i >= 0 ? [...sin.slice(0, i + 1), codigo, ...sin.slice(i + 1)] : [...sin, codigo];
}

async function pedir(metodo, body) {
  const r = await apiFetch("/api/config-empresa", { method: metodo, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) throw new Error(d.error || "No se pudo guardar");
  return d;
}

export default function NuevaEtapaPuesto({ puesto, etapas = [], divisiones = [], onCreada, onCancelar }) {
  const conRuta = divisiones.filter((d) => d?.id && rutaDe(d).length);
  const [nombre, setNombre] = useState(() => nombreEtapaDePuesto(puesto?.nombre));
  const [icon, setIcon] = useState("🔨");
  const [divs, setDivs] = useState(() => new Set(conRuta.filter((d) => /mueble/i.test(String(d.label || d.clave))).map((d) => d.id)));
  const [despues, setDespues] = useState("");
  const [plan, setPlan] = useState(() => ({ ...formDePlan({ planifica: true, calculo: "paneles", paneles: "todos" }), planifica: true }));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  const crear = async () => {
    setError("");
    const p = planDelForm(plan);
    if (p.error) { setError(p.error); return; }
    setGuardando(true);
    try {
      const antes = etapas.find((e) => String(e.codigo) === String(despues));
      const { etapa } = await pedir("POST", {
        action: "add_etapa", nombre: nombre.trim(), icon: icon || "🔨",
        orden: Math.min(999, antes ? (Number(antes.orden) || 0) + 1 : 99),
        ...(p.plan?.planifica ? { plan: p.plan } : {}),
      });
      const rutas = {};
      for (const d of conRuta.filter((x) => divs.has(x.id))) {
        rutas[d.id] = rutaConEtapa(rutaDe(d), etapa.codigo, despues || null);
        await pedir("PATCH", { action: "update_division", id: d.id, ruta_etapas: rutas[d.id] });
      }
      onCreada(etapa, rutas);
    } catch (e) { setError(e.message); }
    setGuardando(false);
  };

  return (
    <div className="rounded-xl border border-gypi-border bg-gypi-surface p-3 mb-3">
      <h4 className="m-0 mb-1 text-[14px] font-bold text-gypi-text">Etapa nueva para este puesto</h4>
      <p className="m-0 mb-2 text-xs text-gypi-dim">Se crea en Configuración → Etapas y queda ligada al puesto: no hace falta cargarla dos veces.</p>
      <div className="grid grid-cols-[1fr_80px] gap-2">
        <Field label="Nombre de la etapa"><input className="g-input" value={nombre} onChange={(e) => setNombre(e.target.value)} /></Field>
        <Field label="Ícono"><input className="g-input" value={icon} onChange={(e) => setIcon(e.target.value)} /></Field>
      </div>
      {conRuta.length > 0 && (<>
        <div className="g-label mb-1.5">En la ruta de</div>
        <div className="flex flex-wrap gap-1.5 mb-2">
          {conRuta.map((d) => (
            <Chip key={d.id} active={divs.has(d.id)} onClick={() => setDivs((s) => { const n = new Set(s); if (n.has(d.id)) n.delete(d.id); else n.add(d.id); return n; })}>{d.label || d.clave}</Chip>
          ))}
        </div>
      </>)}
      <Field label="Va después de" help="El orden en la línea: por ejemplo, la garlopa después del corte.">
        <select className="g-input" value={despues} onChange={(e) => setDespues(e.target.value)}>
          <option value="">Al final</option>
          {etapas.map((e) => <option key={e.codigo} value={e.codigo}>{e.nombre}</option>)}
        </select>
      </Field>
      <PlanEtapaCampos plan={plan} onCambio={setPlan} />
      {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
      <div className="flex gap-2 flex-wrap">
        <Button size="sm" onClick={crear} loading={guardando} disabled={guardando || !nombre.trim()}>Crear la etapa</Button>
        <Button size="sm" variant="ghost" onClick={onCancelar} disabled={guardando}>Cancelar</Button>
      </div>
    </div>
  );
}
