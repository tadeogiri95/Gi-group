'use client';
// app/components/FinanzasContable.jsx — ¿La pantalla de Finanzas la usa
// Administración contable? (P1 del manual, 20/12; reglas en
// app/lib/finanzasContable.js). Las pantallas esconden lo que hace solo el
// Dueño (ajustes, saldos iniciales, configuración, pagos); el servidor
// igual lo rechaza.
import { createContext, useContext } from "react";

export const ContableContext = createContext(false);

/** true si quien mira es Administración contable. */
export const useContable = () => useContext(ContableContext);

/** Un aviso corto arriba de la pantalla. */
export function AvisoContable() {
  const contable = useContable();
  if (!contable) return null;
  return (
    <p role="note" className="m-0 mb-2 text-[12px] text-gypi-dim">
      💼 Administración contable: cargás facturas, gastos y cobros. Los pagos, ajustes y la configuración los hace el Dueño.
    </p>
  );
}
