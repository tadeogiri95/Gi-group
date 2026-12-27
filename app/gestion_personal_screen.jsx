import { useState, useEffect, useCallback, useRef } from "react";
import { sb, apiFetch } from "./lib/supabase";
import { imprimirTarjetas, linkPersonal } from "./lib/tarjetasQR";
import { activarKiosco } from "./lib/kioscoCliente";
import { Tag, Chip, FilaDeslizable } from "./components/ui";
import { getDivisionesConSinAsignar } from "./lib/constants";
import { useAuth } from "./context/AuthContext";
import { nombreRol } from "./lib/textos";
import { ordenarPlantas, nombrePlanta } from "./lib/plantas";
import { useToast } from "./components/ui/Toast";
import { useConfirm } from "./components/ui/ConfirmDialog";
import { tieneModulo } from "./lib/modulos";
import { puestosPlanta } from "./lib/cargaPlanta";
import MatrizPolivalencia from "./components/MatrizPolivalencia";
import MatrizGrados from "./components/MatrizGrados";
import { gradosEnPlanta } from "./lib/polivalencia";
import { etapasDePlanta } from "./lib/etapasProduccion";
import { normalizarParametros } from "./lib/planificacion";
import CargarVacaciones from "./components/CargarVacaciones";
import { nombreArea, textoPuestos } from "./lib/puestosTrabajo";
import { ROLES, AMBER, GREEN, RED, CYAN, parseEmpleadosCSV, capitalizarNombre, generarApodo, legajoProvisorio } from "./components/personal/comun";
import ModalEmpleado from "./components/personal/ModalEmpleado";
import CelularesPuesto from "./components/personal/CelularesPuesto";
import { ModalCSVPreview, ModalConfirmarBaja, ModalCodigos, ModalPin } from "./components/personal/ModalesPersonal";

export default function GestionPersonalScreen({ empresaId, buscar = "" }) {
  const { divisiones: divisionesCtx, usuario: sesion, empresa, plantas: plantasCtx, etapas: etapasCtx } = useAuth();
  const plantas = ordenarPlantas(plantasCtx);
  // Puestos de la planta (Tadeo, 11/12): todas las etapas de Configuración → Etapas, primero las de la línea
  const procesos = etapasDePlanta(etapasCtx || [], normalizarParametros(null), divisionesCtx || []);
  const puestos = puestosPlanta(procesos, etapasCtx || []);
  // Catálogo de puestos de trabajo (migración 249); sin la migración, null
  const [catalogo, setCatalogo] = useState(null);
  useEffect(() => {
    let vivo = true;
    apiFetch("/api/puestos").then((r) => r.json().catch(() => ({}))).then((d) => {
      if (vivo && d?.ok) setCatalogo({ areas: d.areas || [], niveles: d.niveles || [], puestos: d.puestos || [] });
    }).catch(() => {});
    return () => { vivo = false; };
  }, []);
  // Un administrativo (o supervisor) no puede crear/asignar rol gerencial (misma regla que /api/empleados)
  const rolesPermitidos = sesion?.rol === "gerencial" ? ROLES : ROLES.filter(r => r !== "gerencial");
  const DIVISIONES = getDivisionesConSinAsignar(divisionesCtx);
  const [empleados, setEmpleados] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(buscar);
  const [filtroDiv, setFiltroDiv] = useState("todas");
  const [filtroRol, setFiltroRol] = useState("todos");
  const [filtroPlanta, setFiltroPlanta] = useState("todas");
  const [filtroEstado, setFiltroEstado] = useState("activos");
  // Filtros y acciones de vez en cuando, plegados para que la lista se vea enseguida
  const [verFiltros, setVerFiltros] = useState(false);
  const [masAcciones, setMasAcciones] = useState(false);
  const [modalAlta, setModalAlta] = useState(null);
  const [modalEditar, setModalEditar] = useState(null);
  const [modalBaja, setModalBaja] = useState(null);
  const [modalCSV, setModalCSV] = useState(null);
  const [modalCodigos, setModalCodigos] = useState(null); // { codigos: [...], vigencia }
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [progresoCSV, setProgresoCSV] = useState("");
  const [csvRawText, setCsvRawText] = useState(null);
  const fileRef = useRef(null);
  const toast = useToast();
  const [confirmar, ConfirmDialog] = useConfirm();
  const [modalPin, setModalPin] = useState(null); // { nombre, legajo, pin }
  const [modalVacaciones, setModalVacaciones] = useState(null); // empleado (Tadeo, 12/12)

  /* ── Cargar empleados ── */
  const cargar = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await sb.get(`empleados?empresa_id=eq.${empresaId}&order=nombre.asc`);
      setEmpleados(data || []);
    } catch (err) {
      console.error("Error cargando empleados:", err);
      setLoadError("No se pudo cargar el personal. Tocá para reintentar.");
    } finally {
      setLoading(false);
    }
  }, [empresaId]);

  useEffect(() => { cargar(); }, [cargar]);
  // Grados de polivalencia (migración 251); null = sin la migración (sigue la matriz de antes)
  const [grados, setGrados] = useState(null);
  useEffect(() => {
    let vivo = true;
    apiFetch("/api/polivalencia").then((r) => r.json().catch(() => ({}))).then((d) => { if (vivo && d?.ok) setGrados(d.filas || []); }).catch(() => {});
    return () => { vivo = false; };
  }, []);
  // La columna empleados.puesto_id (migración 250) viene en select=* si se corrió
  const conPuestoId = empleados.some((e) => e && "puesto_id" in e);

  /* ── Filtrado ── */
  // Cuántos filtros cambiaron del valor de siempre: se ve en el botón Filtrar
  const filtrosActivos = [filtroPlanta !== "todas", filtroDiv !== "todas", filtroRol !== "todos", filtroEstado !== "activos"].filter(Boolean).length;

  const filtrados = empleados.filter(e => {
    if (filtroEstado === "activos" && e.activo === false) return false;
    if (filtroEstado === "inactivos" && e.activo !== false) return false;
    if (filtroDiv !== "todas" && e.division !== filtroDiv) return false;
    if (filtroRol !== "todos" && e.rol !== filtroRol) return false;
    if (filtroPlanta !== "todas" && e.planta_id !== filtroPlanta) return false;
    if (search) {
      const q = search.toLowerCase();
      return (e.nombre || "").toLowerCase().includes(q) || String(e.legajo).includes(q) || (e.apodo || "").toLowerCase().includes(q);
    }
    return true;
  });

  /* ── Métricas ── */
  const totalActivos = empleados.filter(e => e.activo !== false).length;
  const totalInactivos = empleados.filter(e => e.activo === false).length;
  const preCargados = empleados.filter(e => e.pre_cargado && e.activo !== false).length;
  const porDiv = {};
  empleados.filter(e => e.activo !== false).forEach(e => {
    const d = e.division || "sin_asignar";
    porDiv[d] = (porDiv[d] || 0) + 1;
  });

  /* ── Tarjetas con QR personal (ítem 18) ── */
  // Escanear abre el ingreso con PIN y el legajo cargado: solo operarios activos de la lista filtrada
  const operariosParaQR = filtrados.filter(e => e.activo !== false && e.rol === "operativo");
  const imprimirQRPersonales = () => {
    if (!empresa?.slug || operariosParaQR.length === 0) return;
    imprimirTarjetas({
      titulo: "Tarjetas de ingreso",
      empresa: empresa.nombre_corto || empresa.nombre || "",
      tarjetas: operariosParaQR.map(e => ({
        nombre: e.nombre,
        detalle: `Legajo ${e.legajo}`,
        link: linkPersonal(window.location.origin, empresa.slug, e.legajo),
        pie: "Escaneá con la cámara y poné tu PIN. ¿Sin PIN? Entrá con tu contraseña y crealo en el inicio.",
      })),
    }).catch(e => toast.error(e.message));
  };

  /* ── Modo kiosco (ítem 19) ── */
  // Este dispositivo pasa a ser un punto de fichaje: se cierra la sesión del
  // gerente acá (si no, cualquiera podría usarla) y se abre el kiosco.
  const activarKioscoAqui = async () => {
    if (!empresa?.slug) return;
    if (!(await confirmar("Este dispositivo va a quedar como kiosco de fichaje y se va a cerrar tu sesión en él. ¿Seguir?", { titulo: "Kiosco de fichaje", boton: "Usar como kiosco" }))) return;
    try {
      await activarKiosco();
      await apiFetch("/api/logout", { method: "POST" }).catch(() => {});
      try { sessionStorage.removeItem("gi-session"); } catch {}
      window.location.href = `/${empresa.slug}/kiosco`;
    } catch (e) {
      toast.error(e.message);
    }
  };

  /* ── Alta ── */
  // Va por POST /api/empleados (no /api/data): hashea la contraseña inicial
  // server-side, valida legajo único (409), respeta el límite del plan,
  // registra auditoría y manda el email de invitación si corresponde.
  const handleAlta = async (form) => {
    setSaving(true);
    try {
      const nombre = capitalizarNombre(form.nombre.trim());
      const res = await apiFetch("/api/empleados", {
        method: "POST",
        body: JSON.stringify({
          nombre,
          apodo: form.apodo?.trim() || generarApodo(nombre),
          legajo: form.legajo?.trim() || String(legajoProvisorio()),
          division: form.division || null,
          rol: form.rol || "operativo",
          area: form.area || "produccion",
          email: form.email?.trim() || null,
          pre_cargado: !!form.pre_cargado,
          ...(conPuestoId && form.puesto_id ? { puesto_id: form.puesto_id } : {}),
          ...(plantas.length > 1 && form.planta_id ? { planta_id: form.planta_id } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
      setModalAlta(null);
      if (data.activacion?.codigo) {
        setModalCodigos({
          codigos: [{ nombre: data.nombre, legajo: data.legajo, codigo: data.activacion.codigo, link: data.activacion.link }],
          vigencia: data.activacion.vigencia_dias,
        });
      }
      cargar();
    } catch (err) {
      console.error("Error en alta:", err);
      toast.error("Error al dar de alta: " + err.message);
    } finally {
      setSaving(false);
    }
  };

  /* ── Editar ── */
  // PATCH /api/empleados valida pertenencia a la empresa y solo permite
  // cambiar rol a usuarios gerenciales. El legajo no se edita (identifica
  // las fichadas históricas).
  const handleEditar = async (form) => {
    setSaving(true);
    try {
      const nombre = capitalizarNombre(form.nombre.trim());
      const res = await apiFetch(`/api/empleados?id=${encodeURIComponent(form.id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          nombre,
          apodo: form.apodo?.trim() || generarApodo(nombre),
          division: form.division || null,
          rol: form.rol || "operativo",
          area: form.area || "produccion",
          email: form.email?.trim() || null,
          ...(plantas.length > 1 && form.planta_id ? { planta_id: form.planta_id } : {}),
          ...(form.puesto_id !== undefined ? { puesto_id: form.puesto_id || null } : {}),
          ...(form.es_instalador !== undefined ? { es_instalador: !!form.es_instalador } : {}),
          ...(form.es_mantenimiento !== undefined ? { es_mantenimiento: !!form.es_mantenimiento } : {}),
          // Con la 252 la etapa de la planta la calcula el servidor desde los puestos; sin puesto, hace de todo
          ...(form.puesto_2_id !== undefined
            ? { puesto_2_id: (form.puesto_id && form.puesto_2_id) || null, puesto_3_id: (form.puesto_id && form.puesto_3_id) || null,
                ...(form.puesto_id ? {} : { puesto_planta: null, puesto_planta_2: null, puesto_planta_3: null }) }
            : {
                ...(form.puesto_planta !== undefined ? { puesto_planta: form.puesto_planta || null } : {}),
                ...(form.puesto_planta_2 !== undefined ? { puesto_planta_2: form.puesto_planta_2 || null } : {}),
                ...(form.puesto_planta_3 !== undefined ? { puesto_planta_3: form.puesto_planta_3 || null } : {}),
              }),
          ...(sesion?.rol === "gerencial" && form.solo_su_division !== undefined
            ? { solo_su_division: form.rol === "administrativo" && !!form.solo_su_division }
            : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
      setModalEditar(null);
      cargar();
    } catch (err) {
      console.error("Error editando:", err);
      toast.error("Error al editar: " + err.message);
    } finally {
      setSaving(false);
    }
  };

  /* ── Baja ── */
  // DELETE /api/empleados hace el soft-delete con auditoría y bloquea
  // desactivarse a uno mismo.
  const handleBaja = async () => {
    if (!modalBaja) return;
    setSaving(true);
    try {
      const res = await apiFetch(`/api/empleados?id=${encodeURIComponent(modalBaja.id)}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
      setModalBaja(null);
      cargar();
    } catch (err) {
      console.error("Error en baja:", err);
      toast.error("Error al dar de baja: " + err.message);
    } finally {
      setSaving(false);
    }
  };

  /* ── CSV import ── */
  const handleCSVFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target.result;
      const filas = parseEmpleadosCSV(text);
      if (filas.length === 0) {
        toast.error("No se encontraron registros válidos en el CSV. Verificá que tenga al menos una columna 'nombre'.");
        return;
      }
      setModalCSV(filas);
      setCsvRawText(text);
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleCSVConfirm = async () => {
    if (!csvRawText) return;
    setSaving(true);
    setProgresoCSV(`Importando ${modalCSV.length} empleados...`);
    try {
      const res = await apiFetch("/api/empleados/import-csv", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: csvRawText,
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || "Error al importar");

      const erroresTxt = data.errors?.length ? ` · ${data.errors.length} con error` : "";
      if (data.errors?.length) console.warn("Errores import CSV empleados:", data.errors);
      if (data.created > 0) {
        toast.success(`${data.created} importados · ${data.skipped} duplicados${erroresTxt}`);
      } else {
        toast.info(`0 importados · ${data.skipped} duplicados${erroresTxt}`);
      }
      if (data.activaciones?.length) {
        setModalCodigos({ codigos: data.activaciones, vigencia: data.vigencia_dias });
      }
    } catch (err) {
      console.error("Error en importación CSV:", err);
      toast.error("Error al importar: " + err.message);
    }
    setProgresoCSV("");
    setModalCSV(null);
    setCsvRawText(null);
    setSaving(false);
    await cargar();
  };

  /* ── Código de acceso ── */
  // Genera un código nuevo (invalida el anterior). Sirve para reenviar la
  // activación o para recuperar el acceso de quien no tiene email.
  // Un administrativo solo puede hacerlo para operativos (lo valida el server).
  const puedeGenerarCodigo = (emp) =>
    emp.id !== sesion?.id && (sesion?.rol === "gerencial" || (emp.rol || "operativo") === "operativo");

  const generarCodigo = async (emp) => {
    setSaving(true);
    try {
      const res = await apiFetch("/api/empleados/activacion", {
        method: "POST",
        body: JSON.stringify({ empleado_id: emp.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
      setModalCodigos({
        codigos: [{ nombre: data.nombre, legajo: data.legajo, codigo: data.activacion.codigo, link: data.activacion.link }],
        vigencia: data.activacion.vigencia_dias,
      });
    } catch (err) {
      toast.error("No se pudo generar el código: " + err.message);
    } finally {
      setSaving(false);
    }
  };

  /* ── PIN asignado por administración (reforma UX R6) ── */
  const puedeDarPin = (emp) => emp.id !== sesion?.id && (emp.rol || "operativo") === "operativo";
  const darPin = async (emp) => {
    const ok = await confirmar(
      `Se genera un PIN nuevo de 4 números para ${emp.nombre}. Si ya tenía uno, deja de servir.`,
      { title: "¿Dar un PIN nuevo?", confirmLabel: "Dar PIN" }
    );
    if (!ok) return;
    setSaving(true);
    try {
      const res = await apiFetch("/api/empleados/pin", { method: "POST", body: JSON.stringify({ empleado_id: emp.id }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "No se pudo generar el PIN");
      setModalPin({ nombre: data.nombre, legajo: data.legajo, pin: data.pin });
      cargar();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  /* ── Iniciales avatar ── */
  const iniciales = (nombre) => (nombre || "").split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase();

  /* ═══ RENDER ═══ */
  return (
    <section aria-label="Equipo" className="font-body flex-1 overflow-y-auto px-[18px] pb-[110px]">
      {/* Métricas */}
      <div className="grid grid-cols-3 gap-2 mb-4">
        <div className="g-card text-center">
          <div className="g-overline">Activos</div>
          <div className="font-heading text-[26px] font-bold text-gypi-green mt-0.5">{totalActivos}</div>
        </div>
        <div className="g-card text-center">
          <div className="g-overline">Inactivos</div>
          <div className="font-heading text-[26px] font-bold text-gypi-mute mt-0.5">{totalInactivos}</div>
        </div>
        <div className="g-card text-center">
          <div className="g-overline">Pre-carga</div>
          <div className="font-heading text-[26px] font-bold text-gypi-cyan mt-0.5">{preCargados}</div>
        </div>
      </div>

      {/* H4 del manual (20/12): quién sabe hacer cada puesto */}
      {catalogo && conPuestoId && grados && catalogo.puestos.length > 0
        ? <MatrizGrados empleados={empleados} catalogo={catalogo} filas={grados} onFilas={setGrados} procesos={procesos} puestosPlanta={puestos}
            onMeta={(id, meta) => setCatalogo((c) => ({ ...c, puestos: c.puestos.map((p) => (p.id === id ? { ...p, meta_polivalencia: meta } : p)) }))} />
        : <MatrizPolivalencia empleados={empleados} puestos={puestos} />}

      {/* Buscador y filtros plegados */}
      <div className="flex gap-2 mb-3">
        <label htmlFor="search-personal" className="sr-only">Buscar empleado</label>
        <input
          id="search-personal"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Buscar nombre o legajo"
          className="g-input flex-1 min-w-0"
        />
        <button onClick={() => setVerFiltros(v => !v)} aria-expanded={verFiltros}
          className={`shrink-0 min-h-[48px] px-3.5 rounded-xl border text-[15px] font-semibold cursor-pointer ${filtrosActivos ? "border-gypi-amber bg-gypi-amber/10 text-gypi-amber-ink" : "border-gypi-border bg-transparent text-gypi-text"}`}>
          Filtrar{filtrosActivos ? ` (${filtrosActivos})` : ""}
        </button>
      </div>
      {verFiltros && (
        <div className="mb-3">
        {/* Filtro planta: solo con más de una (ítem 36) */}
        {plantas.length > 1 && (
          <FilaDeslizable role="group" aria-label="Filtrar por planta" activa={filtroPlanta} className="gap-1.5 mb-2 pb-1">
            <Chip active={filtroPlanta === "todas"} onClick={() => setFiltroPlanta("todas")} color={AMBER}>Todas las plantas</Chip>
            {plantas.map(p => (
              <Chip key={p.id} active={filtroPlanta === p.id} onClick={() => setFiltroPlanta(p.id)} color={CYAN}>🏭 {p.nombre}</Chip>
            ))}
          </FilaDeslizable>
        )}

        {/* Filtro división */}
        <FilaDeslizable role="group" aria-label="Filtrar por división" activa={filtroDiv} className="gap-1.5 mb-2 pb-1">
          <Chip active={filtroDiv === "todas"} onClick={() => setFiltroDiv("todas")} color={AMBER}>Todas</Chip>
          {DIVISIONES.map(d => (
            <Chip key={d.id} active={filtroDiv === d.id} onClick={() => setFiltroDiv(d.id)} color={d.color || CYAN}>
              {d.icon ? `${d.icon} ` : ""}{d.label}
            </Chip>
          ))}
        </FilaDeslizable>

        {/* Filtro rol */}
        <FilaDeslizable role="group" aria-label="Filtrar por rol" activa={filtroRol} className="gap-1.5 mb-2 pb-1">
          {[["todos", "Todos", "var(--color-text-dim)"], ...ROLES.map(r => [r, nombreRol(r), AMBER])].map(([key, label, color]) => (
            <Chip key={`rol-${key}`} active={filtroRol === key} onClick={() => setFiltroRol(key)} color={color}>{label}</Chip>
          ))}
        </FilaDeslizable>

        {/* Filtro estado */}
        <FilaDeslizable role="group" aria-label="Filtrar por estado" activa={filtroEstado} className="gap-1.5 pb-1">
          {[["activos", "Activos", GREEN], ["inactivos", "Inactivos", "var(--color-text-muted)"], ["todos", "Todos", "var(--color-text-dim)"]].map(([key, label, color]) => (
            <Chip key={key} active={filtroEstado === key} onClick={() => setFiltroEstado(key)} color={color}>{label}</Chip>
          ))}
        </FilaDeslizable>
        </div>
      )}

      {/* Lo de todos los días a la vista; CSV, tarjetas y kiosco en Más acciones */}
      <div className="flex gap-2 mb-2">
        <button
          onClick={() => setModalAlta({ nombre: "", legajo: "", apodo: "", email: "", division: "", rol: "operativo", area: "produccion", pre_cargado: false })}
          className="flex-1 min-h-[48px] rounded-xl border-none bg-gypi-green/15 text-gypi-green text-[15px] font-bold cursor-pointer"
        >
          + Alta
        </button>
        <button onClick={() => setMasAcciones(v => !v)} aria-expanded={masAcciones}
          className="flex-1 min-h-[48px] rounded-xl border border-gypi-border bg-transparent text-gypi-text text-[15px] font-semibold cursor-pointer">
          ⋯ Más acciones {masAcciones ? "▲" : "▼"}
        </button>
      </div>
      <input ref={fileRef} type="file" accept=".csv" onChange={handleCSVFile} className="hidden" />
      {masAcciones && (
        <div className="flex flex-col gap-2 mb-3">
          <div className="g-card !p-3 flex flex-col gap-2">
            <button onClick={() => fileRef.current?.click()} className="g-btn g-btn-secondary w-full text-[14px] font-bold">
              📤 Importar personas desde un CSV
            </button>
            <div className="text-xs text-gypi-dim">
              Columnas <span className="font-mono">legajo, nombre</span> (obligatorias), <span className="font-mono">division, rol, area, email</span> (opcionales).
            </div>
          </div>
          <button
            onClick={imprimirQRPersonales}
            disabled={operariosParaQR.length === 0 || !empresa?.slug}
            title="Imprimir una tarjeta con QR por operario (los de la lista filtrada)"
            className="g-btn g-btn-secondary w-full text-[14px] font-bold disabled:opacity-50"
          >
            Imprimir tarjetas QR
          </button>
          {tieneModulo(empresa, "actividad") && <CelularesPuesto slug={empresa?.slug} etapas={etapasCtx} />}
          {/* Sin fichaje (Más → Módulos) no hay kiosco de fichaje */}
          {tieneModulo(empresa, "fichaje") && <div className="g-card !p-3 flex items-center justify-between gap-2">
            <div className="text-xs text-gypi-dim">
              <b className="text-gypi-text">Modo kiosco:</b> usá este dispositivo como punto de fichaje en la entrada (tarjeta QR o legajo + PIN).
            </div>
            <button onClick={activarKioscoAqui} disabled={!empresa?.slug} className="g-btn g-btn-secondary text-xs font-bold font-heading shrink-0 disabled:opacity-50">
              Activar acá
            </button>
          </div>}
        </div>
      )}

      {/* Lista empleados */}
      {loadError ? (
        <button onClick={cargar} className="w-full g-card text-center p-8 cursor-pointer border border-gypi-red/30">
          <div className="text-sm font-bold text-gypi-red">⚠ {loadError}</div>
        </button>
      ) : loading && empleados.length === 0 ? (
        <div className="gypi-dots"><span style={{ background: AMBER }} /><span style={{ background: AMBER }} /><span style={{ background: AMBER }} /></div>
      ) : filtrados.length === 0 ? (
        <div className="g-card text-center p-10">
          <div className="text-[32px] mb-3">👥</div>
          <div className="text-sm font-bold text-gypi-text">Sin resultados</div>
          <div className="text-xs text-gypi-dim mt-1.5">
            {search ? "No se encontraron empleados con ese criterio." : "No hay empleados cargados aún."}
          </div>
        </div>
      ) : (
        <div className="lista-ancha flex flex-col gap-2">
          {filtrados.map(emp => {
            const divInfo = DIVISIONES.find(d => d.id === emp.division);
            const isInactivo = emp.activo === false;
            return (
              <div key={emp.id} className="g-card" style={{ opacity: isInactivo ? 0.5 : 1 }}>
                <div className="flex items-center gap-2.5">
                  {/* Avatar iniciales */}
                  <div className="w-[38px] h-[38px] rounded-[10px] flex items-center justify-center font-heading text-xs font-bold" style={{
                    background: isInactivo ? "var(--color-surf-lo)" : (divInfo?.color ? `${divInfo.color}22` : "var(--color-surf-lo)"),
                    color: isInactivo ? "var(--color-text-muted)" : (divInfo?.color || "var(--color-text-dim)"),
                  }}>
                    {iniciales(emp.nombre)}
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-bold text-gypi-text truncate">{emp.nombre}</div>
                    <div className="text-xs text-gypi-dim mt-px truncate">
                      {divInfo?.label || "Sin división"} · {textoPuestos(emp, catalogo?.puestos || []) ? `${textoPuestos(emp, catalogo?.puestos || [])} · ` : ""}{nombreArea(emp.area || "produccion")} · {nombreRol(emp.rol, { soloSuDivision: emp.solo_su_division })}{emp.es_instalador ? " · instalador" : ""}{emp.es_mantenimiento ? " · mantenimiento" : ""}
                      {plantas.length > 1 && nombrePlanta(plantas, emp.planta_id) ? ` · 🏭 ${nombrePlanta(plantas, emp.planta_id)}` : ""}
                    </div>
                  </div>

                  {/* Tags */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {divInfo && emp.division && <Tag color={divInfo.color || CYAN}>{divInfo.label}</Tag>}
                    {emp.pre_cargado && <Tag color={CYAN}>pre</Tag>}
                    {emp.estado_activacion === "pendiente_activacion" && !isInactivo && <Tag color={AMBER}>sin activar</Tag>}
                    {isInactivo && <Tag color={RED}>baja</Tag>}
                  </div>
                </div>

                {/* Acciones */}
                {!isInactivo && (
                  <div className="flex flex-wrap gap-2 mt-2.5 pt-2.5 border-t border-gypi-border">
                    <button
                      onClick={() => setModalEditar({ ...emp })}
                      className="g-btn g-btn-secondary flex-1 min-w-[120px] text-xs"
                    >
                      Editar
                    </button>
                    <button
                      onClick={() => setModalVacaciones(emp)}
                      className="g-btn g-btn-secondary flex-1 min-w-[120px] text-xs"
                      title="Cargar los días de vacaciones: esos días no cuenta sus horas en la planificación"
                    >
                      🏖️ Vacaciones
                    </button>
                    {puedeDarPin(emp) && (
                      <button
                        onClick={() => darPin(emp)}
                        disabled={saving}
                        className="g-btn g-btn-secondary flex-1 min-w-[120px] text-xs"
                        title={`Le da un PIN de 4 números para ${tieneModulo(empresa, "fichaje") ? "fichar en el kiosco o " : ""}entrar sin contraseña`}
                      >
                        Dar PIN
                      </button>
                    )}
                    {puedeGenerarCodigo(emp) && (
                      <button
                        onClick={() => generarCodigo(emp)}
                        disabled={saving}
                        className="g-btn g-btn-secondary flex-1 min-w-[120px] text-xs"
                        title="Genera un código nuevo para activar la cuenta o recuperar el acceso"
                      >
                        Código de acceso
                      </button>
                    )}
                    <button
                      onClick={() => setModalBaja(emp)}
                      className="g-btn g-btn-danger flex-1 min-w-[120px] text-xs"
                    >
                      Dar de baja
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modales */}
      {modalAlta && (
        <ModalEmpleado
          mode="alta"
          initialData={modalAlta}
          divisiones={DIVISIONES}
          rolesPermitidos={rolesPermitidos}
          plantas={plantas}
          catalogo={catalogo}
          procesos={procesos}
          conPuestoId={conPuestoId}
          onClose={() => setModalAlta(null)}
          onSave={handleAlta}
          saving={saving}
        />
      )}
      {modalEditar && (
        <ModalEmpleado
          mode="editar"
          initialData={modalEditar}
          divisiones={DIVISIONES}
          puedeMarcarSupervisor={sesion?.rol === "gerencial"}
          rolesPermitidos={rolesPermitidos}
          plantas={plantas}
          puestos={puestos}
          catalogo={catalogo}
          procesos={procesos}
          conPuestoId={conPuestoId}
          grados={grados && catalogo ? gradosEnPlanta(modalEditar.id, grados, catalogo, { procesos, puestosPlanta: puestos }) : null}
          gradosPuesto={grados ? new Map(grados.filter((f) => f.empleado_id === modalEditar.id).map((f) => [f.puesto_id, f.grado])) : null}
          onClose={() => setModalEditar(null)}
          onSave={handleEditar}
          saving={saving}
        />
      )}
      {modalBaja && (
        <ModalConfirmarBaja
          empleado={modalBaja}
          onClose={() => setModalBaja(null)}
          onConfirm={handleBaja}
          saving={saving}
        />
      )}
      {modalCSV && (
        <ModalCSVPreview
          filas={modalCSV}
          divisiones={DIVISIONES}
          onClose={() => { setModalCSV(null); setCsvRawText(null); }}
          onConfirm={handleCSVConfirm}
          saving={saving}
          progreso={progresoCSV}
        />
      )}
      {modalPin && <ModalPin datos={modalPin} empresa={empresa} onClose={() => setModalPin(null)} />}
      {modalVacaciones && <CargarVacaciones empleadoFijo={modalVacaciones} usuario={sesion} onCerrar={() => setModalVacaciones(null)} />}
      {ConfirmDialog}
      {modalCodigos && (
        <ModalCodigos
          codigos={modalCodigos.codigos}
          vigencia={modalCodigos.vigencia}
          empresa={empresa}
          onClose={() => setModalCodigos(null)}
        />
      )}
    </section>
  );
}
