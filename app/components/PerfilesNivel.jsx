"use client";
// PerfilesNivel — Configuración → Puestos de trabajo → Perfiles (28/12, cambio
// 12 del plan de integración; migración 265). Una matriz: cada nivel del
// puesto (columna) dice qué puede hacer en Gypi para cada cosa (renglón):
// Sí, Su área, Permiso (se da por persona) o No. Sin tocar, sale de la base por
// el orden del nivel. La ficha de la persona toma de acá el rol sugerido.
import { useState } from "react";
import { NOMBRE_TIPO, PERMISOS_PERFIL, TEXTO_VALOR, VALORES_PERFIL, cambiosDeBase, perfilBase, perfilDe, rolDelPerfil, tipoDeNivel } from "../lib/perfilNivel";
import { textoNivel } from "../lib/puestosTrabajo";
import { Button } from "./ui";

const COLOR_VALOR = { si: "text-gypi-green", area: "text-gypi-text", permiso: "text-gypi-amber-ink", no: "text-gypi-dim" };

export default function PerfilesNivel({ niveles = [], trabajando = false, onGuardar }) {
  const lista = [...niveles].filter((n) => n.activo !== false).sort((a, b) => (a.orden || 0) - (b.orden || 0));
  const [cambios, setCambios] = useState({}); // { [nivelId]: perfil }
  const perfilVivo = (n) => cambios[n.id] || perfilDe(n);
  const elegir = (n, id, valor) => setCambios((c) => ({ ...c, [n.id]: { ...perfilVivo(n), [id]: valor } }));
  const guardar = async (n) => {
    const ok = await onGuardar?.(n, cambios[n.id]);
    if (ok !== false) setCambios((c) => { const x = { ...c }; delete x[n.id]; return x; });
  };

  if (!lista.length) return <p role="status" className="text-[13px] text-gypi-dim">Primero cargá los niveles (pestaña Niveles).</p>;
  return (
    <div>
      <p className="text-[13px] text-gypi-dim m-0 mb-2">
        Qué puede hacer en Gypi cada nivel de puesto. «Su área» = solo lo de su área; «Permiso» = solo si se lo das a esa persona. La ficha de cada persona toma de acá el rol que le corresponde según su puesto.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[12px]" aria-label="Perfil por nivel">
          <thead>
            <tr>
              <th scope="col" className="text-left p-1.5 text-gypi-dim font-bold">Qué</th>
              {lista.map((n) => (
                <th key={n.id} scope="col" className="p-1.5 text-gypi-text font-bold text-center min-w-[96px]">
                  {textoNivel(n)}
                  <span className="block text-[12px] text-gypi-dim font-normal">{NOMBRE_TIPO[tipoDeNivel(n.orden)]}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {PERMISOS_PERFIL.map(({ id, texto }) => (
              <tr key={id} className="border-t border-gypi-border">
                <th scope="row" className="text-left p-1.5 text-gypi-text font-normal">{texto}</th>
                {lista.map((n) => {
                  const v = perfilVivo(n)[id];
                  const distinto = v !== perfilBase(n.orden)[id];
                  return (
                    <td key={n.id} className="p-1 text-center">
                      <select aria-label={`${texto} · ${textoNivel(n)}`} value={v} disabled={trabajando} onChange={(e) => elegir(n, id, e.target.value)}
                        className={`g-input cursor-pointer text-[12px] w-full ${COLOR_VALOR[v]} ${distinto ? "font-bold" : ""}`}>
                        {VALORES_PERFIL.map((x) => <option key={x} value={x}>{TEXTO_VALOR[x]}</option>)}
                      </select>
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="border-t border-gypi-border">
              <th scope="row" className="text-left p-1.5 text-gypi-text font-normal">Dar accesos a otros</th>
              {lista.map((n) => <td key={n.id} className="p-1.5 text-center text-gypi-dim">Solo el titular</td>)}
            </tr>
            <tr className="border-t border-gypi-border">
              <th scope="row" className="text-left p-1.5 text-gypi-dim font-bold">Rol en la ficha</th>
              {lista.map((n) => <td key={n.id} className="p-1.5 text-center text-gypi-text font-bold">{rolDelPerfil(perfilVivo(n)).texto}</td>)}
            </tr>
            <tr>
              <td />
              {lista.map((n) => {
                const nCambios = cambiosDeBase({ ...n, perfil: perfilVivo(n) }).length;
                return (
                  <td key={n.id} className="p-1 text-center">
                    {cambios[n.id]
                      ? <Button size="sm" onClick={() => guardar(n)} disabled={trabajando}>Guardar</Button>
                      : <span className="text-[12px] text-gypi-dim">{nCambios ? `${nCambios} cambiado${nCambios === 1 ? "" : "s"}` : "Base"}</span>}
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="text-[12px] text-gypi-dim m-0 mt-2">En negrita: lo que cambiaste de la base. Por ahora Gypi usa el rol de la ficha; los permisos por persona y el control completo vienen en los próximos cambios.</p>
    </div>
  );
}
