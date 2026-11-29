"use client";
// app/components/MinutaScreen.jsx — Producción → 📝 Minuta (Minuta, parte M1;
// migración 150; diseño en notes/diseno-minuta-buenos-dias.md).
//
// La minuta de la reunión de Buenos Días con las secciones de la minuta v2 en
// papel. Cada renglón se elige de lo que ya está en Gypi: las OT (con su
// división, proyecto y cliente), las personas, los artículos del inventario,
// los proveedores y los vehículos. Siempre se puede escribir a mano lo que no
// está (un instalador de afuera, una obra sin OT). Solo Dueño / Gerencia.
// Se guarda por /api/minutas; se imprime o se baja en PDF con el formato v2.
// Desde el 29/11 (auditoría 28/11, C3) las partes viven en app/components/minuta/:
// Campos (cajas con sugerencias, semáforo, cliente, instaladores), Calendario,
// Renglon (revisión de ayer y cada renglón) y Ventanas (agregar, participantes).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch, sb, sbGetAll } from "../lib/supabase";
import { hoyArg } from "../lib/dates";
import {
  AREAS_DYT, BLOQUES, CLAVE_CONFIG_MINUTA, seccion as seccionPorId, datosDeOt, pedidoDesdeMinuta,
  textoCantidad, duracionMinutos, renglonQueSigue, seguimientoPendiente, SECCIONES_SEGUIMIENTO,
  faltantesMinuta, hora, imprimirMinuta, participantesDe, clientesDe, listaUnica, tiposFeedbackDe,
  renglonNuevo, renglonesParaGuardar, seccionesDe,
} from "../lib/minutas";
import { nombreDivisionOt } from "../lib/avance";
import { sugerenciasPendientes } from "../lib/minutasPrecarga";
import { armarRevision, SECCION_REVISION } from "../lib/minutasRevision";
import { useAuth } from "../context/AuthContext";
import { tieneModulo } from "../lib/modulos";
import { Chip, Spinner } from "./ui";
import { useToast } from "./ui/Toast";
import { mapaOts, otCompleta, textoOt, textoRenglonOt } from "../lib/nombreOt";
import { conteoBloques, ordenRenglones, renglonVecino, resumenRenglon, resumenSeccion, textoResumenSeccion } from "../lib/minutaVivo";
import { confirmar } from "./ui/Confirmador";
import { fechaCorta } from "./minuta/comun";
import { Campo } from "./minuta/Campos";
import CalendarioMinuta from "./minuta/Calendario";
import { RevisionAyer, Renglon, useEsAncho, RenglonCorto } from "./minuta/Renglon";
import { ParaAgregar, detalleSugerencia, RevisionFeedback, ElegirPersona, EditarParticipantes } from "./minuta/Ventanas";

const MINUTA_VACIA = { inicio: null, cierre: null, modera: "", registra: "", asistentes: [], notas: "", estado: "abierta" };

export default function MinutaScreen({ empresa = null }) {
  const toast = useToast();
  const [fecha, setFecha] = useState(hoyArg());
  const [minuta, setMinuta] = useState(MINUTA_VACIA);
  const [items, setItems] = useState([]);
  const [historial, setHistorial] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [cambios, setCambios] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [participantes, setParticipantes] = useState([]);
  const [editarGente, setEditarGente] = useState(false);
  const [otsCrudas, setOtsCrudas] = useState([]);
  const [sugeridos, setSugeridos] = useState(null);
  const [abiertos, setAbiertos] = useState([]);
  const [revisionAyer, setRevisionAyer] = useState(null);
  const [revision, setRevision] = useState(false);
  const [otrasListas, setOtrasListas] = useState({ personas: [], instaladores: [], articulos: [], proveedores: [], vehiculos: [] });
  const [configMinuta, setConfigMinuta] = useState(null);
  // En vivo (03/11): un solo renglón abierto, secciones plegables y barra de secciones
  const [abierto, setAbierto] = useState(null);
  const [plegados, setPlegados] = useState({});
  const [activa, setActiva] = useState(null);
  const esAncho = useEsAncho();
  const scrollRef = useRef(null);
  const { divisiones } = useAuth();
  // La división de la OT se guarda con su nombre (en proyectos puede estar el id)
  const listas = useMemo(() => ({
    ...otrasListas,
    porOt: mapaOts(otsCrudas),
    ots: otsCrudas.map((p) => {
      const division = p.division ? nombreDivisionOt(divisiones || [], p.division) : null;
      const dato = { ...p, division };
      return { valor: p.ot, label: textoOt(p), detalle: [division, p.estado === "cerrado" ? "cerrada" : ""].filter(Boolean).join(" · "), dato };
    }),
    clientes: clientesDe(otsCrudas, configMinuta),
    tiposFeedback: tiposFeedbackDe(configMinuta),
    agregarCliente: (c) => agregarAConfig("clientes", c),
    agregarTipoFeedback: (t) => agregarAConfig("tipos_feedback", t),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [otsCrudas, otrasListas, divisiones, configMinuta]);

  // Lo que se elige en los buscadores: si alguna lista no se puede leer, se escribe a mano
  useEffect(() => {
    const leer = (p, o) => sbGetAll(p, o).then((r) => r.data || []).catch(() => []);
    Promise.all([
      leer("proyectos?select=ot,cliente,obra,proyecto,descripcion,division,estado&order=ot.desc", { maxFilas: 5000 }),
      leer("empleados?activo=eq.true&select=id,nombre,division&order=nombre.asc", { maxFilas: 2000 }),
      leer("articulos_stock?select=sku,nombre,unidad&order=nombre.asc", { maxFilas: 20000 }),
      leer("proveedores?select=id,nombre&order=nombre.asc", { maxFilas: 2000 }),
      leer("vehiculos?activo=eq.true&select=id,patente,marca,modelo&order=patente.asc", { maxFilas: 200 }),
      sb.get(`config_sistema?clave=eq.${CLAVE_CONFIG_MINUTA}&select=valor&limit=1`).catch(() => []),
      // Los marcados como instalador (116); sin la columna, la lista queda vacía y se usa "Otro…"
      leer("empleados?activo=eq.true&es_instalador=eq.true&select=id,nombre&order=nombre.asc", { maxFilas: 500 }),
    ]).then(([ots, personas, articulos, proveedores, vehiculos, config, instaladores]) => {
      // Las cerradas van al final: lo de hoy son casi siempre las abiertas
      const orden = [...ots].sort((a, b) => (a.estado === "cerrado") - (b.estado === "cerrado"));
      setOtsCrudas(orden);
      setOtrasListas({
        personas: personas.map((e) => ({ valor: e.id, label: e.nombre, detalle: e.division || "" })),
        instaladores: instaladores.map((e) => ({ valor: e.id, label: e.nombre })),
        articulos: articulos.map((a) => ({ valor: a.sku, label: a.nombre || a.sku, detalle: [a.sku, a.unidad].filter(Boolean).join(" · ") })),
        proveedores: proveedores.map((p) => ({ valor: String(p.id), label: p.nombre })),
        vehiculos: vehiculos.map((v) => ({ valor: String(v.id), label: [v.patente, v.marca, v.modelo].filter(Boolean).join(" ") })),
      });
      setParticipantes(participantesDe(config?.[0]?.valor));
      setConfigMinuta(config?.[0]?.valor || {});
    });
  }, []);

  const cargarHistorial = useCallback(async () => {
    const r = await apiFetch("/api/minutas").catch(() => null);
    const j = await r?.json().catch(() => null);
    if (r?.ok) setHistorial(j.minutas || []);
  }, []);

  const cargar = useCallback(async (dia) => {
    setCargando(true);
    setAbierto(null);
    try {
      const r = await apiFetch(`/api/minutas?fecha=${dia}`);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "No se pudo leer la minuta");
      setMinuta(j.minuta ? { ...MINUTA_VACIA, ...j.minuta, modera: j.minuta.modera || "", registra: j.minuta.registra || "", notas: j.minuta.notas || "" } : MINUTA_VACIA);
      setItems((j.items || []).map((it) => ({ ...it, texto: it.texto || "", responsable: it.responsable || "", datos: it.datos || {} })));
      setCambios(false);
      setError(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => { cargar(fecha); }, [fecha, cargar]);
  // Lo que Gypi sugiere para ese día (parte M2); si no se puede leer, la minuta anda igual
  useEffect(() => {
    let vivo = true;
    setSugeridos(null);
    apiFetch(`/api/minutas?precarga=${fecha}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (vivo) setSugeridos(j?.sugeridos || {}); })
      .catch(() => { if (vivo) setSugeridos({}); });
    // Revisión de la minuta anterior (155)
    setRevisionAyer(null);
    apiFetch(`/api/minutas?revision=${fecha}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (vivo) setRevisionAyer(j || { anterior: null, items: [] }); })
      .catch(() => { if (vivo) setRevisionAyer({ anterior: null, items: [] }); });
    // Lo que sigue abierto de minutas anteriores (parte M3)
    setAbiertos([]);
    apiFetch(`/api/minutas?seguimiento=${fecha}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (vivo) setAbiertos(j?.items || []); })
      .catch(() => {});
    return () => { vivo = false; };
  }, [fecha]);
  useEffect(() => { cargarHistorial(); }, [cargarHistorial]);
  // Al abrir la minuta, la revisión de la anterior ya viene cargada (una vez por día)
  const revisionPuesta = useRef(null);
  useEffect(() => {
    if (cargando || !revisionAyer || minuta.estado === "cerrada" || revisionPuesta.current === fecha) return;
    revisionPuesta.current = fecha;
    const nuevos = armarRevision({ anterior: revisionAyer.anterior, items: revisionAyer.items || [], pedidos: revisionAyer.pedidos || [], hoy: fecha, ya: items });
    if (nuevos.length) setItems((l) => [...nuevos, ...l]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cargando, revisionAyer, fecha]);

  const cerrada = minuta.estado === "cerrada";
  const cambiarMinuta = (c) => { setMinuta((m) => ({ ...m, ...c })); setCambios(true); };
  const cambiarItem = (id, c) => { setItems((l) => l.map((it) => (it.id === id ? { ...it, ...c } : it))); setCambios(true); };
  const sacarItem = (id) => { setItems((l) => l.filter((it) => it.id !== id)); setCambios(true); setAbierto((a) => (a === id ? null : a)); };
  // Un renglón nuevo se abre solo para completarlo
  const agregar = (seccionId, extra = {}) => {
    const nuevo = renglonNuevo(seccionId, seccionId === "compra" ? { tipo: "normal", ...extra } : extra);
    setItems((l) => [...l, nuevo]);
    setAbierto(nuevo.id);
    setCambios(true);
  };
  const otDe = (ot) => listas.ots.find((o) => o.valor === ot)?.dato || null;
  const agregarSugeridos = (seccionId, lista) => {
    const nuevos = lista.map((x) => {
      const p = otDe(x.ot);
      return renglonNuevo(seccionId, {
        ...(p ? datosDeOt(p) : { ot: x.ot }),
        texto: x.texto || "", semaforo: x.semaforo || null, ...(x.tipo ? { tipo: x.tipo } : {}), fecha_objetivo: x.fecha_objetivo || null, datos: { ...(x.datos || {}) },
      });
    });
    setItems((l) => [...l, ...nuevos]);
    if (nuevos.length === 1) setAbierto(nuevos[0].id);
    setCambios(true);
  };
  const agregarQueSiguen = (lista) => {
    const nuevos = lista.map((it) => renglonQueSigue(it, it.fecha));
    setItems((l) => [...l, ...nuevos]);
    if (nuevos.length === 1) setAbierto(nuevos[0].id);
    setCambios(true);
  };
  const orden = useMemo(() => ordenRenglones(items), [items]);
  const conteos = useMemo(() => conteoBloques(items), [items]);
  const plegar = (clave) => setPlegados((p) => ({ ...p, [clave]: !p[clave] }));
  const alternarRenglon = (id) => setAbierto((a) => (a === id ? null : id));
  const mover = useCallback((paso) => setAbierto((a) => renglonVecino(orden, a, paso) || a), [orden]);
  // El renglón que se abre queda a la vista
  useEffect(() => {
    if (!abierto || typeof document === "undefined") return;
    document.getElementById(`renglon-${abierto}`)?.scrollIntoView?.({ block: "nearest" });
  }, [abierto, esAncho]);
  // En la computadora: ↑ / ↓ pasan de renglón y Esc lo cierra (fuera de las cajas de texto)
  useEffect(() => {
    if (!esAncho || !abierto) return undefined;
    const tecla = (e) => {
      const t = e.target;
      if (t && (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.isContentEditable)) return;
      if (e.key === "ArrowDown") { e.preventDefault(); mover(1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); mover(-1); }
      else if (e.key === "Escape") setAbierto(null);
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [esAncho, abierto, mover]);
  const irA = (id) => {
    setActiva(id);
    const el = typeof document !== "undefined" ? document.getElementById(`minuta-${id}`) : null;
    el?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };
  // ✓ Resuelto: se anota en el momento (también con la minuta cerrada); no pasa más al día siguiente
  async function resolver(it) {
    const resuelto = !it.resuelto_at;
    const r = await apiFetch("/api/minutas", { method: "POST", body: JSON.stringify({ accion: "resolver", id: it.id, resuelto }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast.error(j.error || "No se pudo marcar"); return; }
    setItems((l) => l.map((x) => (x.id === it.id ? { ...x, resuelto_at: j.item?.resuelto_at ?? null } : x)));
    toast.success(resuelto ? "✓ Marcado como resuelto" : "Vuelve a quedar abierto");
  }
  // 🛒 Crear pedido (parte M4): la compra pasa a Compras → Pedidos como un pedido de material
  const conCompras = tieneModulo(empresa, "compras");
  async function crearPedido(it) {
    const body = pedidoDesdeMinuta(it, fecha);
    if (body.error) { toast.error(body.error); return; }
    const r = await apiFetch("/api/compras", { method: "POST", body: JSON.stringify(body) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) { toast.error(j.error || "No se pudo crear el pedido"); return; }
    cambiarItem(it.id, { datos: { ...it.datos, pedido_id: j.pedido?.id ?? true } });
    toast.success("🛒 Pedido creado en Compras. Guardá la minuta para que quede anotado.");
  }
  const asistio = (nombre) => cambiarMinuta({ asistentes: minuta.asistentes.includes(nombre) ? minuta.asistentes.filter((n) => n !== nombre) : [...minuta.asistentes, nombre] });

  const elegirFecha = async (dia) => {
    if (!dia || dia === fecha) return;
    if (cambios && !(await confirmar("Hay cambios sin guardar en esta minuta. ¿Cambiar de día igual?", { titulo: "Cambios sin guardar", boton: "Cambiar de día", peligro: true }))) return;
    setFecha(dia);
  };

  async function guardar({ cerrar = false } = {}) {
    const faltan = faltantesMinuta(items);
    if (faltan.length) { toast.error(faltan[0]); return; }
    setGuardando(true);
    try {
      const body = {
        accion: "guardar", fecha, cerrar,
        minuta: {
          inicio: minuta.inicio ? hora(minuta.inicio) : null, cierre: minuta.cierre ? hora(minuta.cierre) : null,
          modera: minuta.modera || null, registra: minuta.registra || null, asistentes: minuta.asistentes, notas: minuta.notas || null,
        },
        items: renglonesParaGuardar(items),
      };
      const r = await apiFetch("/api/minutas", { method: "POST", body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "No se pudo guardar");
      setMinuta({ ...MINUTA_VACIA, ...j.minuta, modera: j.minuta.modera || "", registra: j.minuta.registra || "", notas: j.minuta.notas || "" });
      setItems((j.items || []).map((it) => ({ ...it, texto: it.texto || "", responsable: it.responsable || "", datos: it.datos || {} })));
      setCambios(false);
      if (j.aviso) toast.error(j.aviso);
      else toast.success(cerrar ? "✅ Minuta cerrada" : "✅ Minuta guardada");
      cargarHistorial();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setGuardando(false);
    }
  }

  async function reabrir() {
    const r = await apiFetch("/api/minutas", { method: "POST", body: JSON.stringify({ accion: "reabrir", fecha }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast.error(j.error || "No se pudo reabrir"); return; }
    setMinuta((m) => ({ ...m, estado: "abierta" }));
    toast.success("La minuta quedó abierta para corregirla");
  }

  // La configuración de la minuta (participantes, clientes y tipos agregados) se relee antes de escribir
  async function guardarConfig(cambiar) {
    const rows = await sb.get(`config_sistema?clave=eq.${CLAVE_CONFIG_MINUTA}&select=valor&limit=1`);
    const valor = cambiar(rows?.[0]?.valor || {});
    if (rows?.length) await sb.patch(`config_sistema?clave=eq.${CLAVE_CONFIG_MINUTA}`, { valor });
    else await sb.post("config_sistema", { clave: CLAVE_CONFIG_MINUTA, valor });
    setConfigMinuta(valor);
    return valor;
  }

  async function guardarParticipantes(lista) {
    try {
      await guardarConfig((v) => ({ ...v, participantes: lista }));
      setParticipantes(lista);
      setEditarGente(false);
      toast.success("✅ Participantes guardados");
    } catch (e) {
      toast.error(`No se pudo guardar: ${e.message}`);
    }
  }

  // "Agregar nuevo cliente" y el tipo "Otro" del feedback quedan en la lista para la próxima
  async function agregarAConfig(clave, texto) {
    try {
      await guardarConfig((v) => ({ ...v, [clave]: listaUnica(Array.isArray(v[clave]) ? v[clave] : [], [texto]) }));
      toast.success(clave === "clientes" ? `✅ Cliente "${texto}" agregado` : `✅ Tipo "${texto}" agregado a la lista`);
    } catch (e) {
      toast.error(`No se pudo agregar: ${e.message}`);
    }
  }

  const imprimir = () => {
    try {
      imprimirMinuta({ empresa: empresa?.nombre || "", minuta: { ...minuta, fecha }, items: renglonesParaGuardar(items), participantes, porOt: listas.porOt });
    } catch (e) { toast.error(e.message); }
  };

  const presentes = [...participantes.map((p) => p.nombre), ...minuta.asistentes.filter((n) => !participantes.some((p) => p.nombre === n))];
  const duracion = duracionMinutos(minuta.inicio && hora(minuta.inicio), minuta.cierre && hora(minuta.cierre));
  const de = (id) => items.filter((it) => it.seccion === id);

  if (error) {
    return <div className="flex-1 p-4"><div className="g-card p-4 text-[14px]" role="alert">{error}</div></div>;
  }

  // Los botones del renglón abierto: cerrar y, en la computadora, pasar al anterior / siguiente
  const propsRenglon = (s, it) => ({
    s, it, listas, disabled: cerrada, cambiar: (c) => cambiarItem(it.id, c), sacar: () => sacarItem(it.id),
    resolver: SECCIONES_SEGUIMIENTO.includes(s.id) && it.created_at ? () => resolver(it) : null,
    pedir: s.id === "compra" && conCompras ? () => crearPedido(it) : null,
  });
  const cabeceraAbierto = (s, it, enPanel = false) => {
    const r = resumenRenglon(it, s, listas.porOt);
    const b = BLOQUES.find((x) => x.id === s.bloque);
    const donde = [b?.numero ? `${b.numero}${s.letra || ""}` : "", s.letra || s.id === "dyt" ? s.titulo : b?.titulo, s.id === "dyt" ? AREAS_DYT.find((a) => a.id === it.area)?.label : ""].filter(Boolean).join(" · ");
    const i = orden.indexOf(it.id);
    return (
      <div className="flex items-start gap-2 mb-2">
        <div className="flex-1 min-w-0">
          {enPanel && <div className="text-[12px] text-gypi-mute">{donde}</div>}
          <div className={`font-bold text-gypi-text ${enPanel ? "text-[16px]" : "text-[14px] truncate"}`}>{r.punto ? `${r.punto} ` : ""}{r.titulo || "Renglón nuevo"}</div>
        </div>
        {enPanel && (
          <>
            <button type="button" className="g-btn g-btn-secondary" disabled={i <= 0} onClick={() => mover(-1)} aria-label="Renglón anterior">↑</button>
            <button type="button" className="g-btn g-btn-secondary" disabled={i < 0 || i >= orden.length - 1} onClick={() => mover(1)} aria-label="Renglón siguiente">↓</button>
          </>
        )}
        <button type="button" className="g-btn g-btn-primary" onClick={() => setAbierto(null)} aria-label="Listo, cerrar el renglón">Listo ▴</button>
      </div>
    );
  };
  // En el celular el renglón abierto se edita en su lugar; en la computadora, en el panel de la derecha
  const renglon = (s, it) => (abierto === it.id && !esAncho ? (
    <div key={it.id} id={`renglon-${it.id}`} className="scroll-mt-16">
      <Renglon {...propsRenglon(s, it)} resaltado cabecera={cabeceraAbierto(s, it)} />
    </div>
  ) : (
    <RenglonCorto key={it.id} s={s} it={it} porOt={listas.porOt} abierto={abierto === it.id} onAbrir={() => alternarRenglon(it.id)} />
  ));
  const itAbierto = esAncho && abierto ? items.find((it) => it.id === abierto) : null;
  const sAbierto = itAbierto ? seccionPorId(itAbierto.seccion) : null;

  const listaSeccion = (s) => {
    const plegada = !!plegados[s.id];
    const resumen = resumenSeccion(de(s.id), s);
    return (
    <div key={s.id} className="mb-3">
      {s.letra && (
        <h3 className="text-[14px] font-bold m-0 mt-2">
          <button type="button" aria-expanded={!plegada} onClick={() => plegar(s.id)}
            className="w-full flex items-center justify-between gap-2 bg-transparent border-none cursor-pointer text-left text-gypi-text text-[14px] font-bold min-h-[44px] px-0">
            <span>{s.letra}. {s.titulo} <span className="font-normal text-[12px] text-gypi-mute">· {textoResumenSeccion(resumen)}{resumen.falta ? ` · ${resumen.falta} con faltantes` : ""}</span></span>
            <span aria-hidden="true" className="text-gypi-mute">{plegada ? "▸" : "▾"}</span>
          </button>
        </h3>
      )}
      {!plegada && <>
      {s.ayuda && <p className="text-[12px] text-gypi-mute m-0 mb-2">{s.ayuda}</p>}
      {s.id === "prod_en_curso" && (
        <p className="text-[13px] m-0 mb-2">Proyectos en producción hoy: <b>{sugeridos?.prod_en_curso ? Math.max(sugeridos.prod_en_curso.length, de(s.id).length) : de(s.id).length}</b> en total.</p>
      )}
      {!cerrada && (
        <ParaAgregar titulo={`↩ Sigue abierto de minutas anteriores`} label={`Sigue abierto en ${s.titulo}`} alerta
          opciones={seguimientoPendiente(abiertos, items, s.id).map((it) => ({
            clave: it.id,
            nombre: textoRenglonOt(it, listas.porOt) || it.texto || "Sin detalle",
            detalle: [`del ${fechaCorta(it.fecha)}`, it.texto, it.responsable, it.fecha_objetivo ? `fecha ${fechaCorta(it.fecha_objetivo)}` : ""].filter(Boolean).join(" · "),
            valor: it,
          }))}
          onAgregar={agregarQueSiguen} />
      )}
      {!cerrada && sugeridos && (
        <ParaAgregar titulo="✨ Gypi sugiere" label={`Gypi sugiere para ${s.titulo}`}
          opciones={sugerenciasPendientes(sugeridos, items, s.id).map((x) => {
            if (s.id === "compra") {
              const nombre = [x.texto, textoCantidad(x)].filter(Boolean).join(" · ");
              const detalle = [x.tipo === "urgente" ? "🔴 Urgente" : "", x.ot ? textoOt(otCompleta(x.ot, listas.porOt)) : x.datos?.ots ? String(x.datos.ots).split(",").map((o) => textoOt(otCompleta(o, listas.porOt))).join(" / ") : ""].filter(Boolean).join(" · ");
              return { clave: x.clave, nombre, detalle, valor: x };
            }
            return { clave: x.clave, nombre: textoOt(otCompleta(x.ot, listas.porOt)), detalle: detalleSugerencia(x, s, fecha), valor: x };
          })}
          onAgregar={(l) => agregarSugeridos(s.id, l)} />
      )}
      {de(s.id).map((it) => renglon(s, it))}
      {!cerrada && <button type="button" className="g-btn g-btn-secondary" onClick={() => agregar(s.id)} aria-label={`Agregar a ${s.titulo}`}>＋ Agregar</button>}
      </>}
    </div>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto" ref={scrollRef}>
      {!cargando && (
        <nav aria-label="Secciones de la minuta" className="sticky top-0 z-10 border-b border-gypi-border bg-gypi-bg">
          <div className={`${esAncho ? "max-w-7xl" : "max-w-5xl"} mx-auto flex gap-1.5 overflow-x-auto fila-desliza px-3 py-2`}>
            {[
              { id: "cabecera", label: "Cabecera" },
              ...(items.some((it) => it.seccion === SECCION_REVISION) ? [{ id: "revision", label: `🔁 Revisión de ayer ${items.filter((it) => it.seccion === SECCION_REVISION && it.datos?.resultado).length}/${items.filter((it) => it.seccion === SECCION_REVISION).length}` }] : []),
              ...BLOQUES.map((b) => ({ id: b.id, label: `${b.numero ? `${b.numero} ` : b.id === "foco" ? "⭐ " : "🅿 "}${b.titulo}${conteos[b.id]?.total ? ` ${conteos[b.id].total}` : ""}`, falta: conteos[b.id]?.falta })),
              { id: "notas", label: "📝 Notas" },
              { id: "calendario", label: "📅 Calendario" },
            ].map((x) => (
              <span key={x.id} className="shrink-0">
                <Chip active={activa === x.id} onClick={() => irA(x.id)} aria-label={`Ir a ${x.label}${x.falta ? ` (${x.falta} con faltantes)` : ""}`}>
                  {x.label}{x.falta ? <span className="text-gypi-red-ink" aria-hidden="true"> ●</span> : null}
                </Chip>
              </span>
            ))}
          </div>
        </nav>
      )}
      <div className={`${esAncho ? "max-w-7xl" : "max-w-5xl"} mx-auto p-4 pb-28`}>
        <div className="flex flex-wrap items-end gap-2 mb-3">
          <Campo label="Día de la minuta">
            <input type="date" className="g-input w-full" aria-label="Día de la minuta" value={fecha} onChange={(e) => elegirFecha(e.target.value)} />
          </Campo>
          {historial.length > 0 && (
            <Campo label="Minutas anteriores">
              <select className="g-input w-full" aria-label="Minutas anteriores" value="" onChange={(e) => elegirFecha(e.target.value)}>
                <option value="">Elegí un día</option>
                {historial.map((m) => (
                  <option key={m.id} value={m.fecha}>{String(m.fecha).split("-").reverse().join("/")}{m.estado === "cerrada" ? " · cerrada" : " · abierta"}</option>
                ))}
              </select>
            </Campo>
          )}
          {cerrada && <span className="text-[13px] font-semibold text-gypi-green-ink py-3">✅ Cerrada{minuta.modera ? ` · firmó ${minuta.modera}` : ""}</span>}
        </div>

        {cargando ? <div className="flex justify-center py-10"><Spinner /></div> : (
          <>
          <div className={esAncho ? "grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-4 items-start" : ""}>
          <div className="min-w-0">
            <section id="minuta-cabecera" className="g-card p-3 mb-3 scroll-mt-16" aria-label="Cabecera">
              <h2 className="text-[16px] font-bold m-0 mb-2">Minuta — Reunión de Buenos Días <span className="text-[13px] font-normal text-gypi-mute">8:45 a 9:05 hs</span></h2>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                <Campo label="Inicio" div>
                  {minuta.inicio ? <span className="text-[16px] font-bold text-gypi-text py-2">{hora(minuta.inicio)}</span> : (
                    <button type="button" className="g-btn g-btn-primary" disabled={cerrada} onClick={() => cambiarMinuta({ inicio: hora(new Date()) })}>▶ Empezar</button>
                  )}
                </Campo>
                <Campo label="Cierre" div>
                  <span className="text-[16px] font-bold text-gypi-text py-2">{minuta.cierre ? `${hora(minuta.cierre)}${duracion != null ? ` · ${duracion} min` : ""}` : "—"}</span>
                </Campo>
                <Campo label="Modera">
                  <ElegirPersona label="Modera" value={minuta.modera} disabled={cerrada} personas={listas.personas} participantes={participantes} onChange={(v) => cambiarMinuta({ modera: v })} />
                </Campo>
                <Campo label="Registra">
                  <ElegirPersona label="Registra" value={minuta.registra} disabled={cerrada} personas={listas.personas} participantes={participantes} onChange={(v) => cambiarMinuta({ registra: v })} />
                </Campo>
              </div>
            </section>

            <section className="g-card p-3 mb-3" aria-label="Asistencia">
              <div className="flex items-center justify-between gap-2 mb-2">
                <h2 className="text-[15px] font-bold m-0">Asistencia</h2>
                <button type="button" className="g-btn g-btn-secondary" onClick={() => setEditarGente(true)}>⚙ Participantes</button>
              </div>
              {presentes.length === 0 ? (
                <p className="text-[13px] text-gypi-mute m-0">Elegí del equipo a los que participan con ⚙ Participantes.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {presentes.map((n) => {
                    const area = participantes.find((p) => p.nombre === n)?.area;
                    return <Chip key={n} active={minuta.asistentes.includes(n)} disabled={cerrada} onClick={() => asistio(n)}>{minuta.asistentes.includes(n) ? "✓ " : ""}{n}{area ? ` · ${area}` : ""}</Chip>;
                  })}
                </div>
              )}
            </section>

            <div id="minuta-revision" className="scroll-mt-16"><RevisionAyer items={items} porOt={listas.porOt} anterior={revisionAyer?.anterior} disabled={cerrada} cambiar={cambiarItem} sacar={sacarItem} /></div>

            {BLOQUES.map((b) => (
              <section key={b.id} id={`minuta-${b.id}`} className="g-card p-3 mb-3 scroll-mt-16" aria-label={b.titulo}>
                <h2 className="text-[15px] font-bold m-0">
                  <button type="button" aria-expanded={!plegados[b.id]} onClick={() => plegar(b.id)}
                    className="w-full flex items-center justify-between gap-2 bg-transparent border-none cursor-pointer text-left text-gypi-text text-[15px] font-bold min-h-[44px] px-0">
                    <span>{b.numero ? `${b.numero} · ` : ""}{b.titulo} {b.horario && <span className="text-[12px] font-normal text-gypi-mute">{b.horario}</span>}</span>
                    <span className="text-[12px] font-normal text-gypi-mute whitespace-nowrap">
                      {plegados[b.id] ? `${conteos[b.id]?.total || 0} renglones${conteos[b.id]?.falta ? ` · ${conteos[b.id].falta} con faltantes` : ""} ` : ""}<span aria-hidden="true">{plegados[b.id] ? "▸" : "▾"}</span>
                    </span>
                  </button>
                </h2>
                {!plegados[b.id] && <>
                {b.ayuda && <p className="text-[12px] text-gypi-mute m-0 mb-2">{b.ayuda}</p>}
                {b.id === "feedback" && <button type="button" className="g-btn g-btn-secondary mb-2" onClick={() => setRevision(true)}>🗂 Revisión del jueves</button>}
                {b.id === "dyt" ? AREAS_DYT.map((a) => {
                  const s = seccionesDe("dyt")[0];
                  const deArea = de("dyt").filter((it) => it.area === a.id);
                  return (
                    <div key={a.id} className="mb-3">
                      <h3 className="text-[14px] font-bold m-0 mt-2">{a.label} <span className="font-normal text-[12px] text-gypi-mute">{a.detalle}</span></h3>
                      {deArea.length === 0 && <p className="text-[12px] text-gypi-mute m-0 mb-1">Sin cambios</p>}
                      {deArea.map((it) => renglon(s, it))}
                      {!cerrada && <button type="button" className="g-btn g-btn-secondary" aria-label={`Agregar a ${a.label}`} onClick={() => agregar("dyt", { area: a.id, tipo: "en_curso" })}>＋ Agregar</button>}
                    </div>
                  );
                }) : seccionesDe(b.id).map(listaSeccion)}
                </>}
              </section>
            ))}

            <section id="minuta-notas" className="g-card p-3 mb-3 scroll-mt-16" aria-label="Notas libres">
              <h2 className="text-[15px] font-bold m-0 mb-2">Notas libres <span className="text-[12px] font-normal text-gypi-mute">opcional</span></h2>
              <textarea className="g-input w-full min-h-[96px]" aria-label="Notas libres" value={minuta.notas || ""} maxLength={4000} disabled={cerrada}
                onChange={(e) => cambiarMinuta({ notas: e.target.value })} placeholder="Cualquier cosa que no entre arriba." />
            </section>

            <div id="minuta-calendario" className="scroll-mt-16"><CalendarioMinuta items={items} fecha={fecha} porOt={listas.porOt} /></div>
          </div>
          {esAncho && (
            <aside aria-label="Renglón abierto" className="sticky top-16 max-h-[calc(100vh-170px)] overflow-y-auto">
              {itAbierto && sAbierto ? (
                <Renglon {...propsRenglon(sAbierto, itAbierto)} resaltado enPanel cabecera={cabeceraAbierto(sAbierto, itAbierto, true)} />
              ) : (
                <div className="g-card p-4 text-[13px] text-gypi-mute">
                  Tocá un renglón de la izquierda para editarlo acá. Con ↑ y ↓ del teclado pasás al anterior o al siguiente sin volver a la lista; Esc lo cierra.
                </div>
              )}
            </aside>
          )}
          </div>
          </>
        )}
      </div>

      {!cargando && (
        <div className="sticky bottom-0 border-t border-gypi-border bg-gypi-bg px-3 py-2">
          <div className="max-w-5xl mx-auto flex gap-2">
            {cerrada ? (
              <button type="button" className="g-btn g-btn-secondary flex-1 whitespace-nowrap" onClick={reabrir}>✏ Reabrir</button>
            ) : (
              <>
                <button type="button" className="g-btn g-btn-primary flex-1 whitespace-nowrap" disabled={guardando} onClick={() => guardar()}>{guardando ? "Guardando…" : cambios ? "💾 Guardar" : "💾 Guardado"}</button>
                <button type="button" className="g-btn g-btn-secondary flex-1 whitespace-nowrap" disabled={guardando}
                  onClick={async () => { if ((await confirmar("¿Cerrar la minuta? Queda anotada la hora de cierre y firmada por el moderador.", { titulo: "Cerrar la minuta", boton: "Cerrar minuta" }))) guardar({ cerrar: true }); }}>■ Cerrar</button>
              </>
            )}
            <button type="button" className="g-btn g-btn-secondary flex-1 whitespace-nowrap" onClick={imprimir} aria-label="Imprimir o PDF">🖨 PDF</button>
          </div>
        </div>
      )}

      <RevisionFeedback abierto={revision} hasta={fecha} onCerrar={() => setRevision(false)} />
      <EditarParticipantes abierto={editarGente} inicial={participantes} personas={listas.personas} onCerrar={() => setEditarGente(false)} onGuardar={guardarParticipantes} />
    </div>
  );
}
