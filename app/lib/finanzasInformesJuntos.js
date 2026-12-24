// app/lib/finanzasInformesJuntos.js — N11 (auditoría 24/12): Finanzas →
// Informes pasa de 7 a 4 renglones (Resultados, Situación patrimonial, Flujo
// de caja y Mayor). Los otros 3 no se pierden: quedan como una pestaña
// adentro del informe del que son parte.
//   📑 Resumen para socios (el Informe Financiero Consolidado) → Resultados
//   🗂 A cobrar y a pagar (Cuentas a cobrar y pagar) → Situación patrimonial
//   🏧 Tesorería hoy (el Reporte de Tesorería) → Flujo de caja
// Los nombres viejos (avisos, enlaces, "📊 Cómo estamos") abren su informe en
// esa pestaña.

/** Las pestañas de cada informe que junta otro; la primera es la suya. */
export const INFORMES_JUNTOS = {
  "fin-resultados": [
    { id: "fin-resultados", label: "📊 Por mes" },
    { id: "fin-reporte", label: "📑 Resumen para socios" },
  ],
  "fin-patrimonio": [
    { id: "fin-patrimonio", label: "⚖ Lo que tiene y lo que debe" },
    { id: "fin-cxp", label: "🗂 A cobrar y a pagar" },
  ],
  "fin-flujo": [
    { id: "fin-flujo", label: "💵 Entradas y salidas" },
    { id: "fin-informe-tesoreria", label: "🏧 Tesorería hoy" },
  ],
};

/** El nombre viejo de una pantalla que ahora es pestaña → su informe. */
export const INFORME_DE = Object.fromEntries(
  Object.entries(INFORMES_JUNTOS).flatMap(([informe, partes]) => partes.slice(1).map((p) => [p.id, informe])),
);

/** Con qué pestaña abre el informe: la pedida si es suya, si no la primera. */
export function pestanaInicial(informe, pedida) {
  const partes = INFORMES_JUNTOS[informe] || [];
  return partes.some((p) => p.id === pedida) ? pedida : partes[0]?.id || informe;
}
