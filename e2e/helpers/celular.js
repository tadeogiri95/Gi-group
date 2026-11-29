// e2e/helpers/celular.js — M2 de la auditoría del 28/11: lo común a los
// recorridos de punta a punta en el celular (operario, chofer, mantenimiento
// e instalador). Igual que smoke.spec.js: la app corre de verdad y las
// llamadas a /api/* se contestan con datos de prueba, sin Supabase real.
import { devices, expect } from "@playwright/test";

/** Un celular Android común: pantalla chica, dedo en vez de mouse. */
export const CELULAR = { ...devices["Pixel 7"], browserName: "chromium" };

export const EMPRESA = {
  id: "11111111-1111-1111-1111-111111111111",
  nombre: "Muebles Recorrido",
  nombre_corto: "Recorrido",
  slug: "recorrido-celular",
  color_primario: "#F97316",
  color_secundario: "#7C3AED",
  plan_activo: "pro",
  onboarding_completado: true,
};

/** Una persona de la planta (rol operativo) con lo que se le sume. */
export function persona(extra = {}) {
  return {
    id: "22222222-2222-2222-2222-222222222222",
    empresa_id: EMPRESA.id,
    legajo: 7,
    nombre: "Ana Recorrido",
    apodo: "Ana",
    rol: "empleado",
    diagrama: null,
    debe_cambiar_password: false,
    ...extra,
  };
}

/**
 * Contesta las llamadas de la app.
 * @param {import("@playwright/test").Page} page
 * @param {object} p
 * @param {object} p.usuario
 * @param {Record<string, any[] | ((path: string) => any[])>} [p.tablas]  Lo que devuelve /api/data por tabla.
 * @param {Record<string, (body: any, url: URL) => any>} [p.rutas]  Respuesta de cada pedido a /api/... (por ruta, sin /api/).
 * @returns {{ enviados: { ruta: string, body: any }[] }} Lo que la app mandó a guardar.
 */
export async function preparar(page, { usuario, tablas = {}, rutas = {} }) {
  const enviados = [];
  // Lo que la prueba no contesta no va al servidor: sin Supabase fallaría lento
  await page.route("**/api/**", (route) => route.fulfill({ status: 404, json: { error: "Sin datos en la prueba" } }));
  await page.route("**/api/empresa**", (route) => route.fulfill({ json: EMPRESA }));
  await page.route("**/api/config-empresa**", (route) => route.fulfill({ json: { divisiones: [], etapas: [] } }));
  await page.route("**/api/login-empresa", (route) => route.fulfill({
    json: { usuario, expires_in: 1800 },
    headers: { "set-cookie": "gypi_token=fake-jwt-para-e2e; Path=/; HttpOnly" },
  }));
  await page.route("**/api/data", async (route) => {
    const body = JSON.parse(route.request().postData() || "{}");
    const path = body.path || "";
    const tabla = path.split("?")[0];
    if (body.method && body.method !== "GET") {
      enviados.push({ ruta: "data", body });
      await route.fulfill({ json: { ok: true, data: [{}] } });
      return;
    }
    const t = tablas[tabla];
    const data = typeof t === "function" ? t(path) : t ?? [];
    await route.fulfill({ json: { ok: true, data, nextCursor: null } });
  });
  for (const [ruta, responder] of Object.entries(rutas)) {
    // "instalacion" contesta también /api/instalacion?ot=… (la consulta va en la URL)
    await page.route((url) => url.pathname === `/api/${ruta}`, async (route) => {
      const pedido = route.request();
      const body = JSON.parse(pedido.postData() || "{}");
      if (pedido.method() !== "GET") enviados.push({ ruta, body });
      const r = responder(body, new URL(pedido.url()));
      await route.fulfill(r && r.status ? r : { json: r });
    });
  }
  return { enviados };
}

/** Entra con legajo y contraseña y espera el Inicio. */
export async function entrar(page, usuario) {
  await page.goto(`/${EMPRESA.slug}`);
  await page.getByPlaceholder("Legajo o email").fill(String(usuario.legajo));
  await page.getByPlaceholder("Contraseña").fill("Segura123");
  await page.getByText("Ingresar", { exact: true }).click();
  await expect(page.getByText(`Hola, ${usuario.apodo}`)).toBeVisible({ timeout: 15_000 });
}

/** En el celular nada se sale de la pantalla a lo ancho. */
export async function sinCorrerseALoAncho(page) {
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(ancho, "la página no se corre de costado").toBeLessThanOrEqual(1);
}
