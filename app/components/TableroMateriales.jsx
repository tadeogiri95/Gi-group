'use client';
// app/components/TableroMateriales.jsx — B3 (auditoría 17/12): el inicio de
// Materiales como tablero, arriba de la lista de Stock.
//   Cuatro botones grandes: 📦 Retirar, 📥 Ingresar (la oficina; el resto
//   ↩️ Devolver), 🔢 Contar y 🛒 Pedir (quien puede pedir; va a Compras).
//   🩺 La salud del inventario en un anillo (solo la oficina).
//   Cuatro números de colores que se tocan: en negativo, urgentes, por
//   llegar esta semana y días sin contar.
//   "Para arreglar primero": los más en negativo y los urgentes, con foto y barra.
// Reglas en app/lib/tableroMateriales.js; los movimientos, el mismo 📦 Mover
// stock de todas las pantallas (MoverStock.jsx).
import { useEffect, useMemo, useState } from "react";
import { sb, apiFetch } from "../lib/supabase";
import { BotonMoverStock } from "./MoverStock";
import { FotoArticulo } from "./AvisoSinStock";
import RecordatorioConteo from "./RecordatorioConteo";
import { semanaDeReferencia } from "./SaludInventario";
import { esGestionStock } from "../lib/moverStock";
import { useApagado } from "../hooks/useApagado";
import { puedePedir } from "../lib/compras";
import { METAS, semaforo } from "../lib/saludInventario";
import { contadoresMateriales, paraArreglarPrimero, porLlegar, textoSinContar } from "../lib/tableroMateriales";

const hoyLocal = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });

/** Un botón grande del tablero (ícono arriba, nombre abajo). */
function Accion({ icono, nombre, onClick }) {
  return (
    <button type="button" onClick={onClick}
      className="min-h-[76px] flex flex-col items-center justify-center gap-1 p-2 rounded-2xl border border-gypi-border bg-gypi-surface cursor-pointer font-body">
      <span aria-hidden="true" className="text-[28px] leading-none">{icono}</span>
      <span className="text-[14px] font-bold text-gypi-text">{nombre}</span>
    </button>
  );
}

const COLOR_NUMERO = {
  rojo: "bg-gypi-red text-white",
  ambar: "bg-gypi-amber text-gypi-on-amber",
  cyan: "bg-gypi-cyan text-white",
  verde: "bg-gypi-green text-white",
};

/** Un número de color que se toca. */
function Numero({ valor, texto, color, onClick }) {
  return (
    <button type="button" onClick={onClick} disabled={!onClick}
      className={`min-h-[92px] flex flex-col justify-between p-3 rounded-2xl border-none text-left cursor-pointer disabled:cursor-default font-body ${COLOR_NUMERO[color]}`}>
      <span className="text-[30px] font-bold leading-none tabular-nums">{valor}</span>
      <span className="text-[14px] font-semibold">{texto}</span>
    </button>
  );
}

/** El anillo de la salud (exactitud de los conteos). */
function Anillo({ pct }) {
  const v = pct === null || pct === undefined ? 0 : Math.max(0, Math.min(100, pct));
  const largo = 2 * Math.PI * 15.9;
  const sem = semaforo("exactitud", pct);
  const trazo = sem === "verde" ? "stroke-gypi-green" : sem === "rojo" ? "stroke-gypi-red" : "stroke-gypi-amber";
  return (
    <div role="img" aria-label={pct === null || pct === undefined ? "Sin conteos todavía" : `${pct}% de los conteos coinciden`} className="relative w-[72px] h-[72px] shrink-0">
      <svg viewBox="0 0 36 36" className="w-full h-full" aria-hidden="true">
        <circle cx="18" cy="18" r="15.9" fill="none" strokeWidth="3.5" className="stroke-gypi-surf-hi" />
        <circle cx="18" cy="18" r="15.9" fill="none" strokeWidth="3.5" strokeLinecap="round" className={trazo}
          strokeDasharray={`${(v / 100) * largo} ${largo}`} transform="rotate(-90 18 18)" />
      </svg>
      <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center text-[17px] font-bold text-gypi-text tabular-nums">{pct === null || pct === undefined ? "—" : `${pct}%`}</span>
    </div>
  );
}

const RELLENO = { rojo: "fill-gypi-red", ambar: "fill-gypi-amber", verde: "fill-gypi-green", gris: "fill-gypi-surf-hi" };

/** B4 (17/12): la barra de un artículo de la lista de Stock (estadoArticulo). */
export function BarraArticulo({ estado }) {
  const ancho = estado.tono === "rojo" ? 100 : estado.verde;
  return (
    <svg role="img" aria-label={estado.texto} viewBox="0 0 100 4" preserveAspectRatio="none" className="h-1.5 w-full rounded-full bg-gypi-surf-hi">
      {ancho > 0 && <rect x="0" y="0" width={ancho} height="4" className={RELLENO[estado.tono]} />}
    </svg>
  );
}

/** Un renglón de "Para arreglar primero". */
function Arreglar({ f, onClick }) {
  const rojo = f.tipo === "negativo";
  return (
    <li>
      <button type="button" onClick={onClick}
        className="w-full flex items-center gap-3 p-2 rounded-2xl border border-gypi-border bg-gypi-surface text-left cursor-pointer font-body">
        <FotoArticulo url={f.foto_url} nombre={f.nombre} chica />
        <span className="flex-1 min-w-0 flex flex-col gap-1">
          <span className="text-[14px] font-bold text-gypi-text truncate">{f.nombre}</span>
          <svg role="img" aria-label={rojo ? "En negativo" : `Hay ${f.verde}% de lo que hace falta`} viewBox="0 0 100 4" preserveAspectRatio="none" className="h-2 w-full rounded-full bg-gypi-surf-hi">
            {rojo ? <rect x="0" y="0" width="100" height="4" className="fill-gypi-red" />
              : f.verde > 0 && <rect x="0" y="0" width={f.verde} height="4" className="fill-gypi-amber" />}
          </svg>
        </span>
        <span className={`shrink-0 px-2 py-1 rounded-full text-[13px] font-bold tabular-nums ${rojo ? "bg-gypi-red/10 text-gypi-red" : "bg-gypi-amber/10 text-gypi-amber-ink"}`}>{f.texto}</span>
      </button>
    </li>
  );
}

/**
 * @param {{ usuario: object, empresaId: string|null, articulos: object[], cargando?: boolean,
 *   onTanda?: (tipo: string) => void, onFiltro: (filtro: "negativos"|"urgentes") => void,
 *   onFicha: (a: object) => void, onAbrir?: ((pestana: string) => boolean)|null }} props
 * onAbrir abre otra pestaña de Materiales (Compras, Stock a revisar); devuelve false si no está.
 */
export default function TableroMateriales({ usuario, empresaId, articulos, cargando = false, onTanda = null, onFiltro, onFicha, onAbrir = null }) {
  const oficina = esGestionStock(usuario?.rol);
  const pide = puedePedir(usuario?.rol) && onAbrir;
  const sinOrdenes = useApagado("ordenes_compra");
  const [salud, setSalud] = useState(null);
  const [llegan, setLlegan] = useState(null);

  useEffect(() => {
    if (!oficina) return undefined;
    let vivo = true;
    apiFetch("/api/stock/salud")
      .then((r) => r.json().catch(() => ({})))
      .then((j) => { if (vivo && j?.ok) setSalud(j); })
      .catch(() => {});
    if (!sinOrdenes) sb.get("ordenes_compra?estado=in.(enviada,recibida_parcial)&select=id,estado,fecha_prometida&limit=1000")
      .then((filas) => { if (vivo) setLlegan(porLlegar(filas || [], hoyLocal())); })
      .catch(() => {});
    return () => { vivo = false; };
  }, [oficina, sinOrdenes]);

  const cuenta = useMemo(() => contadoresMateriales(articulos), [articulos]);
  const primero = useMemo(() => paraArreglarPrimero(articulos), [articulos]);
  const semana = salud ? semanaDeReferencia(salud.semanas) : null;
  const dias = salud?.actual?.dias_sin_contar;
  const abrir = (p) => (onAbrir ? onAbrir(p) : false);

  return (
    <section aria-label="Tablero de materiales" className="mb-4 flex flex-col gap-3">
      <div className="grid grid-cols-4 gap-2">
        <BotonMoverStock usuario={usuario} empresaId={empresaId} directo="retiro" boton={(a) => <Accion icono="📦" nombre="Retirar" onClick={a} />} />
        {oficina && onTanda
          ? <Accion icono="📥" nombre="Ingresar" onClick={() => onTanda("ingreso")} />
          : <BotonMoverStock usuario={usuario} empresaId={empresaId} directo="devolucion" boton={(a) => <Accion icono="↩️" nombre="Devolver" onClick={a} />} />}
        <BotonMoverStock usuario={usuario} empresaId={empresaId} directo="conteo" boton={(a) => <Accion icono="🔢" nombre="Contar" onClick={a} />} />
        {pide
          ? <Accion icono="🛒" nombre="Pedir" onClick={() => abrir("compras")} />
          : <BotonMoverStock usuario={usuario} empresaId={empresaId} onTanda={onTanda} boton={(a) => <Accion icono="➕" nombre="Más" onClick={a} />} />}
      </div>
      {pide && (
        <BotonMoverStock usuario={usuario} empresaId={empresaId} onTanda={onTanda} boton={(a) => (
          <button type="button" onClick={a} className="self-start -mt-1 min-h-[44px] p-0 bg-transparent border-none text-[13px] font-semibold text-gypi-amber-ink cursor-pointer font-body">
            📦 Más movimientos (devolución, consumo en tanda, ajuste, placas, remito)
          </button>
        )} />
      )}

      {/* B5 (17/12): el recordatorio de conteo del día */}
      <RecordatorioConteo usuario={usuario} empresaId={empresaId} />

      {oficina && semana && (
        <div className="flex items-center gap-3 p-3 rounded-2xl border border-gypi-border bg-gypi-surface">
          <Anillo pct={semana.exactitud} />
          <div className="flex-1 min-w-0">
            <div className="text-[15px] font-bold text-gypi-text">🩺 Salud del inventario</div>
            <div className="text-[13px] text-gypi-dim">Conteos que coinciden · meta {METAS.exactitud.meta}%</div>
            <div className="text-[13px] text-gypi-dim">
              Esta semana: {semana.conteos ?? 0} {semana.conteos === 1 ? "conteo" : "conteos"}
              {semana.con_ot !== null && semana.con_ot !== undefined ? ` · ${semana.con_ot}% de retiros con OT` : ""}
            </div>
          </div>
        </div>
      )}

      {!cargando && (
        <div className="grid grid-cols-2 gap-2">
          <Numero color="rojo" valor={cuenta.negativos} texto="en negativo · arreglar"
            onClick={() => { if (!(oficina && abrir("stock-a-revisar"))) onFiltro("negativos"); }} />
          <Numero color="ambar" valor={cuenta.urgentes} texto="urgentes · pedir" onClick={() => onFiltro("urgentes")} />
          {oficina && llegan && !sinOrdenes && (
            <Numero color="cyan" valor={llegan.total} texto={llegan.atrasadas ? `por llegar esta semana (${llegan.atrasadas} atrasadas)` : "por llegar esta semana"}
              onClick={onAbrir ? () => abrir("compras") : null} />
          )}
          {oficina && salud && (
            <BotonMoverStock usuario={usuario} empresaId={empresaId} directo="conteo" boton={(a) => (
              <Numero color={dias !== null && dias !== undefined && dias < 7 ? "verde" : "rojo"} valor={dias === null || dias === undefined ? "—" : dias === 0 ? "✓" : dias}
                texto={textoSinContar(dias)} onClick={a} />
            )} />
          )}
        </div>
      )}

      {primero.length > 0 && (
        <div>
          <h3 className="m-0 mb-2 text-[13px] font-bold tracking-wide uppercase text-gypi-dim">Para arreglar primero</h3>
          <ul aria-label="Para arreglar primero" className="list-none p-0 m-0 flex flex-col gap-2">
            {primero.map((f) => <Arreglar key={f.sku} f={f} onClick={() => onFicha(articulos.find((a) => a.sku === f.sku) || f)} />)}
          </ul>
        </div>
      )}
    </section>
  );
}
