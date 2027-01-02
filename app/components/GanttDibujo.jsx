// app/components/GanttDibujo.jsx — cómo se dibuja el Gantt de producción: los
// colores de cada proceso, la barra de un proceso (lo hecho, la espera, lo que
// falta, el retrabajo y el contorno de tarde o corrido) y la fila de las fechas
// (por días, semanas o mes). Salió de GanttOt.jsx (auditoría 01/01/2027,
// cambio 9: estaba en 916 líneas con el tope en 1000). Es el mismo código.
import { diasDesde } from "../lib/gantt";
import { fmtH } from "../lib/cargaPlanta";

export const BARRA = { y: 4, alto: 18 };
const LINEA = 4; // alto de la línea finita de lo ya hecho
const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
export const CAB = 44; // alto de la fila de las fechas
const COLOR = { corte: "fill-proc-corte", canteado: "fill-proc-canteado", mecanizado: "fill-proc-mecanizado", armado: "fill-proc-armado" };
const TRAZO = { corte: "stroke-proc-corte", canteado: "stroke-proc-canteado", mecanizado: "stroke-proc-mecanizado", armado: "stroke-proc-armado" };
const MUESTRA = { corte: "bg-proc-corte", canteado: "bg-proc-canteado", mecanizado: "bg-proc-mecanizado", armado: "bg-proc-armado" };
// Etapas nuevas (09/12, "e" + código): 4 colores más, según el código
const EXTRA = {
  COLOR: ["fill-proc-e1", "fill-proc-e2", "fill-proc-e3", "fill-proc-e4"],
  TRAZO: ["stroke-proc-e1", "stroke-proc-e2", "stroke-proc-e3", "stroke-proc-e4"],
  MUESTRA: ["bg-proc-e1", "bg-proc-e2", "bg-proc-e3", "bg-proc-e4"],
};
const deProceso = (mapa, extras, id) => mapa[id] || extras[(Number(String(id).replace(/\D/g, "")) || 0) % extras.length];
const colorProc = (id) => deProceso(COLOR, EXTRA.COLOR, id);
const trazoProc = (id) => deProceso(TRAZO, EXTRA.TRAZO, id);
export const muestraProc = (id) => deProceso(MUESTRA, EXTRA.MUESTRA, id);
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const DIA_MS = 86400000;
export const sumarDias = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10);
const diaSemana = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const diaMes = (iso) => { const [, m, d] = String(iso).split("-"); return `${Number(d)}/${Number(m)}`; };
export const estadoDe = (q) => (q.tarde ? "tarde" : q.corrido ? "corrido" : q.completo ? "completo" : "pendiente");
const CONTORNO = { tarde: "stroke-gypi-red", corrido: "stroke-proc-margen" };

/** Los pedazos de [a, b] que caen en días de trabajo (huecos = días sin trabajo en x). */
export function tramosEnTrabajo(huecos) {
  return (a, b) => {
    const out = [];
    let ini = a;
    for (const [h0, h1] of huecos) {
      if (h1 <= ini || h0 >= b) continue;
      if (h0 > ini) out.push([ini, h0]);
      ini = Math.max(ini, h1);
    }
    if (b > ini) out.push([ini, b]);
    return out.length ? out : [[a, b]];
  };
}

// Barra de un proceso con sus horas al lado (la misma en las dos formas)
export function hacerBarra({ desde, finVentana, x, px, xHoy, tramosX }) {
  return function barra(q, etapa, dy = 0) {
    if (q.hasta < desde) return null; // queda antes de lo que se ve
    const x0 = q.desde < desde ? 0 : Math.min(finVentana, x(q.desde) + q.ini * px);
    const x1 = Math.min(finVentana, x(q.hasta) + q.fin * px);
    const estado = estadoDe(q);
    // Lo ya pasado (desde que arrancó hasta hoy) como una línea finita (Tadeo,
    // 01/11); lo que falta, lleno. Los días sin trabajo quedan vacíos.
    const corte = q.completo ? x1 : Math.min(Math.max(x0, xHoy), x1);
    const pasado = corte > x0 ? tramosX(x0, corte) : [];
    // Empezado pero esperando su turno (Tadeo, 05/11): de hoy hasta que se
    // vuelve a trabajar, línea punteada; lleno solo cuando se trabaja
    const xTrabaja = q.trabajaDesde && !q.completo ? Math.min(x1, Math.max(corte, q.trabajaDesde < desde ? 0 : Math.min(finVentana, x(q.trabajaDesde) + (q.trabajaIni || 0) * px))) : corte;
    const espera = xTrabaja > corte ? tramosX(corte, xTrabaja) : [];
    const futuro = x1 > xTrabaja ? tramosX(xTrabaja, Math.max(xTrabaja + 3, x1)) : [];
    const contorno = futuro.length ? futuro : tramosX(x0, Math.max(x0 + 3, x1));
    return (
      <>
        {pasado.map(([a, b], i) => <rect key={`p${i}`} data-pasado={i === 0 ? etapa : undefined} x={a} y={BARRA.y + dy + (BARRA.alto - LINEA) / 2} width={Math.max(1, b - a)} height={LINEA} rx={2} className={colorProc(etapa)} />)}
        {espera.map(([a, b], i) => <line key={`e${i}`} data-espera={i === 0 ? etapa : undefined} x1={a} x2={b} y1={BARRA.y + dy + BARRA.alto / 2} y2={BARRA.y + dy + BARRA.alto / 2} strokeWidth={LINEA} strokeDasharray="4 6" className={trazoProc(etapa)} />)}
        {futuro.map(([a, b], i) => <rect key={`f${i}`} data-falta={i === 0 ? etapa : undefined} x={a} y={BARRA.y + dy} width={Math.max(3, b - a)} height={BARRA.alto} rx={3} className={colorProc(etapa)} />)}
        {(q.hechos || []).map((h, i) => {
          // Retrabajo terminado: de cuándo se cargó a cuándo se terminó
          const a = h.fecha < desde ? 0 : Math.min(finVentana, x(h.fecha) + h.frac * px);
          const b = h.hastaFecha < desde ? 0 : Math.min(finVentana, x(h.hastaFecha) + h.hastaFrac * px);
          return b >= a ? <rect key={i} data-retrabajo-hecho={etapa} x={a} y={BARRA.y + dy} width={Math.max(3, b - a)} height={BARRA.alto} rx={3} className="fill-gypi-red" fillOpacity={0.6} /> : null;
        })}
        {q.retrabajo > 0 && q.retrabajoDesde && (() => {
          // Retrabajo (147): la parte final de la barra, en rojo
          const xr = q.retrabajoDesde < desde ? 0 : Math.min(finVentana, x(q.retrabajoDesde) + (q.retrabajoIni || 0) * px);
          return x1 > xr ? tramosX(xr, x1).map(([a, b], i) => <rect key={`r${i}`} data-retrabajo={i === 0 ? etapa : undefined} x={a} y={BARRA.y + dy} width={Math.max(3, b - a)} height={BARRA.alto} rx={3} className="fill-gypi-red" />) : null;
        })()}
        {contorno.map(([a, b], i) => (
          <rect key={`c${i}`} data-proceso={i === 0 ? etapa : undefined} data-estado={i === 0 ? estado : undefined} x={a} y={BARRA.y + dy} width={Math.max(3, b - a)} height={BARRA.alto} rx={3}
            className={CONTORNO[estado] || undefined} fill="transparent" strokeWidth={CONTORNO[estado] ? 3 : 0} strokeDasharray={estado === "corrido" ? "6 3" : undefined} />
        ))}
        <text x={Math.max(x0, x1) + 6} y={18 + dy} className={`text-[13px] font-bold ${q.tarde ? "fill-gypi-red" : "fill-gypi-text"}`}>
          {q.completo ? "✓" : fmtH(q.horas)}{q.personas && !q.completo ? ` · 👷 ${q.personas}` : ""}{q.manual && !q.completo ? " ⏱" : ""}{q.retrabajo > 0 ? ` 🔁 ${fmtH(q.retrabajo)}` : ""}{q.tarde ? " ⚠" : q.corrido ? " ↪" : ""}
        </text>
      </>
    );
  };
}

/** La fila de las fechas en las tres vistas (días, semanas y mes). */
export function cabecerasGantt({ semanas, xSem, anchoSem, x, px, hoy, desde, totalDias, laborable, feriados }) {
  const cabeceraSemanas = semanas.map((s) => (
    <g key={s.inicio}>
      {s.actual && <rect x={xSem(s)} y={0} width={anchoSem(s)} height={CAB} className="fill-gypi-amber" fillOpacity={0.15} />}
      <rect x={xSem(s)} y={0} width={1} height={CAB} className="fill-gypi-border" />
      <text x={xSem(s) + anchoSem(s) / 2} y={19} textAnchor="middle" className={`text-[14px] font-bold ${s.actual ? "fill-gypi-text" : "fill-gypi-dim"}`}>{s.numero != null ? `S${s.numero}` : diaMes(s.inicio)}</text>
      {s.numero != null && <text x={xSem(s) + anchoSem(s) / 2} y={37} textAnchor="middle" className="text-[13px] fill-gypi-mute">{diaMes(s.inicio)}</text>}
    </g>
  ));
  // Por días: arriba la semana, abajo cada día (sábado y domingo más claros;
  // con lugar, el nombre del día y la fecha)
  const conNombre = px >= 80;
  const cabeceraDias = semanas.map((s) => (
    <g key={s.inicio}>
      {s.actual && <rect x={xSem(s)} y={0} width={anchoSem(s)} height={20} className="fill-gypi-amber" fillOpacity={0.15} />}
      <rect x={xSem(s)} y={0} width={1} height={CAB} className="fill-gypi-border" />
      <text x={xSem(s) + 6} y={16} className={`text-[14px] font-bold ${s.actual ? "fill-gypi-text" : "fill-gypi-dim"}`}>
        {s.numero != null ? `S${s.numero} · ${diaMes(s.inicio)}` : diaMes(s.inicio)}
      </text>
      {Array.from({ length: diasDesde(s.desde, s.hasta) }, (_, d) => {
        const dia = sumarDias(s.desde, d);
        const finde = !laborable(dia);
        return (
          <g key={dia}>
            {dia === hoy && <rect x={x(dia)} y={21} width={px} height={CAB - 21} className="fill-gypi-amber" fillOpacity={0.35} />}
            {conNombre && d > 0 && <rect x={x(dia)} y={21} width={1} height={CAB - 21} className="fill-gypi-border" />}
            <text x={x(dia) + px / 2} y={39} textAnchor="middle" className={`text-[14px] ${finde ? "fill-gypi-mute" : "fill-gypi-text font-bold"}`}>
              {conNombre ? `${feriados.has(dia) ? "Feriado" : DIAS[diaSemana(dia)]} ${diaMes(dia)}` : Number(dia.slice(8))}
            </text>
          </g>
        );
      })}
    </g>
  ));
  // Por mes: el nombre de cada mes y, abajo, el número de semana
  const meses = [];
  for (let d = 0; d < totalDias; d++) {
    const f = sumarDias(desde, d);
    if (d === 0 || f.endsWith("-01")) meses.push({ f, x: d * px });
  }
  const cabeceraMes = (
    <g>
      {meses.map((m, i) => {
        const fin = meses[i + 1]?.x ?? totalDias * px;
        const actual = hoy.slice(0, 7) === m.f.slice(0, 7);
        return (
          <g key={m.f}>
            {actual && <rect x={m.x} y={0} width={fin - m.x} height={20} className="fill-gypi-amber" fillOpacity={0.15} />}
            <rect x={m.x} y={0} width={1} height={CAB} className="fill-gypi-border" />
            <text x={m.x + 6} y={16} className={`text-[14px] font-bold ${actual ? "fill-gypi-text" : "fill-gypi-dim"}`}>{fin - m.x > 60 ? `${MESES[Number(m.f.slice(5, 7)) - 1]} ${m.f.slice(0, 4)}` : ""}</text>
          </g>
        );
      })}
      {semanas.map((s) => s.numero != null && <text key={s.inicio} x={xSem(s) + anchoSem(s) / 2} y={38} textAnchor="middle" className="text-[13px] fill-gypi-mute">S{s.numero}</text>)}
    </g>
  );
  return { cabeceraSemanas, cabeceraDias, cabeceraMes };
}
