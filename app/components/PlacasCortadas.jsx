'use client';
// app/components/PlacasCortadas.jsx — 🪚 Placas cortadas (pedido de Tadeo,
// 27/11; carga del día, 30/11). Desde el 03/12 el operario solo registra el
// consumo: carga las placas que cortó (escaneando el rótulo o buscándolas),
// cada una con su cantidad, y la fecha. No elige OT. Se guardan como consumo
// "por asignar" (sin OT, motivo "Placas por asignar"): el stock baja en el
// momento. La oficina las asigna a las OT en Materiales → 🪚 Placas por
// asignar, según las piezas escaneadas en Corte (app/lib/placasPorAsignar.js).
import { useCallback, useMemo, useState } from "react";
import { sb, sbGetAll, apiFetch } from "../lib/supabase";
import Modal from "./ui/Modal";
import EscanerCodigo, { escanerDisponible } from "./EscanerCodigo";
import { filtrarArticulos, leerQrArticulo, cantidadTexto, buscarArticuloPorSku } from "../lib/stock";
import { leerCantidadMovimiento, hoyMovimiento, fechaCorta, MOTIVO_PLACAS_POR_ASIGNAR } from "../lib/movimientosStock";
import { claseMaterialMrp } from "../lib/materialMrp";
import { notaCortePorAsignar } from "../lib/placasPorAsignar";
import { conOpId, olvidarOp } from "../lib/operacionUnica";
import { enviarOEncolar } from "../lib/colaOffline";

const MAX_VISIBLES = 30;
const CAMPOS = "sku,nombre,unidad,division,familia,activo";
const esPlaca = (a) => ["placa", "fondo"].includes(claseMaterialMrp(a));
const aDecima = (t) => { const n = leerCantidadMovimiento(t); return n ? Math.round(n * 10) / 10 : null; };
const nombrePlaca = (a) => a?.nombre || a?.sku || "";

export default function PlacasCortadas({ empresaId, usuario = null, onClose, onVolver = null }) {
  const [paso, setPaso] = useState("placas"); // placas | hecho
  const [fecha, setFecha] = useState(""); // vacío = hoy
  const [placas, setPlacas] = useState([]); // [{ art, total }] en el orden en que se cargaron
  const [lista, setLista] = useState(null);
  const [texto, setTexto] = useState("");
  const [escaneando, setEscaneando] = useState(escanerDisponible());
  const [aviso, setAviso] = useState(null);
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

  const agregarPlaca = useCallback((a) => {
    setTexto("");
    setError(null);
    if (placas.some((p) => p.art.sku === a.sku)) { setAviso(`${nombrePlaca(a)} ya está en la lista: cambiá la cantidad.`); return; }
    setAviso(esPlaca(a) ? null : `Ojo: ${nombrePlaca(a)} no parece una placa. Para herrajes y accesorios usá Retirar material.`);
    setPlacas((ps) => [...ps, { art: a, total: "" }]);
  }, [placas]);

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

  const registrar = async () => {
    if (!placasOk) return;
    setEnviando(true);
    setError(null);
    const datos = placas.map((p) => ({ art: p.art, total: aDecima(p.total) }));
    try {
      const body = conOpId("placas", {
        accion: "registrar_varios", tipo: "consumo",
        renglones: datos.map((p) => ({ sku: p.art.sku, cantidad: p.total })),
        motivo_sin_ot: MOTIVO_PLACAS_POR_ASIGNAR,
        notas: notaCortePorAsignar(datos),
        ...(fecha ? { fecha } : {}),
      });
      let data;
      // E3 (auditoría 04/12): sin señal quedan guardadas en el celular y se mandan solas
      if (usuario?.id) {
        const r = await enviarOEncolar({
          empleadoId: usuario.id, tipo: "placas", url: "/api/stock/movimientos", body,
          paraCola: (b) => ({ ...b, fecha: b.fecha || hoyMovimiento() }),
        });
        data = r.encolado ? { ok: true, sinEnviar: true } : { ...(r.data || {}), ok: r.status < 400 && r.data?.ok };
      } else {
        const res = await apiFetch("/api/stock/movimientos", { method: "POST", body: JSON.stringify(body) });
        data = await res.json().catch(() => ({}));
        if (!res.ok) data.ok = false;
      }
      if (!data.ok) throw new Error(data.error || "No se pudo registrar");
      olvidarOp("placas");
      setHecho({ fecha: fecha || hoyMovimiento(), placas: datos, sinEnviar: Boolean(data.sinEnviar) });
      setPaso("hecho");
    } catch (e) {
      setError(e.message);
    }
    setEnviando(false);
  };

  const empezarDeNuevo = () => {
    setPlacas([]);
    setHecho(null);
    setTexto("");
    setAviso(null);
    setError(null);
    setEscaneando(escanerDisponible());
    setPaso("placas");
  };

  return (
    <Modal open onClose={onClose} title="🪚 Placas cortadas">
      <div className="p-4 overflow-y-auto text-gypi-text">
        {paso === "placas" && (
          <>
            <p className="text-[13px] text-gypi-dim mb-3 mt-0">Cargá todas las placas que cortaste, cada una con su cantidad. No hace falta elegir la OT: la oficina las asigna con las piezas que escaneás en Corte.</p>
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
            {error && <div role="alert" className="text-[13px] text-gypi-red mt-2">{error}</div>}
            <button onClick={registrar} disabled={!placasOk || enviando} className="g-btn g-btn-primary w-full mt-3">
              {enviando ? "Registrando…" : "Registrar el corte"}
            </button>
            {onVolver && <button onClick={onVolver} className="g-btn g-btn-secondary w-full mt-2">Volver a Retirar material</button>}
          </>
        )}

        {paso === "hecho" && hecho && (
          <>
            <div role="status" className="p-3 rounded-xl mb-3 text-[15px] font-semibold bg-gypi-green/10 text-gypi-green">
              {hecho.sinEnviar ? "📴 Guardado sin señal el corte del" : "✅ Registrado el corte del"} {fechaCorta(hecho.fecha)}
              {hecho.sinEnviar && <div className="text-[13px] font-normal mt-1">Se manda solo cuando vuelva la conexión.</div>}
            </div>
            <ul className="list-none p-0 m-0 flex flex-col gap-1 mb-3 text-[14px]">
              {hecho.placas.map((p) => (
                <li key={p.art.sku}><b>{cantidadTexto(p.total)} {p.art.unidad || "placas"}</b> de {nombrePlaca(p.art)}</li>
              ))}
            </ul>
            <p className="text-[13px] text-gypi-dim mt-0 mb-3">La oficina las asigna a las OT con los escaneos de Corte.</p>
            <button onClick={empezarDeNuevo} className="g-btn g-btn-primary w-full mb-2">Cargar otro corte</button>
            <button onClick={onClose} className="g-btn g-btn-secondary w-full">Listo</button>
          </>
        )}
      </div>
    </Modal>
  );
}
