// ═══════════════════════════════════════════════════════════
// lib/push.js — Push Notifications (Bloque 4)
// Config Firebase desde NEXT_PUBLIC_* env vars
// ═══════════════════════════════════════════════════════════

import { configFirebase } from "./firebaseConfig";

// El mismo proyecto que el service worker (ver /firebase-config.js)
const FIREBASE_CONFIG = configFirebase();

const VAPID_KEY = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY;

let firebaseApp = null;
let messaging = null;

async function getMessaging() {
  if (messaging) return messaging;
  const { initializeApp, getApps } = await import("firebase/app");
  const { getMessaging: getMsg, isSupported } = await import("firebase/messaging");
  const supported = await isSupported();
  if (!supported) {
    console.warn("[Push] Este navegador no soporta push notifications");
    return null;
  }
  firebaseApp = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
  messaging = getMsg(firebaseApp);
  return messaging;
}

export async function registerSW() {
  if (!("serviceWorker" in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
    console.log("[Push] SW registrado:", reg.scope);
    return reg;
  } catch (err) {
    console.error("[Push] Error registrando SW:", err);
    return null;
  }
}

// El último token de este celular: para no anotarlo más de una vez por día y
// para borrarlo al cerrar sesión.
export const CLAVE_TOKEN_PUSH = "gypi_push_token";

function leerAnotado() {
  try { return JSON.parse(localStorage.getItem(CLAVE_TOKEN_PUSH) || "null"); } catch { return null; }
}

/** Pide a Firebase la dirección de avisos de este celular (ya con permiso). */
async function obtenerToken() {
  const swReg = await registerSW();
  if (!swReg) return { ok: false, reason: "sw_failed" };
  const msg = await getMessaging();
  if (!msg) return { ok: false, reason: "unsupported" };
  // Recién instalado, el service worker tarda en activarse y sin eso el
  // navegador rechaza la suscripción
  const activo = await navigator.serviceWorker.ready;
  const { getToken } = await import("firebase/messaging");
  const token = await getToken(msg, { vapidKey: VAPID_KEY, serviceWorkerRegistration: activo || swReg });
  return token ? { ok: true, token } : { ok: false, reason: "no_token" };
}

async function anotarEsteCelular(legajo) {
  const r = await obtenerToken();
  if (!r.ok) return r;
  await guardarToken(legajo, r.token);
  return r;
}

export async function requestPushPermission(legajo) {
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return { ok: false, reason: permission === "denied" ? "denied" : "dismissed" };
    return await anotarEsteCelular(legajo);
  } catch (err) {
    console.error("[Push] Error:", err);
    return { ok: false, reason: err.message };
  }
}

/**
 * Con el permiso ya dado, vuelve a anotar este celular al abrir la app (una
 * vez por día). Antes se anotaba solo al tocar "Activar": si fallaba, o si la
 * limpieza semanal lo borraba a los 60 días, no volvía nunca. No pide permiso.
 */
export async function renovarTokenPush(legajo, ahora = new Date()) {
  if (!legajo || getPushPermissionStatus() !== "granted") return { ok: false, reason: "sin_permiso" };
  const previo = leerAnotado();
  if (previo && String(previo.legajo) === String(legajo) && previo.dia === ahora.toISOString().slice(0, 10)) {
    return { ok: true, token: previo.token };
  }
  try {
    return await anotarEsteCelular(legajo);
  } catch (err) {
    console.error("[Push] No se pudo anotar este celular:", err);
    return { ok: false, reason: err.message };
  }
}

// /api/data, con error si el servidor no lo aceptó
async function pedirDatos(cuerpo, opts = {}) {
  const { getCsrfToken } = await import("./supabase");
  const headers = { "Content-Type": "application/json" };
  const csrf = getCsrfToken();
  if (csrf) headers["x-csrf-token"] = csrf;
  const res = await fetch("/api/data", { method: "POST", headers, body: JSON.stringify(cuerpo), ...opts });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Error ${res.status}`);
  return json.data || [];
}

const filaDe = (legajo, token) => `push_tokens?legajo=eq.${legajo}&token=eq.${encodeURIComponent(token)}`;

async function guardarToken(legajo, token) {
  const existe = await pedirDatos({ method: "GET", path: filaDe(legajo, token) });
  if (existe.length > 0) {
    await pedirDatos({ method: "PATCH", path: filaDe(legajo, token), body: { updated_at: new Date().toISOString() } });
  } else {
    await pedirDatos({ method: "POST", path: "push_tokens", body: { legajo, token } });
  }
  try {
    localStorage.setItem(CLAVE_TOKEN_PUSH, JSON.stringify({ legajo, token, dia: new Date().toISOString().slice(0, 10) }));
  } catch { /* sin almacenamiento */ }
}

/**
 * Al cerrar sesión: los avisos de esta persona dejan de llegar a este celular
 * (puede ser compartido). Va antes de /api/logout, que corta la sesión.
 */
export async function olvidarTokenPush() {
  const previo = leerAnotado();
  if (!previo?.token) return;
  try { localStorage.removeItem(CLAVE_TOKEN_PUSH); } catch { /* sin almacenamiento */ }
  try {
    await pedirDatos({ method: "DELETE", path: filaDe(previo.legajo, previo.token) }, { signal: AbortSignal.timeout(3000) });
  } catch (err) {
    console.error("[Push] No se pudo borrar el token:", err);
  }
}

export async function onForegroundMessage(callback) {
  try {
    const msg = await getMessaging();
    if (!msg) return;
    const { onMessage } = await import("firebase/messaging");
    onMessage(msg, (payload) => callback(payload));
  } catch (err) {
    console.error("[Push] Error en foreground listener:", err);
  }
}

export async function sendPushToLegajo(legajo, title, body, data = {}) {
  try {
    const { getCsrfToken } = await import("./supabase");
    const hdrs = { "Content-Type": "application/json" };
    const csrf = getCsrfToken();
    if (csrf) hdrs["x-csrf-token"] = csrf;
    const res = await fetch("/api/send-push", {
      method: "POST",
      headers: hdrs,
      body: JSON.stringify({ legajo, title, body, data }),
    });
    return await res.json();
  } catch (err) {
    console.error("[Push] Error enviando:", err);
    return { ok: false, error: err.message };
  }
}

export async function sendPushToRole(rol, title, body, data = {}) {
  try {
    const { getCsrfToken } = await import("./supabase");
    const hdrs = { "Content-Type": "application/json" };
    const csrf = getCsrfToken();
    if (csrf) hdrs["x-csrf-token"] = csrf;
    const res = await fetch("/api/send-push", {
      method: "POST",
      headers: hdrs,
      body: JSON.stringify({ rol, title, body, data }),
    });
    return await res.json();
  } catch (err) {
    console.error("[Push] Error enviando a rol:", err);
    return { ok: false, error: err.message };
  }
}

export function isPushSupported() {
  return (
    typeof window !== "undefined" &&
    "Notification" in window &&
    "serviceWorker" in navigator &&
    "PushManager" in window
  );
}

export function getPushPermissionStatus() {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}
