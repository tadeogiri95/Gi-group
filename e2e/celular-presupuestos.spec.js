// e2e/celular-presupuestos.spec.js — 🧮 Presupuestero, parte 1 (Tadeo,
// 10/12): una persona del área Diseño (operaria) arma un presupuesto desde
// el celular: nuevo con el número que sigue, un ítem, un artículo del MRP con
// su último precio, la cantidad con coma, el total y Guardar.
// Con CAPTURAS=<carpeta> deja las fotos de cada paso.
import { test, expect } from "@playwright/test";
import { CELULAR, entrar, persona, preparar, sinCorrerseALoAncho } from "./helpers/celular.js";

test.use(CELULAR);

const ARQUITECTA = persona({ id: "44444444-4444-4444-4444-444444444444", legajo: 31, nombre: "Laura Diseño", apodo: "Laura", area: "diseño" });
const foto = async (page, nombre) => {
  if (!process.env.CAPTURAS) return;
  // Sin el cartelito de Next en modo desarrollo
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await page.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png` });
};

test("área Diseño: nuevo presupuesto → ítem → artículo con su último precio → guardar", async ({ page }) => {
  const guardado = { id: 7, codigo: "P-2026-226", anio: 2026, numero: 226, version: 0, cliente: "Aguilar Cecilia", fecha: "2026-12-10", estado: "borrador", items: [], total: 0 };
  const { enviados } = await preparar(page, {
    usuario: ARQUITECTA,
    tablas: { empleados: [ARQUITECTA] },
    rutas: {
      presupuestos: (b, url) => {
        if (url.searchParams.get("articulos")) {
          return { ok: true, articulos: [
            { sku: "1.1", nombre: "MELAMINA SOBRE MDF 18MM-Egger-ROBLE KENDAL NATURAL-4,7M2", familia: "PLACAS", unidad: "UN", activo: true, ultimo: { precio: 113049.76, fecha: "2026-11-20" } },
            { sku: "2.1", nombre: "CANTO ABS 22/045 LISO SIN COLA-Rehau-BLANCO-1 MT", familia: "CANTOS", unidad: "MT", activo: true, ultimo: { precio: 263.19, fecha: "2026-11-18" } },
            { sku: "3.1", nombre: "BISAGRA 35 CODO 0 CIERRE SUAVE-S/Marca-S/COLOR-1 PZ", familia: "HERRAJES", unidad: "UN", activo: true, ultimo: { precio: 1372, fecha: "2026-10-02" } },
          ] };
        }
        if (url.searchParams.get("id")) return { ok: true, presupuesto: guardado };
        if (b.numero) return { ok: true, presupuesto: { ...guardado, cliente: b.cliente } };
        if (b.items) { Object.assign(guardado, b); return { ok: true, presupuesto: guardado }; }
        return { ok: true, presupuestos: [{ id: 3, codigo: "P-2026-225", cliente: "Gastaudo Fernando", fecha: "2026-11-27", estado: "enviado", total: 9876543.21 }], siguiente: { anio: 2026, numero: 226 } };
      },
    },
  });
  await entrar(page, ARQUITECTA);

  await page.getByRole("button", { name: /Presupuestos/ }).click();
  const pantalla = page.getByRole("dialog", { name: "Presupuestos" });
  await expect(pantalla.getByText("P-2026-225 · Gastaudo Fernando")).toBeVisible();
  await foto(page, "cel-1-lista");

  await pantalla.getByRole("button", { name: /Nuevo presupuesto/ }).click();
  await expect(page.getByText(/P-\d{4}-226/)).toBeVisible();
  await page.getByPlaceholder("Nombre del cliente").fill("Aguilar Cecilia");
  await foto(page, "cel-2-nuevo");
  await page.getByRole("button", { name: "Crear presupuesto" }).click();

  await expect(pantalla.getByRole("heading", { name: "P-2026-226" })).toBeVisible();
  await pantalla.getByRole("button", { name: "＋ Nuevo ítem" }).click();
  await page.getByPlaceholder("Cocina, Vestidor suite, Lavadero…").fill("Cocina");
  await page.getByRole("button", { name: "Agregar ítem" }).click();

  const buscar = pantalla.getByLabel("Buscar artículo para agregar");
  await buscar.fill("roble kendal");
  await pantalla.getByRole("button", { name: /MELAMINA SOBRE MDF 18MM-Egger-ROBLE/ }).click();
  await buscar.fill("bisagra");
  await pantalla.getByRole("button", { name: /BISAGRA 35 CODO 0/ }).click();
  await buscar.fill("canto blanco");
  await pantalla.getByRole("button", { name: /CANTO ABS 22\/045/ }).click();
  await pantalla.getByLabel(/Cantidad de MELAMINA/).fill("1,5");
  await pantalla.getByLabel(/Cantidad de BISAGRA/).fill("14");
  await pantalla.getByLabel(/Cantidad de CANTO/).fill("12");
  await pantalla.getByLabel(/Precio unitario de BISAGRA/).fill("1400");
  await expect(pantalla.getByText("precio cambiado")).toBeVisible();
  // 1,5 × 113.049,76 + 14 × 1.400 + 12 × 263,19 = 169.574,64 + 19.600 + 3.158,28
  await expect(pantalla.getByText("$ 192.332,92").first()).toBeVisible();
  await sinCorrerseALoAncho(page);
  await foto(page, "cel-3-computo");

  await pantalla.getByRole("button", { name: "Guardar" }).click();
  await expect(pantalla.getByRole("button", { name: "Guardado ✓" })).toBeVisible();
  const patch = enviados.find((e) => e.ruta === "presupuestos" && e.body.items);
  expect(patch.body.items[0].nombre).toBe("Cocina");
  expect(patch.body.items[0].materiales.map((r) => [r.sku, r.cantidad, r.precio])).toEqual([["1.1", 1.5, 113049.76], ["3.1", 14, 1400], ["2.1", 12, 263.19]]);
  await pantalla.evaluate((el) => el.querySelector(".overflow-y-auto")?.scrollTo(0, 0));
  await foto(page, "cel-4-guardado");
});
