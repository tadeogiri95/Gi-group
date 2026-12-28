'use client';
// app/components/PuestosScreen.jsx — Más → Configuración → 🪪 Puestos de
// trabajo (pedido de Tadeo, 21/12; migración 249; /api/puestos; reglas en
// app/lib/puestosTrabajo.js). Tres listas que la empresa edita: Puestos
// (agrupados por área, del nivel más alto al más bajo), Áreas y Niveles.
// Arranca con una plantilla sugerida; en Producción, un puesto por etapa.
import { useCallback, useEffect, useMemo, useState } from "react";
import { sb, apiFetch } from "../lib/supabase";
import { LISTAS_PUESTO, ROLES_SUGERIDOS, catalogoPorArea, dotacionDeEtapa, etapasSinPuesto, nombreEnPuesto, organigrama, textoNivel, textoOcupacion, tieneAreaVieja } from "../lib/puestosTrabajo";
import { htmlFichaPuesto, htmlManualPuestos, htmlOrganigrama, imprimirHtml } from "../lib/puestoDocumento";
import { NOMBRE_CAMPO_FICHA, completarFicha, fichasParaCompletar } from "../lib/fichasGenericas";
import { Button } from "./ui";
import NuevaEtapaPuesto from "./NuevaEtapaPuesto";
import PerfilesNivel from "./PerfilesNivel";
import Modal from "./ui/Modal";
import Field from "./ui/Field";
import Pestanas from "./ui/Pestanas";
import { confirmar } from "./ui/Confirmador";
import { useToast } from "./ui/Toast";

const PESTANAS = [{ id: "puestos", label: "Puestos" }, { id: "organigrama", label: "Organigrama" }, { id: "areas", label: "Áreas" }, { id: "niveles", label: "Niveles" }, { id: "perfiles", label: "Perfiles" }];

function imprimir(html, toast) {
  try { imprimirHtml(html); } catch (e) { toast.error(e.message); }
}

// Parte 4: el árbol de "Reporta a", con quién ocupa cada puesto y si faltan.
// ↑ ↓ cambian el orden entre hermanos (Tadeo, 21/12), que es el de izquierda a
// derecha en el organigrama en PDF.
function Rama({ nodos, onElegir, onMover, trabajando }) {
  return (
    <ul className="list-none p-0 m-0 flex flex-col gap-1.5">
      {nodos.map((n, i) => (
        <li key={n.puesto.id}>
          <div className="flex items-stretch gap-1">
            <button type="button" onClick={() => onElegir(n.puesto)}
              className="flex-1 min-w-0 text-left min-h-[48px] px-3 py-2 rounded-lg bg-gypi-surface border border-gypi-border border-l-4 border-l-gypi-amber cursor-pointer">
              <span className="block text-[14px] font-semibold text-gypi-text">
                {n.puesto.nombre} <span className="font-normal text-[12px] text-gypi-dim">· {[n.puesto.nivel?.nombre, textoOcupacion(n), n.puesto.area?.nombre].filter(Boolean).join(" · ")}</span>
                {n.faltan > 0 && <span className="font-normal text-[12px] text-gypi-red"> · {n.faltan === 1 ? "falta 1" : `faltan ${n.faltan}`}</span>}
              </span>
              <span className="block text-[12px] text-gypi-dim">{n.personas.length ? n.personas.map((e) => nombreEnPuesto(e, n.puesto.id)).join(", ") : "Nadie con este puesto"}</span>
              {n.cubren.length > 0 && <span className="block text-[12px] text-gypi-dim">Lo cubren si hace falta: {n.cubren.map((e) => nombreEnPuesto(e, n.puesto.id)).join(", ")}</span>}
            </button>
            {nodos.length > 1 && (
              <div className="flex gap-1 items-start">
                <button type="button" aria-label={`Subir ${n.puesto.nombre} (más a la izquierda)`} disabled={trabajando || i === 0} onClick={() => onMover(nodos, i, -1)}
                  className="min-w-[44px] min-h-[44px] rounded-md border border-gypi-border bg-gypi-surface text-gypi-text cursor-pointer disabled:opacity-30 disabled:cursor-default">↑</button>
                <button type="button" aria-label={`Bajar ${n.puesto.nombre} (más a la derecha)`} disabled={trabajando || i === nodos.length - 1} onClick={() => onMover(nodos, i, 1)}
                  className="min-w-[44px] min-h-[44px] rounded-md border border-gypi-border bg-gypi-surface text-gypi-text cursor-pointer disabled:opacity-30 disabled:cursor-default">↓</button>
              </div>
            )}
          </div>
          {n.hijos.length > 0 && <div className="mt-1.5 ml-3 pl-3 border-l border-dashed border-gypi-border"><Rama nodos={n.hijos} onElegir={onElegir} onMover={onMover} trabajando={trabajando} /></div>}
        </li>
      ))}
    </ul>
  );
}
const NOMBRE_TIPO = { puesto: "puesto", area: "área", nivel: "nivel" };

async function postPuestos(body) {
  const res = await apiFetch("/api/puestos", { method: "POST", body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || d.error) throw new Error(d.error || "No se pudo guardar");
  return d;
}

const renglones = (v) => (Array.isArray(v) ? v.join("\n") : v || "");

function Renglon({ titulo, detalle, apagado, onClick }) {
  return (
    <li>
      <button type="button" onClick={onClick}
        className={`w-full text-left min-h-[48px] px-3 py-2 rounded-lg bg-gypi-surface border border-gypi-border cursor-pointer flex items-center gap-2 ${apagado ? "opacity-60" : ""}`}>
        <span className="flex-1 min-w-0">
          <span className="block text-[14px] font-semibold text-gypi-text">{titulo}{apagado ? " (desactivado)" : ""}</span>
          {detalle && <span className="block text-[12px] text-gypi-dim">{detalle}</span>}
        </span>
        <span aria-hidden="true" className="text-gypi-dim">›</span>
      </button>
    </li>
  );
}

function Editor({ editando, cat, etapas, maquinas, empleados, empresa, divisiones = [], onEtapaCreada, onCerrar, onGuardado }) {
  const toast = useToast();
  const { tipo } = editando;
  const [f, setF] = useState(() => {
    const base = { ...editando.fila };
    for (const { campo } of LISTAS_PUESTO) base[campo] = renglones(base[campo]);
    return base;
  });
  const [guardando, setGuardando] = useState(false);
  const [creandoEtapa, setCreandoEtapa] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const activoCampo = tipo === "area" ? "activa" : "activo";
  const guardar = async () => {
    setGuardando(true);
    try {
      const d = await postPuestos({ accion: "guardar", tipo, fila: f });
      toast.success(d.recalculadas ? `Guardado; ${d.recalculadas === 1 ? "1 persona cambió" : `${d.recalculadas} personas cambiaron`} de etapa en la planta` : "Guardado");
      onGuardado();
    } catch (e) { toast.error(e.message); }
    setGuardando(false);
  };
  const borrar = async () => {
    if (!(await confirmar(`¿Borrar ${NOMBRE_TIPO[tipo] === "área" ? "el área" : `el ${NOMBRE_TIPO[tipo]}`} "${f.nombre}"?`, { titulo: "Borrar", boton: "Borrar", peligro: true }))) return;
    setGuardando(true);
    try { await postPuestos({ accion: "borrar", tipo, id: f.id }); toast.success("Borrado"); onGuardado(); } catch (e) { toast.error(e.message); }
    setGuardando(false);
  };
  const etapaElegida = tipo === "puesto" && f.etapa_codigo ? etapas.find((e) => String(e.codigo) === String(f.etapa_codigo)) : null;
  const dotacionEtapa = etapaElegida ? dotacionDeEtapa(etapaElegida) : null;
  const jefes = cat.puestos.filter((p) => p.id !== f.id).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const titulo = `${f.id ? "Editar" : "Nuevo"} ${NOMBRE_TIPO[tipo]}`;
  return (
    <Modal open onClose={onCerrar} title={titulo} grande={tipo === "puesto"}>
      <div className={tipo === "puesto" ? "grid md:grid-cols-2 gap-x-4" : ""}>
        <div>
          <Field label="Nombre"><input className="g-input" value={f.nombre || ""} onChange={(e) => set("nombre", e.target.value)} /></Field>
          {tipo === "area" && (<>
            <Field label="Ícono" help="Un emoji, por ejemplo 🏭"><input className="g-input" value={f.icono || ""} onChange={(e) => set("icono", e.target.value)} /></Field>
            <Field label="Qué hace"><input className="g-input" value={f.descripcion || ""} onChange={(e) => set("descripcion", e.target.value)} /></Field>
            <Field label="Responsable">
              <select className="g-input" value={f.responsable_id || ""} onChange={(e) => set("responsable_id", e.target.value || null)}>
                <option value="">Sin responsable</option>
                {empleados.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
              </select>
            </Field>
          </>)}
          {tipo === "nivel" && (<>
            <Field label="Qué significa"><input className="g-input" value={f.descripcion || ""} onChange={(e) => set("descripcion", e.target.value)} /></Field>
            <Field label="Rol de Gypi sugerido" help="Solo una sugerencia: el permiso de cada persona se sigue eligiendo en su ficha.">
              <select className="g-input" value={f.rol_sugerido || ""} onChange={(e) => set("rol_sugerido", e.target.value || null)}>
                <option value="">Ninguno</option>
                {Object.entries(ROLES_SUGERIDOS).map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
              </select>
            </Field>
          </>)}
          {tipo !== "puesto" && (
            <Field label="Orden" help={tipo === "nivel" ? "1 es el nivel más bajo." : "Las áreas se muestran de menor a mayor."}>
              <input className="g-input" type="number" inputMode="numeric" value={f.orden ?? ""} onChange={(e) => set("orden", e.target.value)} />
            </Field>
          )}
          {tipo === "puesto" && (<>
            <Field label="Área">
              <select className="g-input" value={f.area_id || ""} onChange={(e) => set("area_id", e.target.value || null)}>
                <option value="">Sin área</option>
                {cat.areas.map((a) => <option key={a.id} value={a.id}>{a.icono ? `${a.icono} ` : ""}{a.nombre}</option>)}
              </select>
            </Field>
            <Field label="Nivel">
              <select className="g-input" value={f.nivel_id || ""} onChange={(e) => set("nivel_id", e.target.value || null)}>
                <option value="">Sin nivel</option>
                {[...cat.niveles].sort((a, b) => a.orden - b.orden).map((n) => <option key={n.id} value={n.id}>{textoNivel(n)}</option>)}
              </select>
            </Field>
            <Field label="Reporta a">
              <select className="g-input" value={f.reporta_a || ""} onChange={(e) => set("reporta_a", e.target.value || null)}>
                <option value="">Nadie (es la cabeza)</option>
                {jefes.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </Field>
            {(() => {
              const { base, campos } = completarFicha({ ...f, ...Object.fromEntries(LISTAS_PUESTO.map(({ campo }) => [campo, String(f[campo] || "").split("\n").filter((x) => x.trim())])) }, cat);
              const nombres = Object.keys(campos);
              if (!nombres.length) return null;
              return (
                <div className="mb-3 p-2.5 rounded-lg bg-gypi-surface border border-gypi-border">
                  <p className="m-0 mb-1.5 text-[13px] text-gypi-text">Ficha base del rubro: <b>{base}</b>. Completa solo lo vacío ({nombres.map((c) => NOMBRE_CAMPO_FICHA[c]).join(", ")}); después la adecuás.</p>
                  <Button size="sm" variant="secondary" onClick={() => setF((x) => ({ ...x, ...Object.fromEntries(nombres.map((c) => [c, Array.isArray(campos[c]) ? campos[c].join("\n") : campos[c]])) }))}>📝 Usar la ficha base</Button>
                </div>
              );
            })()}
            <Field label="Misión" help="Para qué existe el puesto, en una línea.">
              <textarea className="g-input" rows={2} value={f.mision || ""} onChange={(e) => set("mision", e.target.value)} />
            </Field>
            <Field label="Etapa de la planta" help="Solo en Producción: la etapa que hace este puesto. Una etapa puede tener más de un puesto (por ejemplo Armador y Ayudante de armado).">
              <select className="g-input" value={f.etapa_codigo || ""} onChange={(e) => set("etapa_codigo", e.target.value || null)}>
                <option value="">Ninguna</option>
                {etapas.map((e) => <option key={e.codigo} value={e.codigo}>{e.nombre}</option>)}
              </select>
            </Field>
            {/* Parte 2 (21/12): la etapa se crea desde acá, sin cargarla dos veces */}
            {!f.etapa_codigo && !creandoEtapa && (
              <div className="mb-3 -mt-1"><Button size="sm" variant="secondary" onClick={() => setCreandoEtapa(true)}>＋ Crear etapa nueva para este puesto</Button></div>
            )}
            {creandoEtapa && (
              <NuevaEtapaPuesto puesto={f} etapas={etapas} divisiones={divisiones} onCancelar={() => setCreandoEtapa(false)}
                onCreada={(etapa, rutas) => { setCreandoEtapa(false); onEtapaCreada?.(etapa, rutas); set("etapa_codigo", String(etapa.codigo)); toast.success(`Etapa "${etapa.nombre}" creada; guardá el puesto`); }} />
            )}
            {maquinas.length > 0 && (
              <Field label="Máquina" help="Si la etapa tiene máquinas distintas que no maneja cualquiera.">
                <select className="g-input" value={f.maquina_id || ""} onChange={(e) => set("maquina_id", e.target.value || null)}>
                  <option value="">Cualquiera de la etapa</option>
                  {maquinas.map((m) => <option key={m.id} value={m.id}>{[m.codigo, m.nombre].filter(Boolean).join(" · ")}</option>)}
                </select>
              </Field>
            )}
            <Field label="Dotación" help={dotacionEtapa != null
              ? `Cuántos lugares tiene este puesto. En Configuración → Etapas, la planificación cuenta ${dotacionEtapa} ${dotacionEtapa === 1 ? "persona" : "personas"} en ${etapaElegida.nombre}.`
              : "Cuántos lugares tiene este puesto (por ejemplo 2 en la pegadora de canto, 4 en Armado)."}>
              <input className="g-input" type="number" inputMode="numeric" min={0} value={f.dotacion ?? ""} onChange={(e) => set("dotacion", e.target.value)} />
            </Field>
          </>)}
        </div>
        {tipo === "puesto" && (
          <div>
            {LISTAS_PUESTO.map(({ campo, nombre }) => (
              <Field key={campo} label={nombre} help="Un renglón por cosa.">
                <textarea className="g-input" rows={3} value={f[campo] || ""} onChange={(e) => set(campo, e.target.value)} />
              </Field>
            ))}
          </div>
        )}
      </div>
      <label className="flex items-center gap-2 mb-4 text-[14px] text-gypi-text cursor-pointer min-h-[44px]">
        <input type="checkbox" className="w-[18px] h-[18px]" checked={f[activoCampo] !== false} onChange={(e) => set(activoCampo, e.target.checked)} />
        {tipo === "area" ? "Activa" : "Activo"}
      </label>
      <div className="flex gap-2 flex-wrap">
        <Button onClick={guardar} loading={guardando} disabled={guardando || !String(f.nombre || "").trim()}>Guardar</Button>
        {f.id && tipo === "puesto" && (
          <Button variant="secondary" disabled={guardando}
            onClick={() => imprimir(htmlFichaPuesto({ ...editando.fila, ...f }, { cat, empresa, etapas, maquinas, empleados }), toast)}>🖨 Ficha en PDF</Button>
        )}
        {f.id && <Button variant="danger" onClick={borrar} disabled={guardando}>Borrar</Button>}
        <Button variant="ghost" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
      </div>
    </Modal>
  );
}

export default function PuestosScreen({ etapas: etapasCtx = [], empresa = null, divisiones = [], onEtapas }) {
  const toast = useToast();
  // Las etapas creadas desde un puesto se ven enseguida (y se recarga la empresa)
  const [nuevasEtapas, setNuevasEtapas] = useState([]);
  const etapas = useMemo(() => [...etapasCtx, ...nuevasEtapas.filter((n) => !etapasCtx.some((e) => String(e.codigo) === String(n.codigo)))], [etapasCtx, nuevasEtapas]);
  // y las rutas cambiadas (para que una 2ª etapa no pise a la 1ª)
  const [rutasNuevas, setRutasNuevas] = useState({});
  const divisionesVivas = useMemo(() => divisiones.map((d) => (rutasNuevas[d.id] ? { ...d, ruta_etapas: rutasNuevas[d.id] } : d)), [divisiones, rutasNuevas]);
  const etapaCreada = (etapa, rutas = {}) => { setNuevasEtapas((l) => [...l, etapa]); setRutasNuevas((r) => ({ ...r, ...rutas })); onEtapas?.(); };
  const [cat, setCat] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [tab, setTab] = useState("puestos");
  const [editando, setEditando] = useState(null);
  const [desdeCero, setDesdeCero] = useState(false);
  const [trabajando, setTrabajando] = useState(false);
  const [empleados, setEmpleados] = useState([]);
  const [maquinas, setMaquinas] = useState([]);
  const [revision, setRevision] = useState(null); // pasar_planta: { cambios }
  const [completar, setCompletar] = useState(false); // vista previa de las fichas base

  const cargar = useCallback(async () => {
    try {
      const d = await apiFetch("/api/puestos").then((r) => r.json().catch(() => ({})));
      if (d.error) setAviso(d.error);
      setCat({ areas: d.areas || [], niveles: d.niveles || [], puestos: d.puestos || [] });
    } catch (e) { setAviso(e.message); setCat({ areas: [], niveles: [], puestos: [] }); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  // puesto_id es de la migración 250: sin ella, sin personas en el organigrama
  const cargarEmpleados = useCallback(() => sb.get("empleados?activo=eq.true&select=id,nombre,area,puesto_id,puesto_2_id,puesto_3_id&order=nombre.asc")
    .catch(() => sb.get("empleados?activo=eq.true&select=id,nombre,area,puesto_id&order=nombre.asc"))
    .catch(() => sb.get("empleados?activo=eq.true&select=id,nombre,area&order=nombre.asc"))
    .then((r) => setEmpleados(Array.isArray(r) ? r : [])).catch(() => {}), []);
  useEffect(() => {
    cargarEmpleados();
    sb.get("maquinas?select=id,codigo,nombre&order=codigo.asc").then((r) => setMaquinas(Array.isArray(r) ? r : [])).catch(() => {});
  }, [cargarEmpleados]);

  const etapasActivas = useMemo(() => etapas.filter((e) => e?.codigo && e.activa !== false), [etapas]);
  const grupos = useMemo(() => (cat ? catalogoPorArea(cat) : []), [cat]);
  const faltanEtapas = useMemo(() => (cat ? etapasSinPuesto(etapasActivas, cat.puestos) : []), [cat, etapasActivas]);
  const nombreEtapa = (codigo) => etapas.find((e) => String(e.codigo) === String(codigo))?.nombre || codigo;
  const nombrePuesto = (id) => cat?.puestos.find((p) => p.id === id)?.nombre;
  const arbol = useMemo(() => (cat ? organigrama(cat, empleados) : []), [cat, empleados]);
  const paraCompletar = useMemo(() => (cat ? fichasParaCompletar(cat) : []), [cat]);
  const datosDoc = { cat, empresa, etapas: etapasActivas, maquinas, empleados };

  // Sube o baja un puesto entre sus hermanos del organigrama
  const mover = (nodos, i, dir) => {
    const ids = nodos.map((n) => n.puesto.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    accion({ accion: "ordenar", ids }, () => "Orden guardado");
  };

  const accion = async (body, ok) => {
    setTrabajando(true);
    try {
      const d = await postPuestos(body);
      setCat({ areas: d.areas || [], niveles: d.niveles || [], puestos: d.puestos || [] });
      toast.success(ok(d));
      if (d.pasadas) cargarEmpleados();
      setTrabajando(false);
      return true;
    } catch (e) { toast.error(e.message); }
    setTrabajando(false);
    return false;
  };
  const guardado = () => { setEditando(null); cargar(); };
  // Parte 2: las personas que todavía tienen un área de antes (produccion, diseño…)
  const conAreaVieja = useMemo(() => (cat ? empleados.filter((e) => tieneAreaVieja(e, cat.areas)) : []), [cat, empleados]);
  const pasarAreas = async () => {
    setTrabajando(true);
    try {
      const d = await postPuestos({ accion: "pasar_areas" });
      toast.success(d.pasadas === 1 ? "1 persona con el área nueva" : `${d.pasadas} personas con el área nueva`);
      await cargarEmpleados();
    } catch (e) { toast.error(e.message); }
    setTrabajando(false);
  };

  // Puesto 1°, 2° y 3° del catálogo (migración 252): ver y aplicar el pase
  const revisarPlanta = async (aplicar) => {
    setTrabajando(true);
    try {
      const d = await postPuestos({ accion: "pasar_planta", aplicar });
      if (aplicar) {
        toast.success(d.cambios.length === 1 ? "1 persona actualizada" : `${d.cambios.length} personas actualizadas`);
        setRevision(null);
        cargarEmpleados();
      } else setRevision(d);
    } catch (e) { toast.error(e.message); }
    setTrabajando(false);
  };

  if (!cat) return <div role="status" className="p-4 text-[13px] text-gypi-dim">Cargando…</div>;
  const vacio = !cat.areas.length && !cat.niveles.length && !cat.puestos.length;

  return (
    <section aria-label="Puestos de trabajo" className="font-body flex-1 flex flex-col overflow-hidden">
      <div className="px-[18px]">
        <p className="text-[13px] text-gypi-dim m-0 mb-2">
          Los puestos de la empresa, por área y nivel, con su ficha: para qué está, qué hace, qué necesita saber y a quién reporta. En Producción, un puesto por etapa de la línea.
        </p>
        {aviso && <div role="alert" className="text-[13px] text-gypi-red mb-2">{aviso}</div>}
      </div>
      {vacio && !desdeCero && !aviso ? (
        <div className="px-[18px] overflow-y-auto">
          <div className="g-card">
            <h3 className="m-0 mb-1 text-[16px] font-bold text-gypi-text">Empezá con la plantilla sugerida</h3>
            <p className="m-0 mb-3 text-[13px] text-gypi-dim">
              10 áreas (Dirección, Comercial, Diseño y Técnica, Compras, Producción, Logística, Instalación, Mantenimiento, Administración y Finanzas, Recursos Humanos), 6 niveles (de Ayudante a Dirección) y los puestos típicos, con un puesto por cada etapa de la planta. Después cambiás lo que quieras.
            </p>
            <div className="flex gap-2 flex-wrap">
              <Button onClick={() => accion({ accion: "plantilla" }, (d) => (d.pasadas ? `Plantilla cargada; ${d.pasadas === 1 ? "1 persona pasó" : `${d.pasadas} personas pasaron`} al área nueva` : "Plantilla cargada"))} loading={trabajando} disabled={trabajando}>Cargar la plantilla</Button>
              <Button variant="secondary" onClick={() => setDesdeCero(true)} disabled={trabajando}>Armarlo desde cero</Button>
            </div>
          </div>
        </div>
      ) : (<>
        <Pestanas label="Puestos de trabajo" opciones={PESTANAS} actual={tab} onElegir={setTab} />
        <div role="tabpanel" aria-label={PESTANAS.find((p) => p.id === tab)?.label} className="flex-1 overflow-y-auto px-[18px] pb-[110px]">
          {tab === "puestos" && (<>
            {conAreaVieja.length > 0 && (
              <div role="status" className="g-card mb-3 text-[13px]">
                <p className="m-0 mb-2 text-gypi-text">
                  {conAreaVieja.length === 1 ? "1 persona tiene" : `${conAreaVieja.length} personas tienen`} el área de antes (Producción, Administración, Logística o Diseño). Pasalas a las áreas nuevas; después elegí el puesto de cada una en Equipo (✏ Editar).
                </p>
                <Button size="sm" variant="secondary" onClick={pasarAreas} loading={trabajando} disabled={trabajando}>Pasar a las áreas nuevas</Button>
              </div>
            )}
            <div className="flex gap-2 flex-wrap mb-3">
              <Button size="sm" onClick={() => setEditando({ tipo: "puesto", fila: { orden: 0 } })}>＋ Puesto</Button>
              {cat.puestos.length > 0 && <Button size="sm" variant="secondary" onClick={() => imprimir(htmlManualPuestos(datosDoc), toast)}>🖨 Manual de puestos</Button>}
              {cat.puestos.length > 0 && <Button size="sm" variant="secondary" onClick={() => revisarPlanta(false)} loading={trabajando} disabled={trabajando}>Revisar puestos de la planta</Button>}
              {paraCompletar.length > 0 && <Button size="sm" variant="secondary" onClick={() => setCompletar(true)} disabled={trabajando}>📝 Completar fichas con la base del rubro ({paraCompletar.length})</Button>}
              {faltanEtapas.length > 0 && (
                <Button size="sm" variant="secondary" loading={trabajando} disabled={trabajando}
                  onClick={() => accion({ accion: "desde_etapas" }, (d) => (d.creados === 1 ? "1 puesto nuevo" : `${d.creados} puestos nuevos`))}>
                  Traer puestos desde Etapas ({faltanEtapas.length})
                </Button>
              )}
            </div>
            {grupos.every((g) => !g.puestos.length) && <p className="text-[13px] text-gypi-dim">Todavía no hay puestos. Tocá ＋ Puesto{faltanEtapas.length ? " o traé uno por cada etapa de la planta" : ""}.</p>}
            {grupos.filter((g) => g.puestos.length).map((g) => (
              <div key={g.area?.id || "sin-area"} className="mb-4">
                <h3 className="g-overline m-0 mb-1.5">{g.area ? `${g.area.icono ? `${g.area.icono} ` : ""}${g.area.nombre}` : "Sin área"} · {g.puestos.length}</h3>
                <ul className="list-none p-0 m-0 flex flex-col gap-1.5">
                  {g.puestos.map((p) => (
                    <Renglon key={p.id} titulo={p.nombre} apagado={p.activo === false} onClick={() => setEditando({ tipo: "puesto", fila: p })}
                      detalle={[textoNivel(p.nivel), p.etapa_codigo ? `Etapa ${nombreEtapa(p.etapa_codigo)}` : null, p.dotacion ? `${p.dotacion} ${p.dotacion === 1 ? "lugar" : "lugares"}` : null, p.reporta_a ? `reporta a ${nombrePuesto(p.reporta_a) || "?"}` : null].filter(Boolean).join(" · ")} />
                  ))}
                </ul>
              </div>
            ))}
          </>)}
          {tab === "organigrama" && (<>
            <p className="text-[13px] text-gypi-dim m-0 mb-2">Sale de &quot;Reporta a&quot; de cada puesto, y cada puesto va a la altura de su nivel. Al lado, cuántas personas lo ocupan y cuántos lugares tiene. Tocá un puesto para editarlo; con ↑ ↓ cambiás el orden de izquierda a derecha.</p>
            {arbol.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => imprimir(htmlOrganigrama({ ...datosDoc, hoja: "A4" }), toast)}>🖨 Organigrama en PDF (A4)</Button>
                <Button size="sm" variant="secondary" onClick={() => imprimir(htmlOrganigrama({ ...datosDoc, hoja: "A3" }), toast)}>🖨 En hoja grande (A3)</Button>
              </div>
            )}
            {arbol.length > 0 && (
              <details className="mb-3">
                <summary className="cursor-pointer text-[13px] font-semibold text-gypi-text min-h-[44px] flex items-center">👁 Ver cómo queda el organigrama</summary>
                <iframe title="Vista del organigrama" srcDoc={htmlOrganigrama({ ...datosDoc, hoja: "A4" })} className="w-full h-[460px] rounded-lg border border-gypi-border bg-white" />
              </details>
            )}
            {arbol.length ? <Rama nodos={arbol} trabajando={trabajando} onMover={mover} onElegir={(p) => setEditando({ tipo: "puesto", fila: cat.puestos.find((x) => x.id === p.id) || p })} />
              : <p className="text-[13px] text-gypi-dim">Todavía no hay puestos activos.</p>}
          </>)}
          {tab === "areas" && (<>
            <div className="mb-3"><Button size="sm" onClick={() => setEditando({ tipo: "area", fila: { orden: cat.areas.length + 1 } })}>＋ Área</Button></div>
            <ul className="list-none p-0 m-0 flex flex-col gap-1.5">
              {grupos.filter((g) => g.area).map(({ area, puestos }) => (
                <Renglon key={area.id} titulo={`${area.icono ? `${area.icono} ` : ""}${area.nombre}`} apagado={area.activa === false} onClick={() => setEditando({ tipo: "area", fila: area })}
                  detalle={[puestos.length === 1 ? "1 puesto" : `${puestos.length} puestos`, area.responsable_id ? `responsable: ${empleados.find((e) => e.id === area.responsable_id)?.nombre || "?"}` : null, area.descripcion].filter(Boolean).join(" · ")} />
              ))}
            </ul>
          </>)}
          {tab === "niveles" && (<>
            <p className="text-[13px] text-gypi-dim m-0 mb-2">El nivel dice dónde está el puesto en la organización. Lo que cada nivel puede hacer en Gypi se arma en la pestaña Perfiles.</p>
            <div className="mb-3"><Button size="sm" onClick={() => setEditando({ tipo: "nivel", fila: { orden: cat.niveles.length + 1 } })}>＋ Nivel</Button></div>
            <ul className="list-none p-0 m-0 flex flex-col gap-1.5">
              {[...cat.niveles].sort((a, b) => b.orden - a.orden).map((n) => (
                <Renglon key={n.id} titulo={textoNivel(n)} apagado={n.activo === false} onClick={() => setEditando({ tipo: "nivel", fila: n })}
                  detalle={[n.descripcion, n.rol_sugerido ? `sugiere ${ROLES_SUGERIDOS[n.rol_sugerido]}` : null, `${cat.puestos.filter((p) => p.nivel_id === n.id).length} puestos`].filter(Boolean).join(" · ")} />
              ))}
            </ul>
          </>)}
          {tab === "perfiles" && (
            <PerfilesNivel niveles={cat.niveles} trabajando={trabajando}
              onGuardar={(n, perfil) => accion({ accion: "perfil", id: n.id, perfil }, () => `Perfil de ${n.nombre} guardado`)} />
          )}
        </div>
      </>)}
      {completar && (
        <Modal open onClose={() => setCompletar(false)} title="Completar fichas con la base del rubro">
          <p className="m-0 mb-2 text-[13px] text-gypi-dim">
            Cada puesto toma una ficha base según su nombre (o su área y nivel): misión, tareas con cómo se mide, requisitos, competencias, seguridad y EPP, e inducción. Solo se completa lo que está vacío; lo que ya escribiste no cambia. Después adecuá cada ficha a tu empresa.
          </p>
          {paraCompletar.length ? (
            <ul className="list-none p-0 m-0 mb-3 flex flex-col gap-1.5 max-h-[50vh] overflow-y-auto">
              {paraCompletar.map((x) => (
                <li key={x.puesto.id} className="p-2 rounded-lg bg-gypi-surface border border-gypi-border text-[13px]">
                  <b className="text-gypi-text">{x.puesto.nombre}</b>
                  <span className="block text-[12px] text-gypi-dim">Base: {x.base} · completa {Object.keys(x.campos).map((c) => NOMBRE_CAMPO_FICHA[c]).join(", ")}</span>
                </li>
              ))}
            </ul>
          ) : <p role="status" className="text-[13px] text-gypi-text">Todas las fichas ya están completas.</p>}
          <div className="flex gap-2 flex-wrap">
            {paraCompletar.length > 0 && (
              <Button loading={trabajando} disabled={trabajando}
                onClick={() => accion({ accion: "completar_fichas", ids: paraCompletar.map((x) => x.puesto.id) }, (d) => { setCompletar(false); return d.completadas === 1 ? "1 ficha completada" : `${d.completadas} fichas completadas`; })}>
                Completar {paraCompletar.length === 1 ? "1 ficha" : `${paraCompletar.length} fichas`}
              </Button>
            )}
            <Button variant="ghost" onClick={() => setCompletar(false)} disabled={trabajando}>Cerrar</Button>
          </div>
        </Modal>
      )}
      {revision && (
        <Modal open onClose={() => setRevision(null)} title="Puestos de la planta">
          <p className="m-0 mb-2 text-[13px] text-gypi-dim">
            La etapa de cada persona en la planta (lo que usan Planificación, Gantt y Balanceo) sale de sus puestos. A quien tenía una etapa y no el puesto, se le pone el puesto de esa etapa. Quien tiene un puesto sin etapa (por ejemplo Chofer) deja de contar en Armado.
          </p>
          {revision.cambios.length ? (
            <ul className="list-none p-0 m-0 mb-3 flex flex-col gap-1.5 max-h-[50vh] overflow-y-auto">
              {revision.cambios.map((c) => (
                <li key={c.id} className="p-2 rounded-lg bg-gypi-surface border border-gypi-border text-[13px]">
                  <b className="text-gypi-text">{c.nombre}</b>
                  <span className="block text-[12px] text-gypi-dim">{c.detalle.join(" · ")}</span>
                </li>
              ))}
            </ul>
          ) : <p role="status" className="text-[13px] text-gypi-text">Está todo al día: nadie cambia.</p>}
          <div className="flex gap-2 flex-wrap">
            {revision.cambios.length > 0 && <Button onClick={() => revisarPlanta(true)} loading={trabajando} disabled={trabajando}>Aplicar a {revision.cambios.length === 1 ? "1 persona" : `${revision.cambios.length} personas`}</Button>}
            <Button variant="ghost" onClick={() => setRevision(null)} disabled={trabajando}>Cerrar</Button>
          </div>
        </Modal>
      )}
      {editando && (
        <Editor key={editando.fila?.id || `nuevo-${editando.tipo}`} editando={editando} cat={cat} etapas={etapasActivas} maquinas={maquinas} empleados={empleados} empresa={empresa}
          divisiones={divisionesVivas} onEtapaCreada={etapaCreada}
          onCerrar={() => setEditando(null)} onGuardado={guardado} />
      )}
    </section>
  );
}
