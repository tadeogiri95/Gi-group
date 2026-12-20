// /api/finanzas/ot-clientes — Finanzas, parte 6: cuenta corriente de clientes
// por OT (reglas en app/lib/finanzasOtClientes.js). Sin migración.
//
//   GET → cada cliente con sus OT (valor sin IVA: presupuesto o materiales ÷
//       el % de materiales de Configuración, estimado), si lleva IVA (201) y sus
//       cobros. El IVA de cada OT y el "desde" se aplican en la pantalla. No guarda nada: el costo de materiales se calcula sin fijar
//       precios (eso lo sigue haciendo el Costo de la OT).
//
// Solo el rol Dueño (la base también lo exige).
import { NextResponse } from "next/server";
import { sesionFinanzas, errorFinanzas } from "../../../lib/finanzasApi";
import { leerCuentasOtClientes } from "../../../lib/finanzasOtClientesServidor";

export async function GET(request) {
  const { sesion, response } = await sesionFinanzas(request);
  if (response) return response;
  try {
    // 05/12: la lectura pasó a finanzasOtClientesServidor.js (la usa también el Reporte)
    const { clientes, sin_deudores, factor } = await leerCuentasOtClientes(sesion, sesion.empresa_id);
    return NextResponse.json({ clientes, sin_deudores, materiales_pct: Math.round(factor * 1000) / 10 });
  } catch (err) {
    return errorFinanzas(err, "ot-clientes GET");
  }
}
