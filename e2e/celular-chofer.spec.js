// e2e/celular-chofer.spec.js — M2 (auditoría 28/11): el viaje del chofer en
// el celular, de punta a punta: abre su viaje de hoy, sale, cumple la parada
// con foto y sin firma, y termina el viaje.
import { test, expect } from "@playwright/test";
import { CELULAR, entrar, persona, preparar, sinCorrerseALoAncho } from "./helpers/celular.js";

test.use(CELULAR);

const CHOFER = persona({ id: "33333333-3333-3333-3333-333333333333", legajo: 21, nombre: "Beto Chofer", apodo: "Beto" });
const hoy = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
// Una foto de 1×1 para la parada
const FOTO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");

test("chofer: abre su viaje → sale → cumple la parada → termina", async ({ page }) => {
  const viaje = { id: 70, numero: 12, tipo: "distribucion", fecha: hoy(), hora: "09:00", estado: "planificado", chofer_id: CHOFER.id, vuelve: false };
  const parada = { id: 700, viaje_id: 70, orden: 1, nombre: "Obra Hotel Norte", accion: "entregar", estado: "pendiente", ots: [] };
  const { enviados } = await preparar(page, {
    usuario: CHOFER,
    tablas: { empleados: [CHOFER], logistica_viajes: () => [viaje], logistica_paradas: () => [parada] },
    rutas: {
      upload: () => ({ url: "https://example.com/foto-parada.jpg" }),
      logistica: (b) => {
        if (b.accion === "viaje_salir") viaje.estado = "en_camino";
        if (b.accion === "viaje_terminar") viaje.estado = "terminado";
        if (b.accion === "parada_cumplir") Object.assign(parada, { estado: b.estado, fotos: b.fotos, sin_firma: b.sin_firma });
        return { ok: true, parada };
      },
    },
  });
  await entrar(page, CHOFER);

  await page.getByRole("button", { name: /Mis viajes/ }).click();
  const pantalla = page.getByRole("dialog", { name: "Mis viajes" });
  await pantalla.getByRole("button", { name: "Abrir viaje 12" }).click();
  await sinCorrerseALoAncho(page);

  // ─── Salir ───
  await pantalla.getByRole("button", { name: "🚚 Salir" }).click();
  await expect(pantalla.getByRole("button", { name: "🏁 Terminar el viaje" })).toBeDisabled();

  // ─── La parada: entregado, con foto, sin nadie para firmar ───
  await pantalla.getByRole("button", { name: "Parada 1: Obra Hotel Norte" }).click();
  await pantalla.getByRole("button", { name: "✅ Entregué todo" }).click();
  await pantalla.getByLabel("Sacar foto").setInputFiles({ name: "parada.png", mimeType: "image/png", buffer: FOTO });
  await expect(pantalla.getByRole("button", { name: "Ver foto 1" })).toBeVisible();
  await pantalla.getByText("No hay nadie para firmar").click();
  await pantalla.getByRole("button", { name: "Guardar la parada" }).click();
  await expect.poll(() => enviados.some((e) => e.body.accion === "parada_cumplir")).toBe(true);
  expect(enviados.find((e) => e.body.accion === "parada_cumplir").body).toMatchObject({ id: 700, estado: "entregado", fotos: ["https://example.com/foto-parada.jpg"], sin_firma: true });

  // Cumplida, ofrece el remito para mandarlo a firmar después
  const remito = page.getByRole("dialog", { name: "Remito" });
  await expect(remito).toBeVisible();
  await remito.getByRole("button", { name: "Cerrar" }).click();

  // ─── Terminar ───
  await pantalla.getByRole("button", { name: "🏁 Terminar el viaje" }).click();
  await expect(pantalla.getByText("✅ Viaje terminado. ¡Gracias!")).toBeVisible();
  const pasos = enviados.map((e) => e.body.accion).filter((a) => ["viaje_salir", "parada_cumplir", "viaje_terminar"].includes(a));
  expect(pasos).toEqual(["viaje_salir", "parada_cumplir", "viaje_terminar"]);
  await sinCorrerseALoAncho(page);
});
