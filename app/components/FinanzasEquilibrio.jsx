'use client';
// app/components/FinanzasEquilibrio.jsx — Budget 2027, parte 4 (13/12): el
// tablero "Equilibrio y márgenes" del Estado de Resultados. Margen de
// contribución, costos fijos, punto de equilibrio por mes y por semana,
// margen de seguridad, rentabilidad sobre precio (antes y después de
// ganancias) y las metas del bono (5, 10 y 15 %), real contra presupuesto.
// Cálculos en app/lib/finanzasEquilibrio.js; la marca Variable/Fijo, en
// ⚙ Variable / Fijo.
import { equilibrio, partidasPresupuesto, partidasReales } from "../lib/finanzasEquilibrio";
import { nombreMes } from "../lib/finanzasResultados";

const miles = (n) => (n == null ? "—" : Math.round(Number(n) || 0).toLocaleString("es-AR"));
const pct = (n) => (n == null ? "—" : `${String(n).replace(".", ",")} %`);

/** Verde si el real es mejor que el presupuesto; mas = true si "más" es mejor. */
function colorComparado(real, ppto, mas) {
  if (real == null || ppto == null || Math.abs(real - ppto) < 0.005) return "";
  return (real > ppto) === mas ? "text-gypi-green-ink" : "text-gypi-red";
}

const FILAS = [
  { k: "entregas", nombre: "Entregas netas", f: miles, mas: true },
  { k: "variables", nombre: "Costos variables", f: miles, mas: false },
  { k: "variables_pct", nombre: "  % sobre entregas", f: pct, mas: false, sub: true },
  { k: "mc", nombre: "Margen de contribución", f: miles, mas: true, fuerte: true },
  { k: "mc_pct", nombre: "  % sobre entregas", f: pct, mas: true, sub: true },
  { k: "fijos", nombre: "Costos fijos (netos de otros ingresos)", f: miles, mas: false },
  { k: "pe", nombre: "Punto de equilibrio del lapso", f: miles, mas: false, fuerte: true },
  { k: "pe_mes", nombre: "  por mes", f: miles, mas: false, sub: true },
  { k: "pe_semana", nombre: "  por semana", f: miles, mas: false, sub: true },
  { k: "margen_seguridad", nombre: "Margen de seguridad", f: pct, mas: true },
  { k: "rai", nombre: "Resultado antes de ganancias", f: miles, mas: true },
  { k: "rentabilidad", nombre: "Rentabilidad sobre precio (antes de ganancias)", f: pct, mas: true, fuerte: true },
  { k: "ganancias", nombre: "Impuesto a las ganancias", f: miles, mas: false },
  { k: "rentabilidad_neta", nombre: "Rentabilidad sobre precio (neta)", f: pct, mas: true, fuerte: true },
];

export default function FinanzasEquilibrio({ datos, renglonesPpto = null, errorPpto = null }) {
  const n = datos.meses.length;
  const marcas = datos.config?.comportamiento || {};
  const real = equilibrio(partidasReales(datos), n, marcas);
  // El presupuesto es de toda la empresa: en la vista de una división no se compara
  const ppto = !datos.division && renglonesPpto ? equilibrio(partidasPresupuesto(datos.meses, renglonesPpto), n, marcas) : null;
  const conPpto = !!ppto?.hay;
  const entregasMes = n ? real.total.entregas / n : 0;

  return (
    <section aria-label="Equilibrio y márgenes" className="mb-3 flex flex-col gap-3 text-[13px] text-gypi-text">
      <p className="m-0 text-[13px] text-gypi-dim">
        Con la marca de cada rubro (⚙ Variable / Fijo). <b>Margen de contribución</b> = entregas − costos variables. <b>Punto de equilibrio</b> = lo que hay que entregar para no ganar ni perder (fijos ÷ % de margen). <b>Margen de seguridad</b> = cuánto pueden bajar las entregas antes de llegar al equilibrio. {nombreMes(datos.meses[0])} a {nombreMes(datos.meses[n - 1])}.
      </p>
      {datos.division && <p className="m-0 text-[13px] text-gypi-amber-ink">⚠ {datos.division}: solo el real (el presupuesto es de toda la empresa).</p>}
      {!datos.division && errorPpto && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {errorPpto}</p>}
      {!datos.division && renglonesPpto && !conPpto && <p className="m-0 text-[13px] text-gypi-amber-ink">⚠ No hay presupuesto cargado para estos meses: se ve solo el real. Cargalo en 📥 Presupuesto.</p>}

      <div className="overflow-x-auto border border-gypi-border rounded-lg">
        <table className="w-full border-collapse" aria-label="Indicadores del lapso">
          <thead>
            <tr className="bg-gypi-surface">
              <th className="text-left px-2 py-1.5">Todo el lapso</th>
              <th className="text-right px-2 py-1.5">Real</th>
              {conPpto && <th className="text-right px-2 py-1.5">Presupuesto</th>}
            </tr>
          </thead>
          <tbody>
            {FILAS.map((fila) => (
              <tr key={fila.k} className={`border-t border-gypi-border ${fila.fuerte ? "font-semibold" : ""}`}>
                <td className={`px-2 py-1 ${fila.sub ? "pl-6 text-gypi-dim" : ""}`}>{fila.nombre.trim()}</td>
                <td className={`px-2 py-1 text-right font-mono whitespace-nowrap ${conPpto ? colorComparado(real.total[fila.k], ppto.total[fila.k], fila.mas) : ""}`}>{fila.f(real.total[fila.k])}</td>
                {conPpto && <td className="px-2 py-1 text-right font-mono whitespace-nowrap text-gypi-dim">{fila.f(ppto.total[fila.k])}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div>
        <h3 className="m-0 mb-1 text-[14px] font-bold">Metas del bono: cuánto hay que entregar por mes</h3>
        <p className="m-0 mb-1 text-[12px] text-gypi-dim">Para que el resultado antes de ganancias sea ese % de lo entregado, con el margen y los fijos de este lapso. Hoy se entrega en promedio {miles(entregasMes)} por mes.</p>
        <div className="overflow-x-auto border border-gypi-border rounded-lg">
          <table className="w-full border-collapse" aria-label="Metas del bono">
            <thead>
              <tr className="bg-gypi-surface">
                <th className="text-left px-2 py-1.5">Meta</th>
                <th className="text-right px-2 py-1.5">Con lo real</th>
                <th className="text-right px-2 py-1.5">Falta por mes</th>
                {conPpto && <th className="text-right px-2 py-1.5">Con el presupuesto</th>}
              </tr>
            </thead>
            <tbody>
              {real.total.metas.map((m, k) => {
                const falta = m.entregas_mes == null ? null : m.entregas_mes - entregasMes;
                return (
                  <tr key={m.meta} className="border-t border-gypi-border">
                    <td className="px-2 py-1 font-semibold">{m.meta} %</td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{m.entregas_mes == null ? "no se llega" : miles(m.entregas_mes)}</td>
                    <td className={`px-2 py-1 text-right font-mono whitespace-nowrap ${falta == null ? "" : falta <= 0 ? "text-gypi-green-ink" : "text-gypi-red"}`}>{falta == null ? "—" : falta <= 0 ? "✓ alcanzada" : miles(falta)}</td>
                    {conPpto && <td className="px-2 py-1 text-right font-mono whitespace-nowrap text-gypi-dim">{ppto.total.metas[k].entregas_mes == null ? "no se llega" : miles(ppto.total.metas[k].entregas_mes)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {real.total.metas.some((m) => m.entregas == null) && <p className="m-0 mt-1 text-[12px] text-gypi-dim">"No se llega": con un margen de contribución de {pct(real.total.mc_pct)} ninguna cantidad de entregas alcanza para esa meta.</p>}
      </div>

      <div>
        <h3 className="m-0 mb-1 text-[14px] font-bold">Mes por mes</h3>
        <div className="overflow-x-auto border border-gypi-border rounded-lg">
          <table className="w-full border-collapse" aria-label="Equilibrio mes por mes">
            <thead>
              <tr className="bg-gypi-surface">
                <th className="text-left px-2 py-1.5">Mes</th>
                <th className="text-right px-2 py-1.5">Entregas</th>
                <th className="text-right px-2 py-1.5">Equilibrio</th>
                <th className="text-right px-2 py-1.5">Por semana</th>
                <th className="text-right px-2 py-1.5">Arriba / abajo</th>
                <th className="text-right px-2 py-1.5">% margen</th>
                <th className="text-right px-2 py-1.5">Rentab.</th>
                {conPpto && <th className="text-right px-2 py-1.5">Entregas ppto.</th>}
                {conPpto && <th className="text-right px-2 py-1.5">Equilibrio ppto.</th>}
              </tr>
            </thead>
            <tbody>
              {real.meses.map((m, i) => {
                const dif = m.pe == null ? null : m.entregas - m.pe;
                return (
                  <tr key={datos.meses[i]} className="border-t border-gypi-border">
                    <td className="px-2 py-1 whitespace-nowrap">{nombreMes(datos.meses[i])}</td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(m.entregas)}</td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(m.pe)}</td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(m.pe_semana)}</td>
                    <td className={`px-2 py-1 text-right font-mono whitespace-nowrap ${dif == null ? "" : dif >= 0 ? "text-gypi-green-ink" : "text-gypi-red"}`}>{dif == null ? "—" : `${dif > 0 ? "+" : ""}${miles(dif)}`}</td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{pct(m.mc_pct)}</td>
                    <td className={`px-2 py-1 text-right font-mono whitespace-nowrap ${m.rentabilidad == null ? "" : m.rentabilidad >= 0 ? "text-gypi-green-ink" : "text-gypi-red"}`}>{pct(m.rentabilidad)}</td>
                    {conPpto && <td className="px-2 py-1 text-right font-mono whitespace-nowrap text-gypi-dim">{miles(ppto.meses[i].entregas)}</td>}
                    {conPpto && <td className="px-2 py-1 text-right font-mono whitespace-nowrap text-gypi-dim">{miles(ppto.meses[i].pe)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="m-0 mt-1 text-[12px] text-gypi-dim">"—" en equilibrio: ese mes no hubo entregas o el margen de contribución fue negativo. Por semana = por mes × 12 ÷ 52.</p>
      </div>
    </section>
  );
}
