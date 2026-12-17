'use client';
// app/components/AvisoSinStock.jsx — Aviso al consumir sin stock (plan de
// control de inventario, parte 1; 15/12). Lo usan Retirar material, Cargar
// consumo (oficina) y Traer lo que necesita una OT. Reglas en
// app/lib/avisoSinStock.js; los datos los da POST /api/stock/revisar
// (sin grabar nada).
//
// No frena: muestra qué falta y la última vez que entró cada artículo, y deja
// seguir ("Sí, hay. Registrar igual") o volver a corregir la cantidad.
import { useState } from "react";
import { apiFetch } from "../lib/supabase";
import { faltantes, loQueHay, paraPedir, partesBarra, textoBarra, textoPedir, textoUltimoIngreso } from "../lib/avisoSinStock";
import { PedirLista } from "./PedirVarios";

const num = (n) => (Number.isFinite(Number(n)) ? Number(n).toLocaleString("es-AR", { maximumFractionDigits: 3 }) : "—");

/**
 * Pide la revisión del stock. Si algo falla (sin señal, migración), null: el
 * retiro sigue sin aviso, nunca se traba por esto.
 * @param {{ sku: string, cantidad: number }[]} renglones
 * @returns {Promise<object[]|null>}
 */
export async function pedirRevisionStock(renglones) {
  const lista = (renglones || []).filter((r) => r?.sku).map((r) => ({ sku: r.sku, cantidad: Math.abs(Number(r.cantidad) || 0) }));
  if (!lista.length) return [];
  try {
    const res = await apiFetch("/api/stock/revisar", { method: "POST", body: JSON.stringify({ renglones: lista }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok || !Array.isArray(data.revision)) return null;
    return data.revision;
  } catch {
    return null;
  }
}

/** Los artículos que faltan, o null si no falta ninguno o no se pudo revisar. */
export async function faltantesAntesDeConsumir(renglones) {
  const rev = await pedirRevisionStock(renglones);
  const f = faltantes(rev);
  return f.length ? f : null;
}

/** B1 (17/12): la foto del artículo, o un 📦 si no tiene. */
export function FotoArticulo({ url, nombre, chica = false }) {
  const lado = chica ? "w-12 h-12" : "w-16 h-16";
  return url
    ? <img src={url} alt={`Foto de ${nombre || "el artículo"}`} className={`${lado} shrink-0 rounded-xl object-cover bg-gypi-surf-hi border border-gypi-border`} loading="lazy" />
    : <span aria-hidden="true" className={`${lado} shrink-0 rounded-xl bg-gypi-surf-hi border border-gypi-border flex items-center justify-center text-[26px]`}>📦</span>;
}

/** B1 (17/12): la barra verde (hay) y roja (falta), con el titular. */
export function BarraStock({ r }) {
  const { verde, rojo, alcanza } = partesBarra(r);
  const u = r?.unidad ? ` ${r.unidad}` : "";
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between text-[12px] text-gypi-dim"><span>Según Gypi</span><span>pedís {num(r.pide)}{u}</span></div>
      <svg role="img" aria-label={textoBarra(r)} viewBox="0 0 100 4" preserveAspectRatio="none" className="h-3 w-full overflow-hidden rounded-full bg-gypi-surf-hi">
        {verde > 0 && <rect x="0" y="0" width={verde} height="4" className="fill-gypi-green" />}
        {rojo > 0 && <rect x={verde} y="0" width={rojo} height="4" className="fill-gypi-red" />}
      </svg>
      <div className={`text-[15px] font-bold ${alcanza ? "text-gypi-green" : "text-gypi-text"}`}>{textoBarra(r)}</div>
    </div>
  );
}

/** Un artículo del aviso: foto, barra y último ingreso. */
export function DetalleFalta({ r, conNombre = true }) {
  return (
    <li className="py-2 flex items-start gap-3">
      <FotoArticulo url={r.foto_url} nombre={r.nombre || r.sku} chica />
      <div className="flex-1 min-w-0 flex flex-col gap-1">
        {conNombre && <div className="text-[14px] font-bold text-gypi-text">{r.nombre || r.sku}</div>}
        <BarraStock r={r} />
        <div className={`text-[12px] ${r.ultimo_ingreso ? "text-gypi-dim" : "text-gypi-red font-semibold"}`}>📦 {textoUltimoIngreso(r)}</div>
      </div>
    </li>
  );
}

/** Una opción grande del aviso (ícono, qué hace y qué pasa). */
function Opcion({ icono, titulo, detalle, onClick, disabled, destacada = false }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className={`w-full min-h-[56px] flex items-center gap-3 p-3 rounded-xl border text-left cursor-pointer disabled:opacity-50 ${destacada ? "border-gypi-amber bg-gypi-amber/10" : "border-gypi-border bg-gypi-surface"}`}>
      <span aria-hidden="true" className="text-[24px]">{icono}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-[15px] font-bold text-gypi-text">{titulo}</span>
        <span className="block text-[13px] text-gypi-dim">{detalle}</span>
      </span>
    </button>
  );
}

/**
 * El aviso con las opciones (B1, 17/12: foto, barra hay/falta y opciones
 * grandes en lugar de dos botones iguales).
 *   ✅ Retirar solo lo que hay (si se pasa onSoloLoQueHay, hay un solo
 *      artículo y Gypi tiene algo): queda en cero.
 *   ✋ Los tengo en la mano (onSeguir): se registra igual y queda para contar.
 *   ✏️ Cambiar la cantidad (onVolver).
 *   🛒 Pedir lo que falta (B2, 17/12; si se pasa `pedir`, para quien puede
 *      pedir: jefes y oficina): abre el pedido acá mismo con la OT puesta y
 *      lo que falta de cada uno, descontando lo ya pedido. No registra el
 *      retiro: después se elige igual qué hacer con él.
 * @param {{ faltan: object[], onSeguir: () => void, onVolver: () => void, onSoloLoQueHay?: (n: number) => void, enviando?: boolean, textoSeguir?: string, pedir?: { ot?: string|null }|null }} props
 */
export default function AvisoSinStock({ faltan, onSeguir, onVolver, onSoloLoQueHay = null, enviando = false, textoSeguir = null, pedir = null }) {
  const [pidiendo, setPidiendo] = useState(false);
  const [pedido, setPedido] = useState(false);
  if (!faltan?.length) return null;
  const aPedir = pedir ? paraPedir(faltan) : [];
  const uno = faltan.length === 1;
  const r = faltan[0];
  const u = uno && r.unidad ? ` ${r.unidad}` : "";
  const hay = uno ? loQueHay(r) : 0;
  return (
    <div role="alert" aria-label="Falta stock en Gypi" className="p-3 rounded-xl border-[1.5px] bg-gypi-amber/10 border-gypi-amber/30 mb-3 flex flex-col gap-2">
      <div className="text-[15px] font-bold text-gypi-amber-ink">
        ⚠️ {uno ? "Gypi no tiene suficiente de este artículo" : `Gypi no tiene suficiente de ${faltan.length} artículos`}
      </div>
      <ul className="list-none p-0 m-0 divide-y divide-gypi-border">
        {faltan.map((x) => <DetalleFalta key={x.sku} r={x} />)}
      </ul>
      {pedido && !pidiendo && (
        <div role="status" className="text-[14px] font-semibold text-gypi-green">🛒 Pedido cargado: la oficina lo ve en Compras. Ahora elegí qué hacés con el retiro.</div>
      )}
      {pidiendo ? (
        <PedirLista titulo={`🛒 ${textoPedir(aPedir)}`} renglones={aPedir} ot={pedir?.ot || ""}
          onListo={() => setPedido(true)} onCancelar={() => setPidiendo(false)} />
      ) : (
        <div className="flex flex-col gap-2" role="group" aria-label="Qué hacés">
          {uno && onSoloLoQueHay && hay > 0 && (
            <Opcion icono="✅" titulo={`Retirar solo ${num(hay)}${u}, lo que hay`} detalle="Queda en cero, todo en orden" disabled={enviando} onClick={() => onSoloLoQueHay(hay)} />
          )}
          <Opcion icono="✋" destacada disabled={enviando} onClick={onSeguir}
            titulo={enviando ? "Registrando…" : textoSeguir || (uno ? `Los tengo en la mano: retirar ${num(r.pide)}${u}` : "Los tengo en la mano: registrar igual")}
            detalle="Queda en negativo para contarlo; avisale a la oficina si falta cargar un ingreso" />
          <Opcion icono="✏️" titulo="Cambiar la cantidad" detalle="Volver y corregir lo que vas a sacar" disabled={enviando} onClick={onVolver} />
          {aPedir.length > 0 && !pedido && (
            <Opcion icono="🛒" titulo={textoPedir(aPedir)} detalle="Cargá el pedido a Compras sin salir de acá, con la OT ya puesta" disabled={enviando} onClick={() => setPidiendo(true)} />
          )}
        </div>
      )}
    </div>
  );
}
