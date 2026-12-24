'use client';
// app/components/FinanzasInformeJunto.jsx — N11 (auditoría 24/12): un informe
// de Finanzas con las pestañas de lo que antes era otro renglón del menú
// (reglas en app/lib/finanzasInformesJuntos.js). Cada pantalla se baja recién
// al abrir su pestaña.
import { useState } from "react";
import dynamic from "next/dynamic";
import { INFORMES_JUNTOS, pestanaInicial } from "../lib/finanzasInformesJuntos";
import { Chip, Spinner } from "./ui";

const Cargando = () => <div className="flex-1 flex items-center justify-center py-10"><Spinner /></div>;
const PANTALLAS = {
  "fin-resultados": dynamic(() => import("./FinanzasResultados"), { ssr: false, loading: Cargando }),
  "fin-reporte": dynamic(() => import("./FinanzasReporte"), { ssr: false, loading: Cargando }),
  "fin-patrimonio": dynamic(() => import("./FinanzasPatrimonio"), { ssr: false, loading: Cargando }),
  "fin-cxp": dynamic(() => import("./FinanzasCuentasPagarCobrar"), { ssr: false, loading: Cargando }),
  "fin-flujo": dynamic(() => import("./FinanzasFlujo"), { ssr: false, loading: Cargando }),
  "fin-informe-tesoreria": dynamic(() => import("./FinanzasInformeTesoreria"), { ssr: false, loading: Cargando }),
};

export default function FinanzasInformeJunto({ informe, pedida = null }) {
  const partes = INFORMES_JUNTOS[informe] || [];
  const [vista, setVista] = useState(() => pestanaInicial(informe, pedida));
  const Pantalla = PANTALLAS[vista];
  return (
    <div className="flex-1 overflow-hidden flex flex-col">
      {partes.length > 1 && (
        <div role="group" aria-label="Qué ver" className="flex flex-wrap gap-1.5 px-[18px] pt-3 pb-1 shrink-0">
          {partes.map((p) => <Chip key={p.id} type="button" active={vista === p.id} onClick={() => setVista(p.id)}>{p.label}</Chip>)}
        </div>
      )}
      <div className="flex-1 overflow-hidden flex flex-col">{Pantalla && <Pantalla />}</div>
    </div>
  );
}
