// e2e/celular-instalador.spec.js — M2 (auditoría 28/11): el instalador en el
// celular, de punta a punta: va a Instalaciones, elige la OT, tilda los
// módulos colocados, deja un pendiente, comentario y foto, y manda el reporte.
import { test, expect } from "@playwright/test";
import { CELULAR, EMPRESA, entrar, persona, preparar, sinCorrerseALoAncho } from "./helpers/celular.js";

test.use(CELULAR);

const INSTALADOR = persona({ id: "66666666-6666-6666-6666-666666666666", legajo: 41, nombre: "Dani Instalador", apodo: "Dani", es_instalador: true });
const FOTO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
const PROYECTOS = [{ id: 1, ot: "7495", cliente: "Hotel Norte", obra: "Habitaciones", proyecto: "Placares", descripcion: null, fecha_entrega: null, empresa_id: EMPRESA.id }];
const pieza = (id, modulo) => ({ id, modulo, nombre: `Pieza ${id}`, unidad: 1, de: 1 });
const ESTADO_OT = {
  proyecto: PROYECTOS[0],
  modulos: [
    { modulo: "M1 Placard", instalado: false, piezas: [pieza(1, "M1 Placard"), pieza(2, "M1 Placard")] },
    { modulo: "M2 Bajo mesada", instalado: false, piezas: [pieza(3, "M2 Bajo mesada")] },
  ],
  pendientes: [],
};

test("instalador: Instalaciones → elige la OT → módulos, pendiente, comentario y foto → manda el reporte", async ({ page }) => {
  const { enviados } = await preparar(page, {
    usuario: INSTALADOR,
    tablas: { empleados: [INSTALADOR], proyectos: PROYECTOS },
    rutas: {
      upload: () => ({ url: "https://example.com/foto-obra.jpg" }),
      "plan-instalacion": () => ({ dias: [] }),
      instalacion: (b, url) => (url.searchParams.get("ot") ? ESTADO_OT : b.ot ? { ok: true, porcentaje: 50 } : { reportes: [] }),
    },
  });
  await entrar(page, INSTALADOR);

  await page.getByRole("button", { name: "Instalaciones" }).click();
  await page.getByRole("button", { name: "📝 Generar reporte" }).click();
  await page.getByRole("button", { name: "Reportar la OT 7495" }).click();

  const reporte = page.getByRole("dialog", { name: "Reporte de la OT 7495" });
  await expect(reporte.getByText("0 de 2 módulos colocados")).toBeVisible();
  await reporte.getByRole("checkbox", { name: /M1 Placard/ }).check();
  await expect(reporte.getByText("1 de 2 módulos colocados")).toBeVisible();
  await reporte.getByLabel("Qué quedó pendiente").fill("Faltan las tiras de ajuste");
  await reporte.getByRole("button", { name: "+ Agregar pendiente" }).click();
  await reporte.getByPlaceholder("Cómo fue el día, qué hace falta").fill("Quedó el bajo mesada para mañana");
  await reporte.locator('input[type="file"]').setInputFiles({ name: "obra.png", mimeType: "image/png", buffer: FOTO });
  await expect(reporte.getByRole("button", { name: "Quitar foto 1" })).toBeVisible();
  await sinCorrerseALoAncho(page);
  await reporte.getByRole("button", { name: "Enviar reporte" }).click();

  await expect(page.getByText("Listo. La OT 7495 quedó en 50%.")).toBeVisible();
  expect(enviados.find((e) => e.ruta === "instalacion").body).toMatchObject({
    ot: "7495", modulos: ["M1 Placard"], comentario: "Quedó el bajo mesada para mañana", fotos: ["https://example.com/foto-obra.jpg"],
    pendientes: [{ descripcion: "Faltan las tiras de ajuste" }],
  });
});
