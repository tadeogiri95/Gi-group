'use client';
// app/components/DetalleOp.jsx — Detalle de una orden de producción
// (Órdenes de Producción, parte 3; ítem 39). Solo lectura: horas por etapa,
// quién trabajó y retrabajos, con las tareas que ya se registran. Desde la
// parte 4 también la cantidad hecha por etapa y las paradas en la OT; desde
// la parte 6, los módulos hechos contra el total y las no conformidades; desde
// la parte 8, el costo de mano de obra (solo el dueño, con costoHora); desde
// la parte 9, cuántos sueltos hay y cuántos están en acopio y cargados; desde
// la parte 10, los bultos cargados y si la carga está firmada; desde Stock
// parte 16, el material necesario contra el retirado. Desde la auditoría del
// 22/10, el estado de cada etapa de la ruta (como en el Tablero), que se ve
// aunque nadie registre tareas. Desde la Minuta (parte M3), 📝 En las
// minutas: lo que se dijo de la OT en las reuniones (solo gerencia). Desde el
// 04/11, 📄 Ver PDF de la OT (carpeta de Drive, PdfOt.jsx). Desde el 22/11,
// la casilla "Lleva IVA (21 %)" debajo del precio (IvaOt.jsx, migración 201).
import { useContext, useEffect, useMemo, useState } from "react";
import { AuthContext } from "../context/AuthContext";
import { BotonAvance } from "./BotonAvance";
import { sb, sbGetAll } from "../lib/supabase";
import { resumirOp, fmtHoras } from "../lib/detalleOp";
import { buscarDivision } from "../lib/rutas";
import { fechaCorta, materialOt } from "../lib/ot";
import { esEtapaDeModulos, textoModulos, nombreDefecto, nombreDecision } from "../lib/calidad";
import { costoOp, fmtPesos } from "../lib/costo";
import { resumenSueltos } from "../lib/sueltos";
import { avancePiezas, reglasPieza, nombresEtapas, pct as pctPiezas, porcentajeOt } from "../lib/piezas";
import { estadoCarga } from "../lib/carga";
import { estadoActa, NOMBRE_ESTADO_ACTA } from "../lib/acta";
import { filasTablero, ESTADO_INFO } from "../lib/avance";
import { hoyArg } from "../lib/dates";
import MaterialOt from "./MaterialOt";
import CostoMaterialesOt from "./CostoMaterialesOt";
import CostoFinalOt from "./CostoFinalOt";
import CostoRealOt from "./CostoRealOt";
import HorasOt from "./HorasOt";
import AvanceManualOt from "./AvanceManualOt";
import { CambiosTiempoOt } from "./AjusteTiempo";
import SelectorSemana from "./SelectorSemana";
import { tipoDeOt, nombreTipo } from "../lib/tipoProyecto";
import { useEscape } from "../hooks/useEscape";
import MinutasDeOt from "./MinutasDeOt";
import HistorialOt from "./HistorialOt";
import PausaOt from "./PausaOt";
import LustradoOt from "./LustradoOt";
import InstalacionOt from "./InstalacionOt";
import DisenoTecnicaOt from "./DisenoTecnicaOt";
import { TituloOt } from "./NombreOt";
import { PdfDeOt } from "./PdfOt";
import IvaOt from "./IvaOt";

// 4.5 → "4,5 min"; 95 → "1 h 35 min"
function fmtPorUnidad(min) {
  return min < 60 ? `${Number(min.toFixed(1)).toLocaleString("es-AR")} min` : fmtHoras(min);
}

function Dato({ label, valor }) {
  return (
    <div className="bg-gypi-surface rounded-xl p-3 border border-gypi-border">
      <div className="text-xs text-gypi-dim">{label}</div>
      <div className="text-base font-bold text-gypi-text mt-0.5">{valor}</div>
    </div>
  );
}

// Mismos colores que las celdas del Tablero
function claseEstado(estado) {
  switch (estado) {
    case "aprobada":
    case "terminada": return "bg-gypi-green/15 text-gypi-green";
    case "en_curso": return "bg-gypi-amber/15 text-gypi-amber-ink";
    default: return "bg-gypi-surf-hi text-gypi-dim";
  }
}

function Barra({ pct }) {
  // Ancho en pasos de 10 % con clases fijas (sin estilos sueltos)
  const pasos = ["w-0", "w-[10%]", "w-[20%]", "w-[30%]", "w-[40%]", "w-1/2", "w-[60%]", "w-[70%]", "w-[80%]", "w-[90%]", "w-full"];
  const i = Math.max(0, Math.min(10, Math.round(pct / 10)));
  return (
    <div className="h-2 rounded bg-gypi-surf-hi overflow-hidden mt-1.5">
      <div className={`h-full rounded bg-gypi-amber ${pasos.at(i)}`} />
    </div>
  );
}

export default function DetalleOp({ proyecto, empresaId, etapas = [], divisiones = [], causas = [], defectos = [], costoHora = null, verCostos = false, precio, precioEstimado = false, puedeVerPrecio = false, modoObjetivo = null, puedeCambiarSemana = false, onClose, onProyectoActualizado,
  pausas = [], usuarioNombre = null, onPausaCambiada, lustrados = [], onLustradoCambiado }) {
  useEscape(onClose);
  // Checkeo manual (141): lo guardado acá se ve sin volver a abrir el detalle
  const [avanceManual, setAvanceManual] = useState(undefined);
  const [semana, setSemana] = useState(null); // SEMANA cambiada acá (144)
  const [tareas, setTareas] = useState(null);
  const [noConformes, setNoConformes] = useState([]);
  const [sueltos, setSueltos] = useState([]);
  const [piezas, setPiezas] = useState({ piezas: [], pasos: [] });
  const [carga, setCarga] = useState({ bultos: [], fila: null });
  const [acta, setActa] = useState({ fila: null, pendientes: [] });
  const [avance, setAvance] = useState([]);
  const [empleados, setEmpleados] = useState([]);
  const [error, setError] = useState(null);
  // P2 (07/12): 📈 Avance desde el detalle; al anotar algo se vuelve a leer
  const { usuario } = useContext(AuthContext) || {};
  const [recarga, setRecarga] = useState(0);

  useEffect(() => {
    if (!proyecto?.ot || !empresaId) return;
    let vivo = true;
    (async () => {
      try {
        const ot = encodeURIComponent(proyecto.ot);
        const [regs, emps, ncs, sts, bultos, cargas, actas, pendientes, pzs, pasos, av] = await Promise.all([
          sbGetAll(`registro_actividades?empresa_id=eq.${empresaId}&codigo_proyecto=eq.${ot}&select=id,empleado_id,legajo,fecha,hora_inicio,hora_fin,etapa,tipo,causa,cantidad,duracion_min&order=hora_inicio.asc`),
          sb.get(`empleados?empresa_id=eq.${empresaId}&select=id,legajo,nombre,apodo`).catch(() => []),
          // Sin la migración 101 no hay tabla: el detalle sigue sin ese dato
          sb.get(`no_conformidades?empresa_id=eq.${empresaId}&ot=eq.${ot}&select=id,defecto,cantidad,pieza,decision,minutos_retrabajo,created_at&order=created_at.desc`).catch(() => []),
          // Sin la migración 103, igual
          sb.get(`sueltos_ot?empresa_id=eq.${empresaId}&ot=eq.${ot}&select=id,acopio,carga`).catch(() => []),
          // Sin la migración 104, igual
          sb.get(`bultos_ot?empresa_id=eq.${empresaId}&ot=eq.${ot}&select=id,cargado`).catch(() => []),
          sb.get(`cargas_ot?empresa_id=eq.${empresaId}&ot=eq.${ot}&select=faltantes,firma_carga_por,firma_instalacion_por&limit=1`).catch(() => []),
          // Sin la migración 105, igual
          sb.get(`actas_ot?empresa_id=eq.${empresaId}&ot=eq.${ot}&select=firmada_at,cliente_nombre&limit=1`).catch(() => []),
          sb.get(`pendientes_obra?empresa_id=eq.${empresaId}&ot=eq.${ot}&select=id,resuelto`).catch(() => []),
          // Sin las migraciones 109 y 110 (piezas con QR), igual
          sbGetAll(`piezas_ot?empresa_id=eq.${empresaId}&ot=eq.${ot}&select=id,etapas&order=id.asc`).then((r) => r.data || []).catch(() => []),
          sbGetAll(`pasos_pieza?empresa_id=eq.${empresaId}&ot=eq.${ot}&select=pieza_id,etapa&order=id.asc`).then((r) => r.data || []).catch(() => []),
          // Sin la migración 100, sin estado de las etapas
          sb.get(`avance_etapas?empresa_id=eq.${empresaId}&ot=eq.${ot}&select=ot,etapa,estado,terminada_at,aprobada_at`).catch(() => []),
        ]);
        if (!vivo) return;
        setNoConformes(ncs || []);
        setSueltos(sts || []);
        setPiezas({ piezas: Array.isArray(pzs) ? pzs : [], pasos: Array.isArray(pasos) ? pasos : [] });
        setCarga({ bultos: bultos || [], fila: cargas?.[0] || null });
        setActa({ fila: actas?.[0] || null, pendientes: pendientes || [] });
        setAvance(Array.isArray(av) ? av : []);
        setTareas(regs.data || []);
        setEmpleados(emps || []);
      } catch (e) {
        if (vivo) setError("No se pudo cargar el detalle de esta OT. Cerralo y volvé a abrirlo.");
        console.error(e);
      }
    })();
    return () => { vivo = false; };
  }, [proyecto?.ot, empresaId, recarga]);

  const division = buscarDivision(divisiones, proyecto?.division);
  const resumen = useMemo(
    () => (tareas ? resumirOp(tareas, { etapas, division, empleados, causas }) : null),
    [tareas, etapas, division, empleados, causas]
  );
  const maxEtapa = resumen ? Math.max(1, ...resumen.etapas.map((e) => e.min)) : 1;
  const costo = useMemo(() => costoOp(resumen, costoHora), [resumen, costoHora]);
  const resSueltos = resumenSueltos(sueltos);
  // % de producción por escaneo (parte 25): piezas escaneadas sobre el total
  const reglas = reglasPieza(etapas);
  const avanceEscaneo = piezas.piezas.length ? avancePiezas(piezas.piezas, piezas.pasos, reglas.map((r) => r.codigo)) : [];
  const pctEscaneo = porcentajeOt(avanceEscaneo);
  const nombres = nombresEtapas(etapas);
  const iconos = Object.fromEntries(reglas.map((r) => [r.codigo, r.icon]));
  const resCarga = estadoCarga({ bultos: carga.bultos, carga: carga.fila });
  const resActa = estadoActa({ acta: acta.fila, pendientes: acta.pendientes });
  const material = materialOt(proyecto);
  // Etapas de la ruta con su estado: en curso si tiene horas o piezas escaneadas
  const etapasOt = useMemo(() => {
    if (!tareas || !proyecto?.ot) return [];
    const ot = String(proyecto.ot);
    const claves = new Set([
      ...tareas.filter((t) => Number(t.etapa) > 0).map((t) => `${ot}|${t.etapa}`),
      ...piezas.pasos.map((p) => `${ot}|${p.etapa}`),
    ]);
    return filasTablero([proyecto], { etapas, divisiones, avance, horas: claves, hoy: hoyArg() })[0]?.celdas || [];
  }, [tareas, piezas.pasos, proyecto, etapas, divisiones, avance]);

  return (
    // En la computadora se abre al costado, con la lista a la vista (auditoría 01/11, PR 5)
    <div className="fixed inset-0 z-200 flex items-end justify-center lg:items-stretch lg:justify-end" role="dialog" aria-label={`Detalle de la OT ${proyecto?.ot}`}>
      <div onClick={onClose} className="absolute inset-0 bg-black/60 lg:bg-black/20" />
      <div className="relative w-full max-w-[560px] bg-gypi-bg rounded-t-[20px] p-[20px_18px_30px] max-h-[90vh] overflow-y-auto border border-gypi-border text-gypi-text lg:max-w-[600px] lg:max-h-none lg:h-full lg:rounded-none lg:shadow-2xl">
        <div className="flex items-start gap-3 mb-4">
          <div className="flex-1 min-w-0">
            <div className="g-overline text-gypi-amber-ink">Orden {proyecto?.ot}</div>
            {/* Código · Cliente · Proyecto · Descripción, como en toda la app (02/11) */}
            <TituloOt proyecto={proyecto} />
            {(division?.label || proyecto?.division) && <div className="text-xs text-gypi-dim mt-0.5">{division?.label || proyecto?.division}</div>}
            {(proyecto?.fecha_entrega || proyecto?.cantidad != null || proyecto?.total_modulos) && (
              <div className="text-xs text-gypi-dim mt-0.5">
                {[proyecto?.fecha_entrega && `Entrega ${fechaCorta(proyecto.fecha_entrega)}`, proyecto?.cantidad != null && `Cantidad ${proyecto.cantidad}`, proyecto?.total_modulos && `${proyecto.total_modulos} módulos`].filter(Boolean).join(" · ")}
              </div>
            )}
            {precio != null && !precioEstimado && <div className="text-[13px] font-bold text-gypi-text mt-1">💲 Precio {fmtPesos(precio)} <span className="font-normal text-gypi-dim">sin IVA</span></div>}
            {/* Sin PRECIO en el Plan: el valor estimado por los materiales (23/11) */}
            {precio != null && precioEstimado && <div className="text-[13px] font-bold text-gypi-text mt-1">💲 Valor ≈ {fmtPesos(precio)} estimado <span className="font-normal text-gypi-dim">sin IVA · sin PRECIO en el Plan, sale de los materiales de la OT</span></div>}
            {/* 🧾 Lleva IVA (201): quien ve los precios la marca; Finanzas suma el 21 % */}
            {puedeVerPrecio && <IvaOt proyecto={proyecto} precio={precioEstimado ? undefined : precio} onGuardado={onProyectoActualizado} />}
            {puedeCambiarSemana && modoObjetivo && (
              <div className="mt-1.5">
                <SelectorSemana proyecto={{ ...proyecto, ...semana }} modo={modoObjetivo} hoy={hoyArg()} compacto
                  onCambio={(c) => { setSemana(c); onProyectoActualizado?.(c); }} />
              </div>
            )}
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="min-w-[44px] min-h-[44px] bg-transparent border-none text-2xl cursor-pointer text-gypi-text">✕</button>
        </div>

        {/* 📄 PDF de la OT desde la carpeta de Drive (04/11) */}
        <PdfDeOt ot={proyecto?.ot} />

        {/* ⏸ Pausa (151): gestión la pone y la saca; los demás ven si está en pausa */}
        <PausaOt ot={proyecto?.ot} pausas={pausas} puedePausar={puedeCambiarSemana && proyecto?.estado !== "cerrado"}
          usuarioNombre={usuarioNombre} onCambio={onPausaCambiada} />

        {/* 🎨 Lustrado tercerizado (221): gestión marca que lleva, cuándo salió y cuándo volvió */}
        <LustradoOt ot={proyecto?.ot} lustrados={lustrados} puedeEditar={puedeCambiarSemana && proyecto?.estado !== "cerrado"}
          usuarioNombre={usuarioNombre} onCambio={onLustradoCambiado} />

        {material.length > 0 && (
          <section className="mb-4" aria-label="Material de producción">
            <div className="g-label mb-1.5">🪵 Material de producción</div>
            <div className="grid grid-cols-2 gap-2">
              {material.map((m) => <Dato key={m.label} label={m.label} valor={m.valor} />)}
              {tipoDeOt(proyecto).id && <Dato label="Tipo de proyecto" valor={nombreTipo(tipoDeOt(proyecto).id)} />}
            </div>
            {material.some((m) => m.delMrp) && <p className="m-0 mt-1.5 text-xs text-gypi-dim">📦 El Plan de trabajo no los trae: salen de las necesidades del MRP y se usan para estimar los tiempos.</p>}
          </section>
        )}

        {/* 📐 Diseño y Técnica (159): etapas del Plan y clase A/B/C; gestión elige la clase */}
        <DisenoTecnicaOt proyecto={proyecto} empresaId={empresaId} puedeEditar={puedeCambiarSemana} onGuardado={onProyectoActualizado} />

        {/* 🔧 Instalación (153): días de obra para el plan de instalación; gestión los corrige */}
        <InstalacionOt proyecto={proyecto} puedeEditar={puedeCambiarSemana} onGuardado={onProyectoActualizado} />

        {etapasOt.length > 0 && (
          <section className="mb-4" aria-label="Etapas de la OT">
            <div className="g-label mb-1.5">Etapas{proyecto?.liberada_at ? " · OT liberada" : ""}</div>
            <ul className="list-none m-0 p-0 flex flex-col gap-1.5">
              {etapasOt.map((c) => (
                <li key={c.codigo} className={`flex items-center gap-2 bg-gypi-surface rounded-xl p-3 border border-gypi-border ${c.estado === "no_aplica" ? "opacity-60" : ""}`}>
                  {c.etapa.icon && <span className="text-lg">{c.etapa.icon}</span>}
                  <span className={`flex-1 min-w-0 text-[14px] font-bold truncate ${c.estado === "no_aplica" ? "line-through" : ""}`}>{c.etapa.nombre}</span>
                  <span className={`text-[12px] font-bold px-2 py-1 rounded-lg ${claseEstado(c.estado)}`}>
                    {ESTADO_INFO[c.estado]?.nombre || c.estado}
                    {(c.fila?.terminada_at || c.fila?.aprobada_at) && c.estado !== "no_aplica" ? ` el ${fechaCorta((c.fila.terminada_at || c.fila.aprobada_at).slice(0, 10))}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {pctEscaneo != null && (
          <section className="mb-4" aria-label="Avance de producción por escaneo">
            <div className="flex items-center gap-2 mb-1.5">
              <div className="g-label flex-1">🧩 Producción por escaneo</div>
              <div className="font-heading text-lg font-bold text-gypi-amber-ink">{pctEscaneo}%</div>
            </div>
            <div className="text-xs text-gypi-dim mb-1.5">{piezas.piezas.length === 1 ? "1 pieza" : `${piezas.piezas.length} piezas`} en la OT. Cuenta las piezas escaneadas en cada etapa.</div>
            <div className="flex flex-col gap-1.5">
              {avanceEscaneo.map((a) => (
                <div key={a.codigo} className="bg-gypi-surface rounded-xl p-3 border border-gypi-border">
                  <div className="flex items-center gap-2">
                    {iconos[a.codigo] && <span className="text-lg">{iconos[a.codigo]}</span>}
                    <span className="flex-1 min-w-0 text-[13px] font-bold truncate">{nombres[a.codigo] || `Etapa ${a.codigo}`}</span>
                    <span className="text-[13px] font-bold">{pctPiezas(a.pasaron, a.total)}%</span>
                  </div>
                  <Barra pct={pctPiezas(a.pasaron, a.total)} />
                  <div className="text-xs text-gypi-dim mt-1">{a.pasaron} de {a.total} piezas</div>
                </div>
              ))}
            </div>
          </section>
        )}

        <BotonAvance usuario={usuario} etapas={etapas} divisiones={divisiones} contexto={{ proyecto }}
          onHecho={() => setRecarga((n) => n + 1)} className="g-btn g-btn-secondary w-full min-h-[48px] text-[15px] mb-3">📈 Anotar avance de esta OT</BotonAvance>

        <AvanceManualOt proyecto={avanceManual === undefined ? proyecto : { ...proyecto, avance_manual: avanceManual }} etapas={etapas} divisiones={divisiones}
          piezas={avanceEscaneo.map((a) => ({ ot: proyecto?.ot, etapa: a.codigo, total: a.total, pasaron: a.pasaron }))}
          onGuardado={(v) => { setAvanceManual(v); onProyectoActualizado?.({ id: proyecto.id, avance_manual: v }); }} />

        {puedeCambiarSemana && <CambiosTiempoOt ot={proyecto?.ot} />}

        {resSueltos.total > 0 && (
          <div className="text-xs text-gypi-dim mb-3">📦 Sueltos: {resSueltos.total === 1 ? "1 ítem" : `${resSueltos.total} ítems`} · Acopio {resSueltos.acopio} de {resSueltos.total} · Carga {resSueltos.carga} de {resSueltos.total}</div>
        )}

        {resCarga.bultos > 0 && (
          <div className="text-xs text-gypi-dim mb-3">🚚 Carga: {resCarga.firmada ? `firmada${resCarga.conFaltantes ? ", con faltantes" : ""}` : `${resCarga.bultosCargados} de ${resCarga.bultos} bultos cargados${resCarga.empezada ? " · falta una firma" : ""}`}</div>
        )}

        {NOMBRE_ESTADO_ACTA[resActa.estado] && (
          <div className="text-xs text-gypi-dim mb-3">{NOMBRE_ESTADO_ACTA[resActa.estado]}{resActa.firmada ? ` · acta firmada por ${acta.fila.cliente_nombre}` : ""}{resActa.abiertos ? ` · ${resActa.abiertos === 1 ? "1 pendiente" : `${resActa.abiertos} pendientes`}` : ""}</div>
        )}

        <MaterialOt ot={proyecto?.ot} empresaId={empresaId} />
        {verCostos && <CostoRealOt ot={proyecto?.ot} />}
        {verCostos && <CostoFinalOt proyecto={proyecto} />}
        {verCostos && <CostoMaterialesOt ot={proyecto?.ot} />}
        {puedeCambiarSemana && <HorasOt ot={proyecto?.ot} />}

        {error ? (
          <div role="alert" className="text-sm text-gypi-red">{error}</div>
        ) : !resumen ? (
          <div className="gypi-dots py-6"><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /></div>
        ) : resumen.tareas === 0 ? (
          // Sin tareas registradas (ya no se usa "Iniciar Tarea"): no hay horas ni costo para mostrar
          etapasOt.length === 0 && pctEscaneo == null && (
            <div className="text-sm text-gypi-dim py-4">Todavía no hay avance en esta OT: nadie escaneó piezas ni marcó etapas.</div>
          )
        ) : (<>
          <div className="grid grid-cols-3 gap-2 mb-4">
            <Dato label="Horas trabajadas" valor={fmtHoras(resumen.totalMin)} />
            <Dato label="Personas" valor={resumen.personas.length} />
            <Dato label="Días" valor={resumen.dias} />
          </div>
          {resumen.desde && (
            <div className="text-xs text-gypi-dim mb-3">
              {resumen.desde === resumen.hasta ? `Trabajada el ${fechaCorta(resumen.desde)}` : `Del ${fechaCorta(resumen.desde)} al ${fechaCorta(resumen.hasta)}`}
              {resumen.ahoraTrabajando.length > 0 && ` · Ahora: ${resumen.ahoraTrabajando.join(", ")}`}
            </div>
          )}

          {costo && (
            <section aria-label="Costo de mano de obra" className="mb-4">
              <div className="g-label mb-1.5">Costo de mano de obra (solo lo ves vos)</div>
              <div className="bg-gypi-surface rounded-xl p-3 border border-gypi-border">
                {[
                  ["Fábrica", costo.fabricaMin, costo.fabrica],
                  ["Paradas en esta OT", costo.paradaMin, costo.paradas],
                  ["Instalación", costo.instalacionMin, costo.instalacion],
                ].filter(([, min], i) => i === 0 || min > 0).map(([nombre, min, pesos]) => (
                  <div key={nombre} className="flex items-center gap-2 text-[13px] py-0.5">
                    <span className="flex-1">{nombre}</span>
                    <span className="text-xs text-gypi-dim">{fmtHoras(min)}</span>
                    <span className="w-24 text-right font-bold">{fmtPesos(pesos)}</span>
                  </div>
                ))}
                <div className="flex items-center gap-2 text-[14px] font-bold border-t border-gypi-border mt-1.5 pt-1.5">
                  <span className="flex-1">Total</span>
                  <span className="w-24 text-right">{fmtPesos(costo.total)}</span>
                </div>
              </div>
              <div className="text-xs text-gypi-dim mt-1">A {fmtPesos(costoHora)} la hora. Se cambia en Más → Producción → Costo.</div>
            </section>
          )}

          <div className="g-label mb-1.5">Horas por etapa</div>
          <div className="flex flex-col gap-1.5 mb-4">
            {resumen.etapas.map((e) => (
              <div key={e.codigo} className="bg-gypi-surface rounded-xl p-3 border border-gypi-border">
                <div className="flex items-center gap-2">
                  <span className="text-lg">{e.icon}</span>
                  <span className="flex-1 min-w-0 text-[13px] font-bold truncate">{e.nombre}</span>
                  <span className="text-[13px] font-bold">{fmtHoras(e.min)}</span>
                </div>
                <Barra pct={(e.min / maxEtapa) * 100} />
                <div className="text-xs text-gypi-dim mt-1">
                  {e.personas.length ? e.personas.join(", ") : "Sin tareas todavía"}
                  {e.retrabajoMin > 0 && ` · ${fmtHoras(e.retrabajoMin)} de retrabajo`}
                  {resumen.tieneRuta && !e.enRuta && " · fuera de la ruta"}
                </div>
                {e.unidad && (e.cantidad > 0 || (esEtapaDeModulos(e) && proyecto?.total_modulos)) && (
                  <div className="text-xs text-gypi-dim mt-0.5">
                    {esEtapaDeModulos(e) && proyecto?.total_modulos
                      ? `${textoModulos(e.cantidad, proyecto.total_modulos)} ${e.unidad}`
                      : `${Number(e.cantidad.toFixed(2))} ${e.unidad}`}
                    {e.minPorUnidad != null && ` · ${fmtPorUnidad(e.minPorUnidad)} por ${e.unidad}`}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="g-label mb-1.5">Quién trabajó</div>
          <div className="flex flex-col gap-1.5 mb-4">
            {resumen.personas.map((p) => (
              <div key={p.nombre} className="flex items-center gap-2 bg-gypi-surface rounded-xl p-3 border border-gypi-border">
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-bold truncate">{p.nombre}</div>
                  <div className="text-xs text-gypi-dim truncate">{p.etapas.join(", ")}</div>
                </div>
                <span className="text-[13px] font-bold">{fmtHoras(p.min)}</span>
              </div>
            ))}
          </div>

          <div className="g-label mb-1.5">Retrabajos</div>
          {resumen.retrabajos.length === 0 ? (
            <div className="text-[13px] text-gypi-dim mb-4">Sin retrabajos registrados.</div>
          ) : (
            <div className="flex flex-col gap-1.5 mb-4">
              {resumen.retrabajos.map((r) => (
                <div key={r.tipo} className="flex items-center gap-2 bg-gypi-surface rounded-xl p-3 border border-gypi-border">
                  <span className="flex-1 text-[13px] font-bold">{r.nombre}</span>
                  <span className="text-xs text-gypi-dim">{r.veces === 1 ? "1 vez" : `${r.veces} veces`}</span>
                  <span className="text-[13px] font-bold">{fmtHoras(r.min)}</span>
                </div>
              ))}
            </div>
          )}
          <div className="g-label mb-1.5">Paradas en esta OT</div>
          {resumen.paradas.length === 0 ? (
            <div className="text-[13px] text-gypi-dim mb-4">Sin paradas registradas en esta OT.</div>
          ) : (
            <div className="flex flex-col gap-1.5 mb-4">
              {resumen.paradas.map((p) => (
                <div key={p.causa} className="flex items-center gap-2 bg-gypi-surface rounded-xl p-3 border border-gypi-border">
                  <span className="flex-1 min-w-0 text-[13px] font-bold truncate">{p.nombre}</span>
                  <span className="text-xs text-gypi-dim">{p.veces === 1 ? "1 vez" : `${p.veces} veces`}</span>
                  <span className="text-[13px] font-bold">{fmtHoras(p.min)}</span>
                </div>
              ))}
            </div>
          )}
          <div className="text-xs text-gypi-dim mb-4">Las paradas cuentan desde que se anotan con la OT en la que se estaba; las anteriores no tienen OT.</div>

        </>)}
        {noConformes.length > 0 && (<>
          <div className="g-label mb-1.5">No conformidades</div>
          <div className="flex flex-col gap-1.5">
            {noConformes.map((nc) => (
              <div key={nc.id} className="flex items-center gap-2 bg-gypi-surface rounded-xl p-3 border border-gypi-border">
                <span className="w-10 font-mono text-[12px] font-bold text-gypi-red">{nc.defecto}</span>
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-bold truncate">{nombreDefecto(defectos, nc.defecto)}</div>
                  <div className="text-xs text-gypi-dim truncate">
                    {[nc.cantidad > 1 ? `${nc.cantidad} piezas` : "1 pieza", nc.pieza, nc.minutos_retrabajo ? `${nc.minutos_retrabajo} min de retrabajo` : null].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <span className={`text-xs font-bold ${nc.decision ? "text-gypi-green" : "text-gypi-red"}`}>{nc.decision ? nombreDecision(nc.decision) : "Sin decidir"}</span>
              </div>
            ))}
          </div>
        </>)}
        <MinutasDeOt ot={proyecto?.ot} />
        <HistorialOt ot={proyecto?.ot} etapas={etapas} />
      </div>
    </div>
  );
}
