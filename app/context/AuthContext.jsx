"use client";
// ═══════════════════════════════════════════════════════════
// AuthContext — Sesión, login, logout, empresa
//
// ENTREGA 2C: Centraliza los siguientes estados de page.js:
//   usuario, empresa, init, slugInvalido
// Y las funciones: login, logout, cargarEmpresa, loadConfigEmpresa
//
// Reemplaza:
//   - 5 useStates (usuario, empresa, init, slugInvalido, forceRender)
//   - Lógica de sessionStorage gi-session / gi-session-time
//   - cargarEmpresa() con pre-login (slug) y post-login (token)
//   - loadConfigEmpresa() para divisiones/etapas
//   - onUnauthorized callback
//
// Uso en cualquier componente:
//   const { usuario, empresa, login, logout, isGer, divisiones, etapas } = useAuth();
// ═══════════════════════════════════════════════════════════

import { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import * as Sentry from "@sentry/nextjs";
import { puedeModoEsencial } from "../lib/modoEsencial";
import { setToken, getToken, clearToken, onUnauthorized, setEmpresaId, setRefreshToken, apiFetch } from "../lib/supabase";
import { setColoresEmpresa, resetColores, conTemaPersonal, esTemaValido } from "../lib/theme";

import { recordarEmpresa } from "../lib/ultimaEmpresa";
import { restaurarSesion } from "../lib/restaurarSesion";
import { borrarInstantaneas } from "../lib/instantanea";
import { CACHE_DATOS_OFFLINE } from "../lib/registrarSW";
import { olvidarTokenPush } from "../lib/push";
// Exportado (además de useAuth) para poder envolver componentes en tests
// con un valor de contexto mínimo, sin pasar por el AuthProvider real
// (que depende de next/navigation y hace fetch al montar).
export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const { slug } = useParams();
  const router = useRouter();

  const [usuario, setUsuario] = useState(null);
  const [empresa, setEmpresa] = useState({
    nombre: "Gypi", nombre_corto: "Gypi",
    color_primario: "#F97316", color_secundario: "#8B5CF6",
    prompt_ia_obra: "", prompt_ia_chat: "",
  });
  const [divisiones, setDivisionesState] = useState([]);
  const [etapas, setEtapas] = useState([]);
  const [plantas, setPlantas] = useState([]);
  const [causasParada, setCausasParada] = useState([]);
  const [checklistLiberacion, setChecklistLiberacion] = useState([]);
  const [checklistCarga, setChecklistCarga] = useState([]);
  const [checklistInstalacion, setChecklistInstalacion] = useState([]);
  const [defectos, setDefectos] = useState([]);
  const [init, setInit] = useState(false);
  const [slugInvalido, setSlugInvalido] = useState(false);

  // ─── Cargar config de empresa (divisiones/etapas) ───
  const loadConfigEmpresa = useCallback(async (eid) => {
    if (!eid) return;
    try {
      const token = getToken();
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch("/api/config-empresa", { headers });
      const data = await res.json();
      if (data.divisiones) {
        setDivisionesState(data.divisiones);
      }
      if (data.etapas) setEtapas(data.etapas);
      if (data.plantas) setPlantas(data.plantas);
      if (Array.isArray(data.causas_parada)) setCausasParada(data.causas_parada);
      if (Array.isArray(data.checklist_liberacion)) setChecklistLiberacion(data.checklist_liberacion);
      if (Array.isArray(data.checklist_carga)) setChecklistCarga(data.checklist_carga);
      if (Array.isArray(data.checklist_instalacion)) setChecklistInstalacion(data.checklist_instalacion);
      if (Array.isArray(data.defectos)) setDefectos(data.defectos);
    } catch (e) {
      console.error("Error cargando config empresa:", e);
    }
  }, []);

  // ─── Cargar empresa (pre-login: por slug, post-login: via cookie) ───
  // No usa getToken() — la sesión autenticada se detecta por gi-session en sessionStorage.
  // Las cookies httpOnly autentican las llamadas al servidor automáticamente.
  const cargarEmpresa = useCallback(() => {
    async function intentar(intento = 0) {
      let hasSession = false;
      try { hasSession = !!sessionStorage.getItem("gi-session"); } catch {}

      try {
        if (!hasSession && slug) {
          // Pre-login: resolver por slug (público)
          const r = await fetch(`/api/empresa?slug=${encodeURIComponent(slug)}`);
          const d = await r.json();
          if (r.status === 404 || d?.error) { setSlugInvalido(true); return; }
          recordarEmpresa(d); // F4-17: para ofrecer volver si un link falla
          setEmpresa(d);
          setColoresEmpresa(d);
          return;
        }
        if (hasSession) {
          // Post-login: traer empresa completa (autenticado via cookie httpOnly).
          // Solo actualizamos si la respuesta contiene un id real — el servidor
          // puede devolver DEFAULTS (sin id) si la sesión aún no fue validada.
          const r = await fetch("/api/empresa", { credentials: "include" });
          const d = await r.json();
          if (d && !d.error && d.id) {
            setEmpresa(d);
            setColoresEmpresa(d);
            loadConfigEmpresa(d.id);
            return;
          }
          // Carrera conocida: justo después de un login recién hecho (típico
          // en una PWA recién abierta), la cookie httpOnly puede no estar
          // todavía validada server-side y el servidor devuelve los DEFAULTS
          // (sin id). Antes esto se quedaba así para siempre el resto de la
          // sesión — empresa nunca se actualizaba (colores/plan quedaban en
          // el placeholder) hasta el próximo login. Reintentar unas pocas
          // veces con backoff en vez de abandonar en el primer intento.
          if (intento < 3) {
            setTimeout(() => { intentar(intento + 1); }, 400 * (intento + 1));
          } else {
            try {
              Sentry.captureMessage("cargarEmpresa: empresa sin id tras reintentos", {
                level: "warning",
                extra: { slug, intentos: intento },
              });
            } catch {}
          }
        }
      } catch (e) {
        try {
          Sentry.captureException(e, { extra: { context: "cargarEmpresa", slug, hasSession, intento } });
        } catch {}
        if (process.env.NODE_ENV !== "production") console.error("cargarEmpresa error:", e);
      }
    }
    return intentar(0);
  }, [slug, loadConfigEmpresa]);

  // ─── Resolver branding al montar ───
  useEffect(() => { cargarEmpresa(); }, [cargarEmpresa]);

  // ─── Restaurar sesión ───
  // Primero la copia de esta pestaña; si no hay (app recién abierta), se le
  // pregunta al servidor por la sesión de las cookies, que dura 30 días (F1-03).
  useEffect(() => {
    let cancelado = false;
    let enPestana = null;
    try {
      const s = sessionStorage.getItem("gi-session");
      if (s) enPestana = JSON.parse(s);
    } catch {}
    if (enPestana && (!slug || !enPestana.empresa?.slug || enPestana.empresa.slug === slug)) {
      setUsuario(enPestana);
      setInit(true);
      return;
    }
    restaurarSesion(slug).then((u) => {
      if (cancelado) return;
      if (u) {
        setUsuario(u);
        try {
          sessionStorage.setItem("gi-session", JSON.stringify(u));
        } catch {}
        recordarEmpresa(u.empresa);
        loadConfigEmpresa(u.empresa_id);
        cargarEmpresa();
      }
      setInit(true);
    });
    return () => { cancelado = true; };
    // Solo al montar: cargarEmpresa/loadConfigEmpresa cambian con el slug, que no cambia sin remontar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── Auto-logout en 401 del servidor ───
  useEffect(() => {
    onUnauthorized(() => {
      setUsuario(null);
      clearToken();
      try {
        sessionStorage.removeItem("gi-session");
      } catch {}
      // Re-cargar empresa por slug para que empresa.id esté disponible al re-loguear
      cargarEmpresa();
    });
  }, [cargarEmpresa]);

  // ─── Login ───
  const login = useCallback((u, tokens = {}) => {
    const safe = { ...u };
    delete safe.password;
    setUsuario(safe);
    if (safe.empresa_id) setEmpresaId(safe.empresa_id);

    // Guardar tokens si vienen del login (1E JWT)
    if (tokens.token) setToken(tokens.token);
    if (tokens.refresh_token) setRefreshToken(tokens.refresh_token);

    // Copia en la pestaña; al reabrir la app la sesión se restaura desde las cookies
    try {
      sessionStorage.setItem("gi-session", JSON.stringify(safe));
    } catch {}
    recordarEmpresa(safe.empresa);

    // Cargar config de empresa
    if (safe.empresa_id) loadConfigEmpresa(safe.empresa_id);
    cargarEmpresa();
  }, [loadConfigEmpresa, cargarEmpresa]);

  // ─── Logout ───
  const logout = useCallback(async () => {
    setUsuario(null);
    clearToken();
    try {
      sessionStorage.removeItem("gi-session");
    } catch {}
    // Lo guardado para abrir sin conexión (ítem 21) no queda para el próximo
    borrarInstantaneas();
    try { await globalThis.caches?.delete(CACHE_DATOS_OFFLINE); } catch {}
    // Los avisos de esta persona dejan de llegar a este celular
    await olvidarTokenPush();
    // Limpiar cookies httpOnly desde el servidor
    await fetch("/api/logout", { method: "POST", credentials: "include" }).catch(() => {});
    // Vuelve al ingreso de su empresa, no a la página comercial (F1-03)
    router.push(slug ? `/${slug}` : "/");
  }, [router, slug]);

  // ─── Actualizar datos del usuario de la sesión (p. ej. tiene_pin) ───
  const actualizarUsuario = useCallback((cambios) => {
    setUsuario(prev => {
      if (!prev) return prev;
      const nuevo = { ...prev, ...cambios };
      try { sessionStorage.setItem("gi-session", JSON.stringify(nuevo)); } catch {}
      return nuevo;
    });
  }, []);

  // ─── Actualizar empresa (desde admin_empresa_screen) ───
  const updateEmpresa = useCallback((updates) => {
    setEmpresa(prev => {
      const updated = { ...prev, ...updates };
      setColoresEmpresa(updated);
      return updated;
    });
    if (usuario?.empresa_id) loadConfigEmpresa(usuario.empresa_id);
  }, [usuario, loadConfigEmpresa]);

  // ─── Tema por persona (28/12, cambio 16; migración 267) ───
  // Se recuerda en el aparato para no parpadear y se confirma con el servidor.
  const [temaPersonal, setTemaPersonalEstado] = useState(null);
  const temaAplicado = useRef(false);
  const usuarioId = usuario?.id || null;
  useEffect(() => {
    if (!usuarioId) { setTemaPersonalEstado(null); return; }
    let vivo = true;
    try { const t = localStorage.getItem(`gi-tema-${usuarioId}`); if (esTemaValido(t)) setTemaPersonalEstado(t); } catch {}
    apiFetch("/api/mi-tema")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!vivo || !d || d.sin_267) return;
        const t = esTemaValido(d.tema) ? d.tema : null;
        setTemaPersonalEstado(t);
        try { if (t) localStorage.setItem(`gi-tema-${usuarioId}`, t); else localStorage.removeItem(`gi-tema-${usuarioId}`); } catch {}
      })
      .catch(() => {});
    return () => { vivo = false; };
  }, [usuarioId]);
  useEffect(() => {
    if (!empresa) return;
    if (temaPersonal) {
      resetColores();
      setColoresEmpresa(conTemaPersonal(empresa, temaPersonal));
      temaAplicado.current = true;
    } else if (temaAplicado.current) {
      resetColores();
      setColoresEmpresa(empresa);
      temaAplicado.current = false;
    }
  }, [empresa, temaPersonal]);
  /** Lo elige la persona en Mi cuenta (null = el de la empresa). Devuelve el error, si hubo. */
  const elegirTema = useCallback(async (tema) => {
    const r = await apiFetch("/api/mi-tema", { method: "POST", body: JSON.stringify({ tema }) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) return d.error || "No se pudo guardar el tema";
    setTemaPersonalEstado(tema);
    try { if (tema) localStorage.setItem(`gi-tema-${usuarioId}`, tema); else localStorage.removeItem(`gi-tema-${usuarioId}`); } catch {}
    return null;
  }, [usuarioId]);

  // ─── Modo "Lo esencial" (29/12; app/lib/modoEsencial.js) ───
  // modoEsencial: lo que eligió la persona (se guarda en el servidor y se
  // recuerda en el aparato). verTodo: "Ver todo" por un rato, hasta cerrar la pestaña.
  const [modoEsencial, setModoEsencialEstado] = useState(false);
  const [verTodo, setVerTodoEstado] = useState(false);
  const oficinaModo = puedeModoEsencial(usuario);
  useEffect(() => {
    if (!usuarioId || !oficinaModo) { setModoEsencialEstado(false); return; }
    let vivo = true;
    try { setModoEsencialEstado(localStorage.getItem(`gi-esencial-${usuarioId}`) === "1"); } catch {}
    try { setVerTodoEstado(sessionStorage.getItem("gi-ver-todo") === "1"); } catch {}
    apiFetch("/api/mi-modo")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!vivo || !d) return;
        const activo = d.esencial === true;
        setModoEsencialEstado(activo);
        try { if (activo) localStorage.setItem(`gi-esencial-${usuarioId}`, "1"); else localStorage.removeItem(`gi-esencial-${usuarioId}`); } catch {}
      })
      .catch(() => {});
    return () => { vivo = false; };
  }, [usuarioId, oficinaModo]);
  /** Lo prende o apaga la persona para sí misma. Devuelve el error, si hubo. */
  const elegirModoEsencial = useCallback(async (activo) => {
    const r = await apiFetch("/api/mi-modo", { method: "POST", body: JSON.stringify({ esencial: !!activo }) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) return d.error || "No se pudo guardar";
    setModoEsencialEstado(!!activo);
    setVerTodoEstado(false);
    try {
      if (activo) localStorage.setItem(`gi-esencial-${usuarioId}`, "1"); else localStorage.removeItem(`gi-esencial-${usuarioId}`);
      sessionStorage.removeItem("gi-ver-todo");
    } catch {}
    return null;
  }, [usuarioId]);
  const elegirVerTodo = useCallback((v) => {
    setVerTodoEstado(!!v);
    try { if (v) sessionStorage.setItem("gi-ver-todo", "1"); else sessionStorage.removeItem("gi-ver-todo"); } catch {}
  }, []);
  /** ¿Se esconde ahora lo que no es de todos los días? */
  const esencial = oficinaModo && modoEsencial && !verTodo;

  const isGer = usuario && (usuario.rol === "gerencial" || usuario.rol === "administrativo");

  return (
    <AuthContext.Provider value={{
      usuario,
      empresa,
      divisiones,
      etapas,
      plantas,
      causasParada,
      setCausasParada,
      checklistLiberacion,
      setChecklistLiberacion,
      checklistCarga,
      setChecklistCarga,
      checklistInstalacion,
      setChecklistInstalacion,
      defectos,
      setDefectos,
      init,
      slugInvalido,
      isGer,
      login,
      logout,
      updateEmpresa,
      actualizarUsuario,
      loadConfigEmpresa,
      recargarConfig: () => loadConfigEmpresa(usuario?.empresa_id),
      cargarEmpresa,
      temaPersonal,
      elegirTema,
      modoEsencial,
      elegirModoEsencial,
      verTodo,
      elegirVerTodo,
      esencial,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth debe usarse dentro de <AuthProvider>");
  return ctx;
}
