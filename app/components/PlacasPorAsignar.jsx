'use client';
// app/components/PlacasPorAsignar.jsx — Materiales → 🪚 Placas por asignar
// (pedido de Tadeo, 03/12). El operario registra las placas que cortó sin
// OT; acá la oficina ve, por placa, cuánto hay por asignar y el reparto que
// arma Gypi con las piezas escaneadas en Corte (avance del corte × lo que la
// OT necesita, menos lo ya asignado). Puede cambiar los números y aprieta
// "Asignar": quedan los consumos con su OT y bajan las necesidades en el MRP.
// Lo que no se asigna sigue esperando los próximos escaneos. Reglas en
// app/lib/placasPorAsignar.js; datos de /api/stock/placas.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import SelectBuscable from "./ui/SelectBuscable";
import { leerReparto } from "../lib/repartoPlacas";
import { fechaCorta } from "../lib/movimientosStock";

const num = (n) => Number(n).toLocaleString("es-AR", { maximumFractionDigits: 3 });
const pct = (n) => `${Math.round(Number(n) * 100)} %`;
const texto = (n) => String(n).replace(".", ",");

function TarjetaPlaca({ placa, onListo }) {
  const [valores, setValores] = useState(() => Object.fromEntries(placa.renglones.map((r) => [r.ot, r.propuesta ? texto(r.propuesta) : ""])));
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const u = placa.articulo?.unidad || "placas";
  const nombre = placa.articulo?.nombre || placa.sku;

  const leidos = placa.renglones.map((r) => ({ ot: r.ot, cantidad: valores[r.ot] === "" || valores[r.ot] == null ? 0 : leerReparto(valores[r.ot]) }));
  const algunoMal = leidos.some((r) => r.cantidad == null);
  const suma = Math.round(leidos.reduce((s, r) => s + (r.cantidad || 0), 0) * 10) / 10;
  const pasa = suma > placa.porAsignar + 1e-9;
  const puede = !algunoMal && !pasa && suma > 0;

  const asignar = async () => {
    setEnviando(true);
    setError(null);
    try {
      const r = await apiFetch("/api/stock/placas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accion: "asignar", sku: placa.sku, renglones: leidos.filter((x) => x.cantidad > 0) }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "No se pudo asignar");
      onListo(`${nombre}: ${num(d.asignado)} ${u} asignadas a ${d.ots?.length === 1 ? "la OT" : "las OT"} ${(d.ots || []).join(", ")}${d.quedan > 0 ? `; quedan ${num(d.quedan)} por asignar` : ""}.`);
    } catch (e) {
      setError(e.message);
      setEnviando(false);
    }
  };

  return (
    <section aria-label={`Placa ${nombre}`} className="mb-3 p-3 rounded-[10px] border border-gypi-border bg-gypi-surface">
      <h3 className="m-0 text-[15px] font-bold">{nombre}</h3>
      <div className="text-[12px] text-gypi-dim mb-2">
        {placa.sku} · por asignar: <b className="text-gypi-text">{num(placa.porAsignar)} {u}</b>
        {" "}({placa.cortes.map((c) => `${num(c.cantidad)} el ${fechaCorta(c.fecha)}${c.empleado ? ` por ${c.empleado}` : ""}`).join(" · ")})
      </div>
      {!placa.renglones.length ? (
        <div className="text-[13px] text-gypi-dim">
          Ninguna OT que necesite esta placa tiene piezas nuevas escaneadas en Corte. Queda esperando los próximos escaneos.
        </div>
      ) : (
        <table className="w-full text-[13px] border-collapse">
          <thead>
            <tr className="text-left text-[12px] text-gypi-dim">
              <th className="font-semibold py-1">OT</th>
              <th className="font-semibold py-1 text-right">Corte</th>
              <th className="font-semibold py-1 text-right">Le toca</th>
              <th className="font-semibold py-1 text-right">Ya tiene</th>
              <th className="font-semibold py-1 text-right">Asignar</th>
            </tr>
          </thead>
          <tbody>
            {placa.renglones.map((r) => (
              <tr key={r.ot} className="border-t border-gypi-border">
                <td className="py-1.5 font-semibold">{r.ot}</td>
                <td className="py-1.5 text-right" title={`${r.cortadas} de ${r.piezas} piezas`}>{pct(r.avance)}</td>
                <td className="py-1.5 text-right" title={`Necesita ${num(r.necesidad)}`}>{num(r.leToca)} de {num(r.necesidad)}</td>
                <td className="py-1.5 text-right">{num(r.asignado)}</td>
                <td className="py-1.5 text-right">
                  <input className="g-input w-[80px] text-right" inputMode="decimal" value={valores[r.ot] ?? ""} placeholder="0"
                    aria-label={`${nombre} para la OT ${r.ot}`} onChange={(e) => setValores((v) => ({ ...v, [r.ot]: e.target.value }))} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {placa.sinEscaneos?.length > 0 && (
        <div className="mt-2 text-[12px] text-gypi-dim">
          También la necesita{placa.sinEscaneos.length === 1 ? " la OT" : "n las OT"} {placa.sinEscaneos.join(", ")}, pero no tiene{placa.sinEscaneos.length === 1 ? "" : "n"} piezas de esta placa cargadas en Gypi.
        </div>
      )}
      {placa.renglones.length > 0 && (
        <>
          <div className={`mt-2 text-[13px] ${pasa || algunoMal ? "text-gypi-red" : "text-gypi-dim"}`} role="status">
            {algunoMal ? "Revisá los números." : pasa ? `Suman ${num(suma)}: hay solo ${num(placa.porAsignar)} por asignar.` : `Asignás ${num(suma)} de ${num(placa.porAsignar)} ${u}${suma < placa.porAsignar ? `; el resto (${num(Math.round((placa.porAsignar - suma) * 1000) / 1000)}) espera los próximos escaneos` : ""}.`}
          </div>
          {error && <div role="alert" className="mt-2 text-[13px] text-gypi-red">{error}</div>}
          <button onClick={asignar} disabled={enviando || !puede} className="g-btn g-btn-primary mt-3">
            {enviando ? "Asignando…" : "Asignar"}
          </button>
        </>
      )}
    </section>
  );
}

function MaterialSinPlaca({ m, catalogo, onListo }) {
  const [sku, setSku] = useState("");
  const [error, setError] = useState(null);
  const lista = m.opciones?.length ? m.opciones : catalogo;
  const elegir = async (valor) => {
    setSku(valor);
    if (!valor) return;
    setError(null);
    try {
      const r = await apiFetch("/api/stock/placas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accion: "elegir", material: m.material, sku: valor }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "No se pudo guardar");
      onListo(`Listo: ${m.material} es ${lista.find((a) => a.sku === valor)?.nombre || valor}.`);
    } catch (e) {
      setError(e.message);
    }
  };
  return (
    <li className="flex flex-col gap-1">
      <div className="text-[14px]"><b>{m.material}</b> <span className="text-gypi-dim text-[12px]">(OT {m.ot})</span></div>
      <SelectBuscable value={sku} onChange={(e) => elegir(e.target.value)} aria-label={`Placa para ${m.material}`}>
        <option value="">{m.opciones?.length ? "Elegí cuál es" : "No encontré una parecida: elegí cuál es"}</option>
        {lista.map((a) => <option key={a.sku} value={a.sku}>{a.nombre || a.sku}</option>)}
      </SelectBuscable>
      {error && <div role="alert" className="text-[12px] text-gypi-red">{error}</div>}
    </li>
  );
}

export default function PlacasPorAsignar() {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [vuelta, setVuelta] = useState(0);

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const r = await apiFetch("/api/stock/placas");
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "No se pudieron leer las placas por asignar");
      setDatos(d);
      setVuelta((v) => v + 1);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const listo = (t) => { setAviso(t); cargar(); };
  // Un material sin placa se elige una sola vez aunque esté en varias OT
  const materiales = [...new Map((datos?.materiales || []).map((m) => [m.material.toUpperCase(), m])).values()];

  return (
    <div className="flex-1 overflow-y-auto px-[18px] pb-28 text-gypi-text">
      <p className="m-0 mb-3 text-[13px] text-gypi-dim">
        Placas que el operario cortó sin OT. Gypi las reparte según las piezas escaneadas en Corte: a cada OT le toca lo que
        necesita de esa placa por cuánto avanzó su corte, menos lo que ya tiene. Revisá los números y apretá Asignar: queda
        como consumo de cada OT en el MRP.
      </p>
      {aviso && <div role="status" className="p-3 mb-3 rounded-[10px] bg-gypi-green/10 text-gypi-green text-[14px]">{aviso}</div>}
      {error && <div role="alert" className="p-3 mb-3 rounded-[10px] bg-gypi-red/10 text-gypi-red text-[14px]">{error}</div>}
      {!datos && !error && <div className="text-[14px] text-gypi-dim">Calculando el reparto…</div>}
      {datos?.sinEtapaCorte && (
        <div className="p-3 mb-3 rounded-[10px] bg-gypi-amber/10 text-gypi-amber-ink text-[13px]">No encontré la etapa de Corte entre las que se escanean por pieza (Configuración → Etapas).</div>
      )}
      {materiales.length > 0 && (
        <section aria-label="Materiales sin placa" className="mb-3 p-3 rounded-[10px] border border-gypi-amber bg-gypi-amber/5">
          <h3 className="m-0 mb-1 text-[15px] font-bold">¿Qué placa es cada material?</h3>
          <p className="m-0 mb-2 text-[12px] text-gypi-dim">
            Estos materiales de las piezas no coinciden con una sola placa del MRP. Elegila una vez y Gypi se acuerda.
            {datos?.falta225 ? " (Para que se acuerde falta correr la migración 225.)" : ""}
          </p>
          <ul className="list-none p-0 m-0 flex flex-col gap-3">
            {materiales.map((m) => <MaterialSinPlaca key={`${m.material}-${vuelta}`} m={m} catalogo={datos.catalogo || []} onListo={listo} />)}
          </ul>
        </section>
      )}
      {datos && !datos.placas.length && <div className="text-[14px] text-gypi-dim">No hay placas por asignar.</div>}
      {datos?.placas.map((p) => <TarjetaPlaca key={`${p.sku}-${vuelta}`} placa={p} onListo={listo} />)}
    </div>
  );
}
