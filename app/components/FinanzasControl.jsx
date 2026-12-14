'use client';
// app/components/FinanzasControl.jsx — Budget, mejora 4 (14/12): el cuadro
// 🔎 Control del Estado de Resultados. Rubro por rubro, real contra
// presupuesto, con lo que está solo en uno de los dos y lo que no entra.
// Cálculos en app/lib/finanzasControl.js.
import { Fragment } from "react";
import { controlPresupuesto } from "../lib/finanzasControl";
import { nombreMes } from "../lib/finanzasResultados";
import { Modal } from "./ui";

const miles = (n) => (n == null ? "—" : Math.round(Number(n) || 0).toLocaleString("es-AR"));
const ESTADO = {
  ambos: { texto: "✓ en los dos", clase: "text-gypi-green-ink" },
  solo_real: { texto: "⚠ sin presupuesto", clase: "text-gypi-amber-ink" },
  solo_ppto: { texto: "⚠ sin movimientos reales", clase: "text-gypi-amber-ink" },
};

export default function FinanzasControl({ datos, renglones, onCerrar }) {
  const c = controlPresupuesto(datos, renglones || []);
  const secciones = [...new Set(c.rubros.map((r) => r.seccion))];
  const cuadraReal = c.resultado_real == null || Math.abs(c.suma_real - c.resultado_real) < 1;
  const avisos = c.rubros.filter((r) => r.estado !== "ambos").length;
  return (
    <Modal open onClose={onCerrar} title="Control: real contra presupuesto" maxWidth={760}>
      <div className="flex flex-col gap-3 text-[13px] text-gypi-text">
        <p className="m-0 text-gypi-dim">{nombreMes(datos.meses[0])} a {nombreMes(datos.meses[datos.meses.length - 1])}{datos.division ? ` · ${datos.division}` : ""}. Cada rubro del Estado de Resultados con lo real y lo presupuestado. Lo marcado con ⚠ está solo de un lado: revisá si falta cargar algo o si una cuenta está en otro rubro.</p>
        <ul className="list-none m-0 p-0 flex flex-col gap-1">
          <li className={cuadraReal ? "text-gypi-green-ink" : "text-gypi-red"}>{cuadraReal ? "✓" : "⚠"} Real: los rubros suman {miles(c.suma_real)}{c.resultado_real != null ? ` y el resultado del período es ${miles(c.resultado_real)}` : ""}.</li>
          <li className={c.sin_linea.cantidad ? "text-gypi-amber-ink" : "text-gypi-green-ink"}>{c.sin_linea.cantidad ? `⚠ ${c.sin_linea.cantidad} cuentas con movimientos no tienen renglón (${miles(c.sin_linea.total)}) y no entran: están al pie del Estado de Resultados.` : "✓ Todas las cuentas con movimientos tienen su renglón."}</li>
          {c.hay_ppto ? <li className="text-gypi-green-ink">✓ Presupuesto: los rubros suman un resultado de {miles(c.suma_ppto)}. Al importarlo, Gypi verifica mes por mes que cuadre con el resultado del libro.</li> : <li className="text-gypi-amber-ink">⚠ No hay presupuesto cargado para estos meses.</li>}
          {c.desconocidos.length > 0 && <li className="text-gypi-amber-ink">⚠ {c.desconocidos.length} renglones del presupuesto tienen un código que Gypi no reconoce y no se comparan: {c.desconocidos.map((d) => `${d.codigo} (${d.concepto || "sin nombre"}, ${miles(d.monto)})`).join("; ")}.</li>}
          <li className={avisos ? "text-gypi-amber-ink" : "text-gypi-green-ink"}>{avisos ? `⚠ ${avisos} rubros están solo de un lado.` : "✓ Todos los rubros están en los dos lados."}</li>
        </ul>
        <div className="overflow-x-auto border border-gypi-border rounded-lg">
          <table className="w-full border-collapse" aria-label="Control por rubro">
            <thead>
              <tr className="bg-gypi-surface">
                <th className="text-left px-2 py-1.5">Rubro</th>
                <th className="text-right px-2 py-1.5">Real</th>
                <th className="text-right px-2 py-1.5">Presupuesto</th>
                <th className="text-right px-2 py-1.5">Diferencia</th>
                <th className="text-left px-2 py-1.5">Estado</th>
              </tr>
            </thead>
            <tbody>
              {secciones.map((s) => (
                <Fragment key={s}>
                  <tr className="bg-gypi-surface border-t border-gypi-border"><td colSpan={5} className="px-2 py-1 font-bold">{c.rubros.find((r) => r.seccion === s).seccion_nombre}</td></tr>
                  {c.rubros.filter((r) => r.seccion === s).map((r) => (
                    <tr key={r.clave} className="border-t border-gypi-border">
                      <td className="px-2 py-1 pl-4">{r.nombre} <span className="font-mono text-[12px] text-gypi-dim">{r.rubro}</span></td>
                      <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(r.real)}</td>
                      <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(r.ppto)}</td>
                      <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(r.real - r.ppto)}</td>
                      <td className={`px-2 py-1 whitespace-nowrap ${ESTADO[r.estado].clase}`}>{ESTADO[r.estado].texto}</td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}
