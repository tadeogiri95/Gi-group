// tests/rutas-piden-usuario.test.js — S9 (auditoría 24/12): prueba guardiana.
// Toda ruta de /api tiene que pedir quién es: un usuario de Gypi, el cron de
// Vercel, el superadmin o un kiosco. Las pocas que son públicas a propósito
// (entrar, registrarse, links que se mandan por WhatsApp, avisos de Mercado
// Pago) están en la lista de abajo con el porqué. Si alguien agrega una ruta
// nueva y se olvida de pedir usuario, esta prueba falla antes de llegar a la app.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const API = fileURLToPath(new URL("../app/api", import.meta.url));

function rutas(dir = API) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return rutas(p);
    return /^route\.(js|ts)$/.test(n) ? [relative(API, p).replace(/\\/g, "/").replace(/\/route\.(js|ts)$/, "")] : [];
  });
}

// Públicas a propósito → con qué se cuidan
const PUBLICAS = {
  "auth/google/start": "arranca el ingreso con Google (firma el pedido)",
  "auth/google/callback": "vuelta de Google; límite de intentos",
  "auth/google/exchange": "canjea el código de un solo uso de Google",
  "superadmin/auth": "ingreso del superadmin; límite de intentos",
  "superadmin/impersonate-exchange": "canjea un token firmado de un solo uso",
  "logout": "cierra la sesión del token que trae",
  "refresh-token": "renueva con el token de renovación firmado",
  "registro-empresa": "alta de empresa nueva; límite de intentos",
  "unirse": "alta de empleado con código; límite de intentos",
  "recuperar-password": "pedir el mail de recupero; límite por IP y por mail",
  "resetear-password": "token de recupero largo y de un solo uso",
  "verificar-email": "token de verificación largo y de un solo uso",
  "cuenta/reactivar": "reactivar una cuenta dada de baja; límite de intentos",
  "contacto": "formulario de la página; límite de intentos",
  "contacto-enterprise": "formulario de la página; límite de intentos",
  "op/resumen": "link de la orden de pago para el CFO (token); límite de intentos",
  "op/visto": "link de la orden de pago para el CFO (token); límite de intentos",
  "remito/firmar": "link del remito para el cliente (token); límite de intentos",
  "billing/webhook": "aviso de Mercado Pago; revisa la firma",
  "email/webhook": "aviso del servicio de mails; revisa la firma",
  "og": "la imagen de vista previa del link",
  "health": "estado general; el detalle solo con la clave del cron",
};

const USUARIO = /\b(validarToken|sesionDueno|sesionFinanzas|validarKiosco)\(/;
const CRON = /`Bearer \$\{process\.env\.CRON_SECRET\}`|`Bearer \$\{cronSecret\}`/;
const SUPERADMIN = /\bverifyAdminToken\(/;

const TODAS = rutas();

test("S9 — hay rutas para revisar", () => {
  assert.ok(TODAS.length > 150, `encontró ${TODAS.length}`);
});

for (const ruta of TODAS) {
  if (PUBLICAS[ruta]) continue;
  test(`S9 — /api/${ruta} pide quién es`, () => {
    const archivo = readdirSync(join(API, ruta)).find((n) => /^route\.(js|ts)$/.test(n));
    const src = readFileSync(join(API, ruta, archivo), "utf8");
    if (ruta.startsWith("cron/")) return assert.match(src, CRON, "un cron pide la clave del cron de Vercel");
    if (ruta.startsWith("superadmin/")) return assert.match(src, SUPERADMIN, "pide la sesión del superadmin");
    assert.match(src, USUARIO, "pide el usuario de Gypi (validarToken o sesionFinanzas). Si es pública a propósito, sumala a PUBLICAS con el porqué");
  });
}

test("S9 — la lista de públicas no tiene rutas que ya no existen", () => {
  const sobran = Object.keys(PUBLICAS).filter((r) => !TODAS.includes(r));
  assert.deepEqual(sobran, []);
});

test("S9 — las públicas que reciben datos de cualquiera tienen límite de intentos o firma", () => {
  const CUIDADO = /checkRateLimit|limiteExcedido|rateLimit|validarFirma|verifyToken|signOAuthState|verifyOAuth|codigo|token/i;
  // og y health no reciben datos: solo muestran
  for (const ruta of Object.keys(PUBLICAS).filter((r) => r !== "og" && r !== "health")) {
    const archivo = readdirSync(join(API, ruta)).find((n) => /^route\.(js|ts)$/.test(n));
    assert.match(readFileSync(join(API, ruta, archivo), "utf8"), CUIDADO, `/api/${ruta}`);
  }
});
