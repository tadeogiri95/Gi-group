'use client';
// app/components/PlacasCortadas.jsx — 🪚 Placas cortadas entre varias OT
// (pedido de Tadeo, 27/11; carga del día, 30/11). El operario carga todas las
// placas que cortó en el día (escaneando el rótulo o buscándolas), cada una
// con su cantidad, y marca una sola vez todas las OT que estuvo cortando.
// Gypi reparte cada placa solo entre las OT marcadas que la necesitan, según
// lo que le falta a cada una (app/lib/repartoPlacas.js), con un decimal. Si
// ninguna OT marcada necesita una placa, queda en rojo y hay que ponerle a
// mano a qué OT va. Cada número se puede cambiar antes de confirmar, siempre
// que cada placa sume lo cortado. Se guarda un retiro por placa y OT, todos
// juntos o ninguno (registrar_varios), con la fecha elegida, y llegan al MRP
// y al costo de cada OT igual que los retiros de siempre. Sirve igual para
// una sola placa.
import { useCallback, useMemo, useState } from "react";
import { sb, sbGetAll, apiFetch } from "../lib/supabase";
import Modal from "./ui/Modal";
import EscanerCodigo, { escanerDisponible } from "./EscanerCodigo";
import ElegirOtCarga, { filtrarOts } from "./ElegirOtCarga";
import { filtrarArticulos, leerQrArticulo, cantidadTexto, buscarArticuloPorSku } from "../lib/stock";
import { leerCantidadMovimiento, hoyMovimiento, fechaCorta } from "../lib/movimientosStock";
import { claseMaterialMrp } from "../lib/materialMrp";
import { pendientesPorOt, otsConFalta, sumaReparto, repartoValido, leerReparto, repartoDelDia, otsQueLaNecesitan, notaCorteDia } from "../lib/repartoPlacas";
import { useOts } from "../hooks/useOts";
import { otCompleta, textoOt } from "../lib/nombreOt";
import SeleccionarTodos from "./ui/SeleccionarTodos";

const MAX_VISIBLES = 30;
const CAMPOS = "sku,nombre,unidad,division,familia,activo";
const esPlaca = (a) => ["placa", "fondo"].includes(claseMaterialMrp(a));
const decimalTexto = (n) => String(n).replace(".", ",");
const aDecima = (t) => { const n = leerCantidadMovimiento(t); return n ? Math.round(n * 10) / 10 : null; };
const nombrePlaca = (a) => a?.nombre || a?.sku || "";

export default function PlacasCortadas({ empresaId, onClose, onVolver = null }) {
  const porOt = useOts();
  const [paso, setPaso] = useState("placas"); // placas | ots | otra-ot | reparto | hecho
  const [fecha, setFecha] = useState(""); // vacío = hoy
  const [placas, setPlacas] = useState([]); // [{ art, total }] en el orden en que se cargaron
  const [pendientes, setPendientes] = useState({}); // sku → Map ot → { necesario, retirado, falta } (null = buscando)
  const [lista, setLista] = useState(null);
  const [texto, setTexto] = useState("");
  const [escaneando, setEscaneando] = useState(escanerDisponible());
  const [aviso, setAviso] = useState(null);
  const [marcadas, setMarcadas] = useState([]); // OT del corte, en orden
  const [buscaOt, setBuscaOt] = useState(""); // buscador de OT (30/11)
  const [valores, setValores] = useState({}); // sku → { ot → texto editable }
  const [sinAsignar, setSinAsignar] = useState({}); // sku → true si ninguna OT marcada la necesita
  const [todas, setTodas] = useState({}); // sku → true para repartir también entre las otras OT marcadas
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const [hecho, setHecho] = useState(null);

  const asegurarLista = useCallback(async () => {
    if (lista) return lista;
    const { data } = await sbGetAll(`articulos_stock?activo=eq.true&select=${CAMPOS}&order=sku.asc`, { maxFilas: 20000 });
    const solo = (data || []).filter(esPlaca);
    setLista(solo);
    return solo;
  }, [lista]);

  const agregarPlaca = useCallback(async (a) => {
    setTexto("");
    setError(null);
    if (placas.some((p) => p.art.sku === a.sku)) { setAviso(`${nombrePlaca(a)} ya está en la lista: cambiá la cantidad.`); return; }
    setAviso(esPlaca(a) ? null : `Ojo: ${nombrePlaca(a)} no parece una placa. Para herrajes y accesorios usá Retirar material.`);
    setPlacas((ps) => [...ps, { art: a, total: "" }]);
    setPendientes((p) => ({ ...p, [a.sku]: null }));
    const sku = encodeURIComponent(a.sku);
    // Sin las migraciones 107/108 no hay tablas: la placa queda para asignar a mano
    const [nec, movs] = await Promise.all([
      sbGetAll(`necesidades_stock?empresa_id=eq.${empresaId}&sku=eq.${sku}&select=ot,cantidad,fecha,obra_terminada`, { maxFilas: 20000 }).then((r) => r.data || []).catch(() => []),
      sbGetAll(`movimientos_stock?empresa_id=eq.${empresaId}&sku=eq.${sku}&anulado=eq.false&tipo=in.(consumo,devolucion)&ot=not.is.null&select=ot,cantidad,tipo,anulado`, { maxFilas: 20000 }).then((r) => r.data || []).catch(() => []),
    ]);
    setPendientes((p) => ({ ...p, [a.sku]: pendientesPorOt(nec, movs) }));
  }, [empresaId, placas]);

  const sacarPlaca = (sku) => {
    setPlacas((ps) => ps.filter((p) => p.art.sku !== sku));
    setAviso(null);
  };

  const alEscanear = async (codigo) => {
    const sku = leerQrArticulo(codigo);
    if (!sku) { setAviso("Ese QR no es de un artículo."); return; }
    try {
      const a = await buscarArticuloPorSku((p) => sb.get(p), sku, CAMPOS);
      if (!a) { setAviso(`El código ${sku} no está en el stock. Puede que falte sincronizar la planilla.`); return; }
      if (a.activo === false) { setAviso("Ese artículo ya no está en la planilla MRP."); return; }
      agregarPlaca(a);
    } catch {
      setAviso("No se pudo leer el stock. Probá de nuevo.");
    }
  };

  const filtrados = useMemo(() => (texto.trim() ? filtrarArticulos(lista || [], { texto }) : []), [lista, texto]);

  const placasOk = placas.length > 0 && placas.every((p) => aDecima(p.total) != null);
  const buscando = placas.some((p) => pendientes[p.art.sku] === null);

  // Las OT activas que todavía necesitan alguna de las placas (las terminadas no),
  // con las placas que necesita cada una; primero la que las necesita antes
  const sugeridas = useMemo(() => {
    const activa = (ot) => { const p = porOt.get(String(ot)); return !p?.estado || p.estado === "activo"; };
    const por = new Map();
    for (const p of placas) {
      for (const f of otsConFalta(pendientes[p.art.sku])) {
        if (!activa(f.ot)) continue;
        const s = por.get(f.ot) || { ot: f.ot, fecha: f.fecha, placas: [] };
        if (f.fecha && (!s.fecha || f.fecha < s.fecha)) s.fecha = f.fecha;
        s.placas.push(nombrePlaca(p.art));
        por.set(f.ot, s);
      }
    }
    return [...por.values()].sort((a, b) => String(a.fecha || "9999").localeCompare(String(b.fecha || "9999")) || String(a.ot).localeCompare(String(b.ot), "es", { numeric: true }));
  }, [placas, pendientes, porOt]);

  // Buscador (30/11): con muchas OT, escribir el número, el cliente o la obra
  // achica la lista. Las marcadas quedan siempre a la vista.
  const coinciden = useMemo(() => (buscaOt.trim()
    ? new Set(filtrarOts(sugeridas.map((f) => otCompleta(f.ot, porOt)), buscaOt).map((p) => String(p.ot)))
    : null), [sugeridas, buscaOt, porOt]);
  const visibles = coinciden ? sugeridas.filter((f) => coinciden.has(f.ot) || marcadas.includes(f.ot)) : sugeridas;
  const extras = marcadas.filter((ot) => !sugeridas.some((s) => s.ot === ot));

  const alternar = (ot) => setMarcadas((m) => (m.includes(ot) ? m.filter((x) => x !== ot) : [...m, ot]));

  // Gypi propone el reparto de todas las placas al pasar a revisarlo
  const proponer = useCallback((skus = null) => {
    const datos = placas.filter((p) => !skus || skus.includes(p.art.sku)).map((p) => ({ sku: p.art.sku, total: aDecima(p.total) }));
    const rep = repartoDelDia(datos, marcadas, (sku) => pendientes[sku]);
    setValores((v) => ({ ...v, ...Object.fromEntries(rep.map((r) => [r.sku, Object.fromEntries(r.reparto.map((x) => [x.ot, r.sinAsignar ? "" : decimalTexto(x.cantidad)]))])) }));
    setSinAsignar((s) => ({ ...s, ...Object.fromEntries(rep.map((r) => [r.sku, r.sinAsignar])) }));
  }, [placas, marcadas, pendientes]);

  const verReparto = () => { setTodas({}); proponer(); setPaso("reparto"); };

  // Las OT de cada placa en el reparto: las marcadas que la necesitan; si
  // ninguna la necesita (o el operario lo pide), todas las marcadas
  const otsDe = (sku) => {
    if (sinAsignar[sku] || todas[sku]) return marcadas;
    const quienes = otsQueLaNecesitan(pendientes[sku], marcadas);
    return quienes.length ? quienes : marcadas;
  };
  const estado = placas.map((p) => {
    const sku = p.art.sku;
    const total = aDecima(p.total);
    const reparto = otsDe(sku).map((ot) => ({ ot, cantidad: valores[sku]?.[ot] === "" || valores[sku]?.[ot] == null ? (sinAsignar[sku] || todas[sku] ? 0 : null) : leerReparto(valores[sku][ot]) }));
    const algunoMal = reparto.some((r) => r.cantidad == null);
    const suma = sumaReparto(reparto.map((r) => ({ ...r, cantidad: r.cantidad ?? 0 })));
    const valido = !algunoMal && total != null && repartoValido(reparto, total);
    return { p, sku, total, reparto, algunoMal, suma, valido };
  });
  const todoValido = estado.length > 0 && estado.every((e) => e.valido);
  const faltanAsignar = estado.filter((e) => sinAsignar[e.sku] && !e.valido).length;

  const cambiarValor = (sku, ot, v) => setValores((x) => ({ ...x, [sku]: { ...(x[sku] || {}), [ot]: v } }));

  const confirmar = async () => {
    if (!todoValido) return;
    setEnviando(true);
    setError(null);
    const renglones = estado.flatMap((e) => e.reparto.filter((r) => r.cantidad > 0).map((r) => ({ sku: e.sku, cantidad: r.cantidad, ot: r.ot })));
    const usadas = marcadas.filter((ot) => renglones.some((r) => r.ot === ot));
    try {
      const res = await apiFetch("/api/stock/movimientos", {
        method: "POST",
        body: JSON.stringify({
          accion: "registrar_varios", tipo: "consumo", renglones,
          notas: notaCorteDia(estado.map((e) => ({ sku: e.sku, total: e.total })), usadas),
          ...(fecha ? { fecha } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "No se pudo registrar");
      setHecho({ fecha: fecha || hoyMovimiento(), placas: estado.map((e) => ({ art: e.p.art, total: e.total, reparto: e.reparto.filter((r) => r.cantidad > 0) })) });
      setPaso("hecho");
    } catch (e) {
      setError(e.message);
    }
    setEnviando(false);
  };

  const empezarDeNuevo = () => {
    setPlacas([]);
    setPendientes({});
    setMarcadas([]);
    setBuscaOt("");
    setValores({});
    setSinAsignar({});
    setTodas({});
    setHecho(null);
    setTexto("");
    setAviso(null);
    setError(null);
    setEscaneando(escanerDisponible());
    setPaso("placas");
  };

  if (paso === "otra-ot") {
    return (
      <ElegirOtCarga empresaId={empresaId} titulo="¿Qué otra OT entró en el corte?" verbo="Sumar"
        onElegir={(o) => { const ot = String(o); setMarcadas((m) => (m.includes(ot) ? m : [...m, ot])); setPaso("ots"); }}
        onClose={() => setPaso("ots")} />
    );
  }

  const nombreOt = (ot) => textoOt(otCompleta(ot, porOt));
  const cuantasPlacas = placas.length === 1 ? "1 placa" : `${placas.length} placas`;

  return (
    <Modal open onClose={onClose} title="🪚 Placas cortadas">
      <div className="p-4 overflow-y-auto text-gypi-text">
        {paso === "placas" && (
          <>
            <p className="text-[13px] text-gypi-dim mb-3 mt-0">Cargá todas las placas que cortaste, cada una con su cantidad. Después marcás las OT que estuviste cortando y Gypi reparte cada placa entre las que la necesitan.</p>
            <label className="g-label" htmlFor="placas-fecha">¿Qué día cortaste?</label>
            <input id="placas-fecha" type="date" className="g-input w-full mb-3" value={fecha || hoyMovimiento()} max={hoyMovimiento()}
              onChange={(e) => setFecha(e.target.value === hoyMovimiento() ? "" : e.target.value)} />

            {placas.length > 0 && (
              <ul aria-label="Placas cortadas" className="list-none p-0 m-0 flex flex-col gap-1.5 mb-3">
                {placas.map((p) => (
                  <li key={p.art.sku} className="p-3 rounded-xl bg-gypi-surface border border-gypi-border">
                    <div className="flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="text-[14px] font-bold">{nombrePlaca(p.art)}</div>
                        <div className="text-[12px] text-gypi-dim">{p.art.sku}{p.art.unidad ? ` · ${p.art.unidad}` : ""}</div>
                      </div>
                      <input className="g-input w-24 text-right text-[18px]" inputMode="decimal" value={p.total} placeholder="Cant."
                        aria-label={`Cuántas cortaste de ${nombrePlaca(p.art)}`}
                        onChange={(e) => { const v = e.target.value; setPlacas((ps) => ps.map((x) => (x.art.sku === p.art.sku ? { ...x, total: v } : x))); }} />
                    </div>
                    <button onClick={() => sacarPlaca(p.art.sku)} aria-label={`Sacar ${nombrePlaca(p.art)} de la lista`}
                      className="min-h-[44px] px-0 bg-transparent border-none text-[13px] font-semibold text-gypi-red cursor-pointer">Sacar</button>
                  </li>
                ))}
              </ul>
            )}

            <div className="g-label mb-1">{placas.length ? "Sumar otra placa" : "¿Qué placa cortaste?"}</div>
            {escanerDisponible() && (
              <div className="mb-3">
                <button onClick={() => { setEscaneando(!escaneando); setAviso(null); }} aria-pressed={escaneando} className="g-btn g-btn-secondary w-full">
                  {escaneando ? "Cerrar la cámara" : "📷 Escanear el QR de la placa"}
                </button>
                {escaneando && <div className="mt-2"><EscanerCodigo onCodigo={alEscanear} ayuda="Apuntá al rótulo de la placa en el catálogo o en la pila" /></div>}
              </div>
            )}
            {aviso && <div role="alert" className="text-[13px] text-gypi-amber-ink mb-2">{aviso}</div>}
            <input className="g-input w-full mb-2" value={texto} inputMode="search" aria-label="Buscar placa"
              placeholder="O buscala por nombre o código" onFocus={() => asegurarLista().catch(() => setAviso("No se pudo leer el stock."))}
              onChange={(e) => setTexto(e.target.value)} />
            {texto.trim() && lista === null && <div className="text-[13px] text-gypi-dim" role="status">Cargando placas…</div>}
            {texto.trim() && lista !== null && !filtrados.length && <div className="text-[13px] text-gypi-dim">No hay placas con ese nombre.</div>}
            {filtrados.length > 0 && (
              <ul aria-label="Placas" className="list-none p-0 m-0 flex flex-col gap-1.5 mb-2">
                {filtrados.slice(0, MAX_VISIBLES).map((a) => (
                  <li key={a.sku}>
                    <button onClick={() => agregarPlaca(a)} className="w-full min-h-[52px] text-left bg-gypi-surface rounded-xl px-3 py-2 border border-gypi-border cursor-pointer font-body text-gypi-text">
                      <div className="text-[14px] font-bold">{a.nombre || a.sku}</div>
                      <div className="text-[12px] text-gypi-dim">{a.sku}{a.unidad ? ` · ${a.unidad}` : ""}</div>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {placas.length > 0 && !placasOk && <div className="text-[13px] text-gypi-dim mt-2">Poné cuántas cortaste de cada placa.</div>}
            <button onClick={() => { setAviso(null); setPaso("ots"); }} disabled={!placasOk} className="g-btn g-btn-primary w-full mt-3">
              Siguiente: las OT que cortaste
            </button>
            {onVolver && <button onClick={onVolver} className="g-btn g-btn-secondary w-full mt-2">Volver a Retirar material</button>}
          </>
        )}

        {paso === "ots" && (
          <>
            <div className="p-3 rounded-xl bg-gypi-surface border border-gypi-border mb-3 text-[13px]">
              <div className="font-bold text-[14px]">{cuantasPlacas}{fecha ? ` · ${fechaCorta(fecha)}` : " · hoy"}</div>
              <div className="text-gypi-dim">{placas.map((p) => `${nombrePlaca(p.art)}: ${cantidadTexto(aDecima(p.total))}`).join(" · ")}</div>
              <button onClick={() => setPaso("placas")} className="min-h-[44px] px-0 bg-transparent border-none text-[13px] font-semibold text-gypi-amber-ink cursor-pointer">Cambiar las placas</button>
            </div>

            <div className="g-label mb-1">¿Qué OT estuviste cortando?</div>
            {buscando ? (
              <div className="text-[13px] text-gypi-dim mb-2" role="status">Buscando qué OT necesitan estas placas…</div>
            ) : !sugeridas.length ? (
              <div className="text-[13px] text-gypi-dim mb-2">Ninguna OT tiene pendientes estas placas en el MRP. Sumá las OT a mano.</div>
            ) : (
              <>
                {sugeridas.length > 3 && (
                  <input className="g-input w-full mb-2" value={buscaOt} onChange={(e) => setBuscaOt(e.target.value)} inputMode="search"
                    aria-label="Buscar OT del corte" placeholder="Buscar OT: número, cliente u obra" />
                )}
                <SeleccionarTodos className="mb-1" etiqueta={coinciden ? "las OT que encontraste" : "las OT que necesitan estas placas"} total={visibles.length} elegidos={visibles.filter((f) => marcadas.includes(f.ot)).length}
                  onTodos={() => setMarcadas((m) => [...m, ...visibles.map((f) => f.ot).filter((ot) => !m.includes(ot))])}
                  onNinguno={() => setMarcadas((m) => m.filter((ot) => !visibles.some((f) => f.ot === ot)))} />
                {coinciden && coinciden.size === 0 && (
                  <div className="text-[13px] text-gypi-dim mb-2">Ninguna OT que necesite estas placas coincide. Probá con otro dato o sumala con “Sumar otra OT”.</div>
                )}
                <ul aria-label="OT que necesitan estas placas" className="list-none p-0 m-0 flex flex-col gap-1.5 mb-2">
                  {visibles.map((f) => {
                    const on = marcadas.includes(f.ot);
                    return (
                      <li key={f.ot}>
                        <label className={`flex items-center gap-2 min-h-[52px] rounded-xl px-3 py-2 border cursor-pointer ${on ? "bg-gypi-amber/10 border-gypi-amber" : "bg-gypi-surface border-gypi-border"}`}>
                          <input type="checkbox" checked={on} onChange={() => alternar(f.ot)} aria-label={`La OT ${f.ot} entró en el corte`} className="w-5 h-5" />
                          <span className="flex-1 min-w-0">
                            <span className="block text-[14px] font-bold truncate">{nombreOt(f.ot)}</span>
                            {placas.length > 1 && <span className="block text-[12px] text-gypi-dim truncate">Necesita: {f.placas.join(", ")}</span>}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
            {extras.length > 0 && (
              <ul aria-label="Otras OT del corte" className="list-none p-0 m-0 flex flex-col gap-1.5 mb-2">
                {extras.map((ot) => (
                  <li key={ot} className="flex items-center gap-2 min-h-[52px] rounded-xl px-3 py-2 border bg-gypi-amber/10 border-gypi-amber">
                    <span className="flex-1 min-w-0 text-[14px] font-bold truncate">{nombreOt(ot)}</span>
                    <button onClick={() => alternar(ot)} aria-label={`Sacar la OT ${ot} del corte`} className="min-h-[44px] px-2 bg-transparent border-none text-[13px] font-semibold text-gypi-red cursor-pointer">Sacar</button>
                  </li>
                ))}
              </ul>
            )}
            <button onClick={() => setPaso("otra-ot")} className="g-btn g-btn-secondary w-full mb-3">➕ Sumar otra OT</button>
            <button onClick={verReparto} disabled={!marcadas.length || buscando} className="g-btn g-btn-primary w-full">
              Ver el reparto{marcadas.length ? ` (${marcadas.length} OT)` : ""}
            </button>
          </>
        )}

        {paso === "reparto" && (
          <>
            <p className="text-[13px] text-gypi-dim mt-0 mb-3">Gypi repartió cada placa entre las OT marcadas que la necesitan, según lo que le falta a cada una. Podés cambiar los números.</p>
            {estado.map((e) => {
              const rojo = sinAsignar[e.sku] && !e.valido;
              const u = e.p.art.unidad || "placas";
              const otrasMarcadas = !sinAsignar[e.sku] && !todas[e.sku] && otsDe(e.sku).length < marcadas.length;
              return (
                <section key={e.sku} aria-label={`Reparto de ${nombrePlaca(e.p.art)}`}
                  className={`p-3 rounded-xl border mb-3 ${rojo ? "border-gypi-red bg-gypi-red/5" : "border-gypi-border bg-gypi-surface"}`}>
                  <div className="text-[14px] font-bold">{nombrePlaca(e.p.art)}</div>
                  <div className="text-[12px] text-gypi-dim mb-2">Cortaste {cantidadTexto(e.total)} {u}</div>
                  {rojo && (
                    <div role="alert" className="text-[13px] text-gypi-red mb-2">Ninguna OT marcada necesita esta placa. Poné a qué OT va.</div>
                  )}
                  <ul className="list-none p-0 m-0 flex flex-col gap-1.5">
                    {e.reparto.map((r) => (
                      <li key={r.ot} className="flex items-center gap-2">
                        <label htmlFor={`reparto-${e.sku}-${r.ot}`} className="flex-1 min-w-0 text-[14px] truncate">OT {r.ot}</label>
                        <input id={`reparto-${e.sku}-${r.ot}`} className="g-input w-24 text-right" inputMode="decimal" value={valores[e.sku]?.[r.ot] ?? ""}
                          placeholder="0" aria-label={`${nombrePlaca(e.p.art)} para la OT ${r.ot}`} onChange={(ev) => cambiarValor(e.sku, r.ot, ev.target.value)} />
                      </li>
                    ))}
                  </ul>
                  <div className={`text-[13px] mt-2 ${e.valido ? "text-gypi-green" : "text-gypi-red"}`} role="status">
                    {e.algunoMal ? "Revisá los números: cada OT lleva una cantidad (puede ser 0)." : `Suman ${cantidadTexto(e.suma)} de ${cantidadTexto(e.total)} ${u}.`}
                  </div>
                  {!e.valido && !e.algunoMal && !sinAsignar[e.sku] && (
                    <button onClick={() => { setTodas((t) => ({ ...t, [e.sku]: false })); proponer([e.sku]); }} className="min-h-[44px] px-0 bg-transparent border-none text-[13px] font-semibold text-gypi-amber-ink cursor-pointer">Volver a repartir solo</button>
                  )}
                  {otrasMarcadas && (
                    <button onClick={() => setTodas((t) => ({ ...t, [e.sku]: true }))} className="block min-h-[44px] px-0 bg-transparent border-none text-[13px] font-semibold text-gypi-amber-ink cursor-pointer">Darle también a otra OT marcada</button>
                  )}
                </section>
              );
            })}
            {faltanAsignar > 0 && (
              <div className="text-[13px] text-gypi-red mb-2">{faltanAsignar === 1 ? "Falta poner a qué OT va 1 placa." : `Falta poner a qué OT van ${faltanAsignar} placas.`}</div>
            )}
            {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
            <button onClick={confirmar} disabled={enviando || !todoValido} className="g-btn g-btn-primary w-full mb-2">
              {enviando ? "Registrando…" : "Registrar el corte"}
            </button>
            <button onClick={() => setPaso("ots")} className="g-btn g-btn-secondary w-full">Volver a las OT</button>
          </>
        )}

        {paso === "hecho" && hecho && (
          <>
            <div role="status" className="p-3 rounded-xl mb-3 text-[15px] font-semibold bg-gypi-green/10 text-gypi-green">
              ✅ Registrado el corte del {fechaCorta(hecho.fecha)}
            </div>
            {hecho.placas.map((p) => (
              <div key={p.art.sku} className="mb-3 text-[14px]">
                <div className="font-bold">{cantidadTexto(p.total)} {p.art.unidad || "placas"} de {nombrePlaca(p.art)}</div>
                <ul className="list-none p-0 m-0 flex flex-col gap-0.5">
                  {p.reparto.map((r) => <li key={r.ot}>OT {r.ot}: <b>{cantidadTexto(r.cantidad)}</b></li>)}
                </ul>
              </div>
            ))}
            <button onClick={empezarDeNuevo} className="g-btn g-btn-primary w-full mb-2">Cargar otro corte</button>
            <button onClick={onClose} className="g-btn g-btn-secondary w-full">Listo</button>
          </>
        )}
      </div>
    </Modal>
  );
}
