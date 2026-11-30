// e2e/celular-operario.spec.js — M2 (auditoría 28/11): el día del operario
// en el celular, de punta a punta: entra, ficha, retira material del stock
// y avisa una falla de una máquina.
import { test, expect } from "@playwright/test";
import { CELULAR, entrar, persona, preparar, sinCorrerseALoAncho } from "./helpers/celular.js";

test.use(CELULAR);

const OPERARIO = persona();
const ARTICULOS = [
  { sku: "3.30", nombre: "TORNILLO 4X40", unidad: "UN", division: "herrajes", familia: "tornillos", semaforo: "verde", disponible: 500, stock: 500, activo: true },
  { sku: "1.10", nombre: "MELAMINA BLANCA 18MM", unidad: "UN", division: "placas", familia: "melamina", semaforo: "verde", disponible: 40, stock: 40, activo: true },
];
const MAQUINAS = [{ id: 9, codigo: "SEC-1", nombre: "Seccionadora", tipo: "seccionadora", estado: "operativa", ubicacion: "Planta" }];

test("operario: entra → ficha → retira material → avisa una falla", async ({ page }) => {
  const { enviados } = await preparar(page, {
    usuario: OPERARIO,
    tablas: { articulos_stock: ARTICULOS, maquinas: MAQUINAS, empleados: [OPERARIO] },
    rutas: {
      fichar: () => ({ ok: true, hora: "08:05", tardanza: { estado: "puntual", minutos: 0 } }),
      "stock/movimientos": (b) => ({ ok: true, movimiento: { id: 1, tipo: b.tipo, sku: b.sku, nombre: "TORNILLO 4X40", unidad: "UN", cantidad: b.cantidad, ot: b.ot, created_at: new Date().toISOString() } }),
      maquinaria: () => ({ ok: true, falla: { id: 5 } }),
    },
  });
  await entrar(page, OPERARIO);
  await sinCorrerseALoAncho(page);

  // ─── Fichar ───
  await page.getByRole("button", { name: /Fichar entrada/ }).click();
  await page.getByRole("dialog", { name: "Confirmar: Fichar entrada" }).getByRole("button", { name: "Confirmar" }).click();
  await expect(page.getByText(/Entrada fichada a las 08:05/)).toBeVisible({ timeout: 20_000 });

  // ─── Retirar material ───
  await page.getByRole("button", { name: /Retirar material/ }).click();
  const retiro = page.getByRole("dialog", { name: "Retirar material" });
  await retiro.getByLabel("Buscar artículo").fill("tornillo");
  await retiro.getByRole("button", { name: /TORNILLO 4X40/ }).click();
  await page.getByRole("button", { name: /Sin OT/ }).first().click();
  // 30/11 (A2): sin OT hay que decir por qué
  await page.getByRole("button", { name: "Uso general del taller" }).click();
  await page.getByLabel(/^Cantidad/).fill("12");
  await page.getByRole("button", { name: "Registrar retiro" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Registrado" })).toBeVisible();
  expect(enviados.find((e) => e.ruta === "stock/movimientos").body).toMatchObject({ accion: "registrar", tipo: "consumo", sku: "3.30", cantidad: 12, motivo_sin_ot: "Uso general del taller" });
  await sinCorrerseALoAncho(page);
  await retiro.getByRole("button", { name: "Listo" }).click();

  // ─── Avisar una falla ───
  await page.getByRole("button", { name: /Avisar una falla/ }).click();
  await page.getByRole("button", { name: /SEC-1 · Seccionadora/ }).click();
  await page.getByLabel("Qué le pasa").fill("Hace un ruido fuerte al arrancar");
  await page.getByRole("button", { name: /Sí, no se puede usar/ }).click();
  await page.getByRole("button", { name: "Avisar", exact: true }).click();
  await expect(page.getByText("Listo, avisaste")).toBeVisible();
  await expect.poll(() => enviados.some((e) => e.ruta === "maquinaria")).toBe(true);
  expect(enviados.find((e) => e.ruta === "maquinaria").body).toMatchObject({ accion: "falla_crear", maquina_id: 9, descripcion: "Hace un ruido fuerte al arrancar", parada: true });
});
