'use client';
// app/components/RetirarMaterial.jsx — Retirar material del depósito (Stock,
// parte 14; ítem 40). El operario escanea el QR del artículo (o lo busca),
// elige la OT (escaneando su QR o de la lista, o "Sin OT") y pone la
// cantidad. 30/11 (A2): "Sin OT" pide el motivo (mantenimiento, uso general
// del taller…); un retiro sin OT ni motivo ya no se guarda. Reemplaza al papel que después se pasaba a mano a la planilla.
// "Retirar otro" mantiene la OT, para cargar varios artículos seguidos.
// También sirve para devolver lo que sobró.
// 27/11: "🪚 Placas cortadas" abre el reparto de un corte entre varias OT
// (PlacasCortadas). 03/12: ahí solo se registran las placas, sin OT; la
// oficina las asigna con los escaneos de Corte (PlacasPorAsignar).
// 15/12 (plan de inventario, parte 1): muestra cuánto hay según Gypi y, si el
// retiro es mayor, avisa con el último ingreso antes de registrar
// (AvisoSinStock); se puede seguir igual.
import { useCallback, useEffect, useMemo, useState } from "react";
import { sb, sbGetAll, apiFetch } from "../lib/supabase";
import Modal from "./ui/Modal";
import { confirmar } from "./ui/Confirmador";
import { conOpId, olvidarOp } from "../lib/operacionUnica";
import { enviarOEncolar } from "../lib/colaOffline";
import EscanerCodigo, { escanerDisponible } from "./EscanerCodigo";
import ElegirOtCarga from "./ElegirOtCarga";
import PlacasCortadas from "./PlacasCortadas";
import ConsumoOt from "./ConsumoOt";
import { puedePedir } from "../lib/compras";
import AvisoSinStock, { BarraStock, FotoArticulo, pedirRevisionStock } from "./AvisoSinStock";
import { textoUltimoIngreso } from "../lib/avisoSinStock";
import { Semaforo } from "./FichaArticulo";
import { filtrarArticulos, leerQrArticulo, cantidadTexto, buscarArticuloPorSku } from "../lib/stock";
import SugeridasOt, { pedirOtSugerida } from "./OtSugerida";
import { otraSugerida, porQueSugerida } from "../lib/otSugerida";
import { leerCantidadMovimiento, puedeAnular, sumarCantidad, textoMovimiento, MOTIVOS_SIN_OT, AVISO_FALTA_OT, hoyMovimiento } from "../lib/movimientosStock";
import { useOts } from "../hooks/useOts";
import { otCompleta, textoOt } from "../lib/nombreOt";

const MAX_VISIBLES = 30;
const SIN_OT = "";

export default function RetirarMaterial({ empresaId, usuario, skuInicial = null, otInicial = null, tipoInicial = "consumo", onClose }) {
  const porOt = useOts();
  const [articulo, setArticulo] = useState(null);
  // S2 (07/12): desde 📦 Mover stock puede venir con la OT y el tipo ya elegidos
  const [ot, setOt] = useState(otInicial ? String(otInicial) : null); // null = falta elegir; SIN_OT = sin OT
  const [motivo, setMotivo] = useState(null); // por qué va sin OT (30/11, A2)
  const [paso, setPaso] = useState(skuInicial ? "cargando" : "articulo");
  const [tipo, setTipo] = useState(tipoInicial === "devolucion" ? "devolucion" : "consumo");
  const [cantidad, setCantidad] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const [hecho, setHecho] = useState(null);
  const [lista, setLista] = useState(null);
  const [texto, setTexto] = useState("");
  const [escaneando, setEscaneando] = useState(escanerDisponible());
  const [aviso, setAviso] = useState(null);
  const [mios, setMios] = useState([]);
  // 27/11: 📋 Traer lo que necesita una OT (sus herrajes y accesorios, en tanda)
  const [deUnaOt, setDeUnaOt] = useState(false);
  // 15/12 (parte 1): cuánto hay según Gypi y su último ingreso; y el aviso si se saca más
  const [revision, setRevision] = useState(null);
  const [faltan, setFaltan] = useState(null);
  // 16/12 (parte 5): las OT que más probablemente llevan el artículo
  const [sugerencia, setSugerencia] = useState(null);

  const cargarMios = useCallback(async () => {
    if (!usuario?.id) return;
    try {
      const rows = await sb.get(`movimientos_stock?empleado_id=eq.${usuario.id}&anulado=eq.false&order=created_at.desc&limit=5`);
      setMios(rows || []);
    } catch { /* sin la migración todavía */ }
  }, [usuario?.id]);
  useEffect(() => { cargarMios(); }, [cargarMios]);

  // Lista de artículos para buscar a mano (se baja recién al buscar)
  const asegurarLista = useCallback(async () => {
    if (lista) return lista;
    const { data } = await sbGetAll("articulos_stock?activo=eq.true&select=sku,nombre,unidad,division,familia,semaforo,disponible,stock,activo&order=sku.asc", { maxFilas: 20000 });
    setLista(data || []);
    return data || [];
  }, [lista]);

  const elegirArticulo = useCallback((a) => {
    setArticulo(a);
    setRevision(null);
    setFaltan(null);
    pedirRevisionStock([{ sku: a.sku, cantidad: 0 }]).then((rev) => {
      const r = rev?.find((x) => x.sku === a.sku);
      if (r) setRevision(r);
    });
    setSugerencia(null);
    pedirOtSugerida(a.sku).then((sg) => setSugerencia(sg));
    setAviso(null);
    setEscaneando(false);
    setPaso(ot === null ? "ot" : "cantidad");
  }, [ot]);

  const elegirOt = (o) => { setOt(String(o)); setMotivo(null); setPaso("cantidad"); };

  const buscarSku = useCallback(async (sku) => {
    try {
      // 30/11 (Fase 2): un rótulo viejo con otro SKU encuentra el artículo por su número
      return await buscarArticuloPorSku((p) => sb.get(p), sku, "sku,nombre,unidad,division,familia,semaforo,disponible,stock,activo");
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (!skuInicial) return;
    let vivo = true;
    buscarSku(skuInicial).then((a) => {
      if (!vivo) return;
      if (a) elegirArticulo(a);
      else { setPaso("articulo"); setAviso("No encontré ese artículo. Escaneá otro o buscalo por nombre."); }
    });
    return () => { vivo = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skuInicial]);

  const alEscanear = async (codigo) => {
    const sku = leerQrArticulo(codigo);
    if (!sku) { setAviso("Ese QR no es de un artículo."); return; }
    const a = await buscarSku(sku);
    if (!a) { setAviso(`El código ${sku} no está en el stock. Puede que falte sincronizar la planilla.`); return; }
    if (a.activo === false) { setAviso("Ese artículo ya no está en la planilla MRP."); return; }
    elegirArticulo(a);
  };

  const filtrados = useMemo(() => (texto.trim() ? filtrarArticulos(lista || [], { texto }) : []), [lista, texto]);

  const registrar = async (aunSinStock = false, textoCant = cantidad) => {
    const n = leerCantidadMovimiento(textoCant);
    if (!n) { setError("Poné una cantidad mayor a cero"); return; }
    if (tipo === "consumo" && !ot && !motivo) { setError(AVISO_FALTA_OT); setPaso("motivo"); return; }
    // 15/12 (parte 1): si Gypi tiene menos de lo que se saca, primero el aviso
    if (tipo === "consumo" && !aunSinStock && revision && n > revision.hay) {
      setFaltan([{ ...revision, nombre: revision.nombre || articulo.nombre, pide: n, falta: true }]);
      return;
    }
    setFaltan(null);
    setEnviando(true);
    setError(null);
    try {
      const body = conOpId("retiro", { accion: "registrar", tipo, sku: articulo.sku, cantidad: n, ot: ot || null, ...(!ot && motivo ? { motivo_sin_ot: motivo } : {}) });
      // E3 (auditoría 04/12): sin señal queda guardado en el celular y se manda
      // solo cuando vuelve (con el día en que se retiró)
      if (usuario?.id) {
        const r = await enviarOEncolar({
          empleadoId: usuario.id, tipo: "retiro", url: "/api/stock/movimientos", body,
          paraCola: (b) => ({ ...b, fecha: hoyMovimiento() }),
        });
        if (r.encolado) {
          olvidarOp("retiro");
          setHecho({ tipo, sku: articulo.sku, nombre: articulo.nombre, unidad: articulo.unidad, cantidad: n, ot: ot || null, sinEnviar: true });
          setPaso("hecho");
          setEnviando(false);
          return;
        }
        if (r.status >= 400 || !r.data?.ok) throw new Error(r.data?.error || "No se pudo registrar");
        olvidarOp("retiro");
        setHecho(r.data.movimiento);
        setPaso("hecho");
        cargarMios();
        setEnviando(false);
        return;
      }
      const res = await apiFetch("/api/stock/movimientos", { method: "POST", body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "No se pudo registrar");
      olvidarOp("retiro");
      setHecho(data.movimiento);
      setPaso("hecho");
      cargarMios();
    } catch (e) {
      setError(e.message);
    }
    setEnviando(false);
  };

  const anular = async (mov) => {
    // 03/12: un toque sin querer ya no borra el retiro
    if (!(await confirmar(`¿Anular ${textoMovimiento(mov, porOt)} de ${mov.nombre || mov.sku}? Queda como si no lo hubieras cargado.`, { titulo: "Anular", boton: "Anular", peligro: true }))) return;
    try {
      const res = await apiFetch("/api/stock/movimientos", { method: "POST", body: JSON.stringify({ accion: "anular", id: mov.id }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "No se pudo anular");
      setMios((m) => m.filter((x) => x.id !== mov.id));
      if (hecho?.id === mov.id) setHecho({ ...hecho, anulado: true });
    } catch (e) {
      setError(e.message);
    }
  };

  const otroArticulo = () => {
    setArticulo(null);
    setRevision(null);
    setFaltan(null);
    setCantidad("");
    setHecho(null);
    setError(null);
    setTexto("");
    setEscaneando(escanerDisponible());
    setPaso("articulo");
  };

  if (paso === "placas") {
    return <PlacasCortadas empresaId={empresaId} usuario={usuario} onClose={onClose} onVolver={() => setPaso("articulo")} />;
  }

  if (deUnaOt) {
    return (
      <ConsumoOt empresaId={empresaId} usuario={usuario} otInicial={ot || null}
        onGuardado={cargarMios} onClose={() => setDeUnaOt(false)} />
    );
  }

  if (paso === "ot") {
    return (
      <ElegirOtCarga empresaId={empresaId} titulo="¿Para qué OT es?" verbo="Retirar para"
        arriba={<SugeridasOt sugerencia={sugerencia} unidad={articulo?.unidad || ""} onElegir={elegirOt} />}
        onElegir={elegirOt}
        onSinOt={() => setPaso("motivo")}
        onClose={onClose} />
    );
  }

  if (paso === "motivo") {
    return (
      <Modal open onClose={onClose} title="¿Por qué va sin OT?">
        <div className="p-4 overflow-y-auto text-gypi-text">
          <div className="text-[13px] text-gypi-dim mb-3">Si el material es para una obra, elegí la OT: así suma al costo de esa OT.</div>
          {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
          <SugeridasOt sugerencia={sugerencia} unidad={articulo?.unidad || ""} titulo="¿No será para una de estas OT?" onElegir={(o) => { setError(null); elegirOt(o); }} />
          <ul aria-label="Motivos" className="list-none p-0 m-0 flex flex-col gap-1.5 mb-3">
            {MOTIVOS_SIN_OT.map((m) => (
              <li key={m}>
                <button onClick={() => { setOt(SIN_OT); setMotivo(m); setError(null); setPaso("cantidad"); }}
                  className="w-full min-h-[52px] text-left bg-gypi-surface rounded-xl px-3 py-2 border border-gypi-border cursor-pointer font-body text-gypi-text text-[14px] font-bold">{m}</button>
              </li>
            ))}
          </ul>
          <button onClick={() => { setError(null); setPaso("ot"); }} className="g-btn g-btn-secondary w-full">Volver a elegir la OT</button>
        </div>
      </Modal>
    );
  }

  const u = articulo?.unidad || "";
  const otra = tipo === "consumo" ? otraSugerida(ot, sugerencia) : null;
  const textoDeLaOt = ot ? textoOt(otCompleta(ot, porOt)) : motivo ? `Sin OT · ${motivo}` : "Sin OT";

  return (
    <Modal open onClose={onClose} title={tipo === "devolucion" ? "Devolver material" : "Retirar material"}>
      <div className="p-4 overflow-y-auto text-gypi-text">
        {paso === "cargando" && <div className="text-[14px] text-gypi-dim" role="status">Buscando el artículo…</div>}

        {paso === "articulo" && (
          <>
            {ot !== null && <div className="text-[13px] text-gypi-dim mb-2">Para: <b className="text-gypi-text">{textoDeLaOt}</b></div>}
            {escanerDisponible() && (
              <div className="mb-3">
                <button onClick={() => { setEscaneando(!escaneando); setAviso(null); }} aria-pressed={escaneando} className="g-btn g-btn-secondary w-full">
                  {escaneando ? "Cerrar la cámara" : "📷 Escanear el QR del artículo"}
                </button>
                {escaneando && <div className="mt-2"><EscanerCodigo onCodigo={alEscanear} ayuda="Apuntá a la etiqueta del estante o de la pila" /></div>}
              </div>
            )}
            {aviso && <div role="alert" className="text-[13px] text-gypi-red mb-2">{aviso}</div>}
            <input className="g-input w-full mb-2" value={texto} inputMode="search" aria-label="Buscar artículo"
              placeholder="O buscalo por nombre o código" onFocus={() => asegurarLista().catch(() => setAviso("No se pudo leer el stock."))}
              onChange={(e) => setTexto(e.target.value)} />
            {texto.trim() && lista === null && <div className="text-[13px] text-gypi-dim" role="status">Cargando artículos…</div>}
            {texto.trim() && lista !== null && !filtrados.length && <div className="text-[13px] text-gypi-dim">No hay artículos con ese nombre.</div>}
            {filtrados.length > 0 && (
              <ul aria-label="Artículos" className="list-none p-0 m-0 flex flex-col gap-1.5">
                {filtrados.slice(0, MAX_VISIBLES).map((a) => (
                  <li key={a.sku}>
                    <button onClick={() => elegirArticulo(a)} className="w-full min-h-[52px] text-left bg-gypi-surface rounded-xl px-3 py-2 border border-gypi-border cursor-pointer font-body text-gypi-text">
                      <div className="text-[14px] font-bold">{a.nombre || a.sku}</div>
                      <div className="text-[12px] text-gypi-dim">{a.sku}{a.unidad ? ` · ${a.unidad}` : ""}</div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {/* 03/12 (parte 3): primero escanear o buscar, que es lo de todos los días; lo demás abajo */}
            <div className="mt-4 pt-3 border-t border-gypi-border">
              <div className="text-[13px] font-bold text-gypi-dim mb-2">Otras formas</div>
              <button onClick={() => setDeUnaOt(true)} className="g-btn g-btn-secondary w-full mb-1">📋 Traer lo que necesita una OT</button>
              <div className="text-[12px] text-gypi-dim mb-3">Para juntar todos los herrajes y accesorios de una OT y registrarlos de una vez.</div>
              <button onClick={() => { setEscaneando(false); setPaso("placas"); }} className="g-btn g-btn-secondary w-full">🪚 Placas cortadas (sin elegir OT)</button>
            </div>
          </>
        )}

        {paso === "cantidad" && articulo && (
          <>
            <div className="p-3 rounded-xl bg-gypi-surface border border-gypi-border mb-3 flex items-start gap-3">
              {/* B1 (17/12): la foto del artículo (o 📦) */}
              <FotoArticulo url={revision?.foto_url} nombre={articulo.nombre || articulo.sku} />
              <div className="flex-1 min-w-0">
              <div className="text-[16px] font-bold">{articulo.nombre || articulo.sku}</div>
              <div className="text-[12px] text-gypi-dim">{articulo.sku}{articulo.division ? ` · ${articulo.division}` : ""}</div>
              <div className="flex items-center gap-2 mt-1 text-[13px]">
                {revision
                  ? <span>Hay según Gypi: <b className={revision.hay <= 0 ? "text-gypi-red" : ""}>{cantidadTexto(revision.hay)} {u}</b></span>
                  : <span>Disponible según la planilla: <b>{cantidadTexto(articulo.disponible ?? articulo.stock)} {u}</b></span>}
                <Semaforo texto={articulo.semaforo} />
              </div>
              {revision && revision.hay <= 0 && <div className="text-[12px] text-gypi-dim mt-0.5">{textoUltimoIngreso(revision)}</div>}
              </div>
            </div>
            <div className="flex items-center gap-2 mb-3 text-[14px]">
              <span className="flex-1">Para: <b>{textoDeLaOt}</b></span>
              <button onClick={() => setPaso("ot")} className="min-h-[44px] px-2 bg-transparent border-none text-[13px] font-semibold text-gypi-amber-ink cursor-pointer">Cambiar</button>
              <button onClick={otroArticulo} className="min-h-[44px] px-2 bg-transparent border-none text-[13px] font-semibold text-gypi-amber-ink cursor-pointer">Otro artículo</button>
            </div>
            {otra && (
              <div role="status" className="p-3 rounded-xl bg-gypi-amber/10 border border-gypi-amber mb-3 text-[13px]">
                <div>La OT {ot} no lleva este artículo según el MRP (o ya se retiró todo). ¿No es para la <b>OT {otra.ot}</b>{otra.cliente ? ` · ${otra.cliente}` : ""}? {(() => { const t = porQueSugerida(otra, u); return t.charAt(0).toUpperCase() + t.slice(1); })()}.</div>
                <button onClick={() => elegirOt(otra.ot)} className="g-btn g-btn-secondary w-full mt-2">Cambiar a la OT {otra.ot}</button>
              </div>
            )}
            <div className="flex gap-1.5 mb-3" role="group" aria-label="Qué hacés">
              {[["consumo", "📦 Retiro"], ["devolucion", "↩️ Devuelvo lo que sobró"]].map(([id, label]) => (
                <button key={id} onClick={() => { setTipo(id); setFaltan(null); }} aria-pressed={tipo === id}
                  className={`flex-1 min-h-[44px] rounded-lg border text-[13px] font-bold cursor-pointer ${tipo === id ? "bg-gypi-amber/15 border-gypi-amber text-gypi-amber-ink" : "bg-gypi-surface border-gypi-border text-gypi-dim"}`}>{label}</button>
              ))}
            </div>
            <label className="g-label" htmlFor="retiro-cantidad">Cantidad{u ? ` (${u})` : ""}</label>
            {/* B1 (17/12): − y + grandes para el celular; también se escribe */}
            <div className="flex items-stretch gap-2 mb-3">
              <button type="button" aria-label="Uno menos" onClick={() => { setCantidad(sumarCantidad(cantidad, -1)); setFaltan(null); }}
                className="w-14 min-h-[56px] rounded-xl border border-gypi-border bg-gypi-surf-hi text-[26px] font-bold cursor-pointer">−</button>
              <input id="retiro-cantidad" className="g-input flex-1 min-w-0 text-center text-[24px] font-bold" inputMode="decimal" autoFocus value={cantidad}
                onChange={(e) => { setCantidad(e.target.value); setFaltan(null); }} placeholder="Ej: 2 o 1,5" />
              <button type="button" aria-label="Uno más" onClick={() => { setCantidad(sumarCantidad(cantidad, 1)); setFaltan(null); }}
                className="w-14 min-h-[56px] rounded-xl border border-gypi-border bg-gypi-surf-hi text-[26px] font-bold cursor-pointer">+</button>
            </div>
            {/* B1: mientras se elige la cantidad, cuánto hay y cuánto faltaría */}
            {tipo === "consumo" && revision && !faltan && leerCantidadMovimiento(cantidad) > 0 && (
              <div className="p-3 rounded-xl bg-gypi-surface border border-gypi-border mb-3">
                <BarraStock r={{ ...revision, pide: leerCantidadMovimiento(cantidad) }} />
              </div>
            )}
            {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
            {faltan ? (
              <AvisoSinStock faltan={faltan} enviando={enviando} onSeguir={() => registrar(true)}
                pedir={puedePedir(usuario?.rol) ? { ot: ot || "" } : null}
                onSoloLoQueHay={(n) => { const t = String(n).replace(".", ","); setCantidad(t); registrar(false, t); }}
                onVolver={() => { setFaltan(null); document.getElementById("retiro-cantidad")?.focus(); }} />
            ) : (
              <button onClick={() => registrar()} disabled={enviando || !cantidad.trim()} className="g-btn g-btn-primary w-full">
                {enviando ? "Registrando…" : tipo === "devolucion" ? "Registrar devolución" : "Registrar retiro"}
              </button>
            )}
          </>
        )}

        {paso === "hecho" && hecho && (
          <>
            <div role="status" className={`p-3 rounded-xl mb-3 text-[15px] font-semibold ${hecho.anulado ? "bg-gypi-surf-hi text-gypi-dim" : "bg-gypi-green/10 text-gypi-green"}`}>
              {hecho.anulado ? "Anulado." : hecho.sinEnviar ? "📴 Guardado sin señal:" : "✅ Registrado:"} {textoMovimiento(hecho, porOt)} — {hecho.nombre || hecho.sku}
              {hecho.sinEnviar && <div className="text-[13px] font-normal mt-1">Se manda solo cuando vuelva la conexión.</div>}
            </div>
            {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
            <button onClick={otroArticulo} className="g-btn g-btn-primary w-full mb-2">{ot ? `Retirar otro para la OT ${ot}` : "Retirar otro"}</button>
            <button onClick={onClose} className="g-btn g-btn-secondary w-full">Listo</button>
          </>
        )}

        {mios.length > 0 && paso !== "cantidad" && (
          <div className="mt-4">
            <div className="text-[13px] font-bold text-gypi-dim mb-1.5">Lo último que cargaste</div>
            <ul className="list-none p-0 m-0 flex flex-col gap-1">
              {mios.map((m) => (
                <li key={m.id} className="flex items-center gap-2 text-[13px]">
                  <span className="flex-1 min-w-0">{textoMovimiento(m, porOt)} · {m.nombre || m.sku}</span>
                  {puedeAnular(m, { rol: usuario?.rol, empleadoId: usuario?.id }) && (
                    <button onClick={() => anular(m)} aria-label={`Anular ${textoMovimiento(m, porOt)} de ${m.nombre || m.sku}`}
                      className="min-h-[44px] px-2 bg-transparent border-none text-[13px] font-semibold text-gypi-red cursor-pointer">Anular</button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}
