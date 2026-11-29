// e2e/celular-mantenimiento.spec.js — M2 (auditoría 28/11): el responsable
// de mantenimiento en el celular, de punta a punta: abre 🔧 Mi mantenimiento,
// hace el checklist de su vehículo y registra una tarea de su máquina.
import { test, expect } from "@playwright/test";
import { CELULAR, entrar, persona, preparar, sinCorrerseALoAncho } from "./helpers/celular.js";

test.use(CELULAR);

const MANT = persona({ id: "55555555-5555-5555-5555-555555555555", legajo: 31, nombre: "Ceci Mantenimiento", apodo: "Ceci", es_mantenimiento: true });
const VEHICULO = { id: 1, patente: "AB123CD", marca: "Ford", modelo: "Transit", activo: true, mant_responsable_id: MANT.id, mant_suplente_id: null, responsable_id: null };
const MAQUINA = { id: 9, codigo: "SEC-1", nombre: "Seccionadora", tipo: "seccionadora", estado: "operativa", activo: true, responsable_id: MANT.id, suplente_id: null, con_horometro: false };
const TAREA = { id: 40, maquina_id: 9, nombre: "Lubricar guías", activa: true, orden: 1, frecuencia_dias: 7, checklist: [{ id: "p1", nombre: "Guías limpias" }, { id: "p2", nombre: "Aceite puesto" }] };

test("mantenimiento: Mi mantenimiento → checklist del vehículo → tarea de la máquina", async ({ page }) => {
  const { enviados } = await preparar(page, {
    usuario: MANT,
    tablas: { empleados: [MANT], vehiculos: [VEHICULO], maquinas: [MAQUINA], maquina_tareas: [TAREA] },
    rutas: {
      flota: () => ({ ok: true }),
      maquinaria: () => ({ ok: true }),
    },
  });
  await entrar(page, MANT);

  await page.getByRole("button", { name: /Mi mantenimiento/ }).click();
  const mio = page.getByRole("dialog", { name: "🔧 Mi mantenimiento" });
  await expect(mio.getByRole("list", { name: "Lo que tenés a cargo" })).toContainText("AB123CD");
  await sinCorrerseALoAncho(page);

  // ─── Checklist del vehículo ───
  await mio.getByRole("button", { name: "Checklist de AB123CD" }).click();
  const chk = page.getByRole("dialog", { name: "Checklist · AB123CD" });
  await chk.getByLabel("Kilómetros").fill("85200");
  for (const boton of await chk.getByRole("button", { name: "✅ Todo bien" }).all()) await boton.click();
  await chk.getByRole("button", { name: "Guardar checklist" }).click();
  await expect(page.getByText("Checklist guardado")).toBeVisible();
  const checklist = enviados.find((e) => e.ruta === "flota").body;
  expect(checklist).toMatchObject({ accion: "checklist_crear", vehiculo_id: 1, km: 85200 });
  expect(checklist.items.length).toBeGreaterThan(0);
  expect(checklist.items.every((i) => i.estado === "bien")).toBe(true);
  await page.getByRole("button", { name: "Listo" }).click();

  // ─── Tarea de la máquina (vuelve a Mi mantenimiento) ───
  await mio.getByRole("button", { name: "SEC-1: Lubricar guías" }).click();
  await page.getByRole("button", { name: "✅ Todo bien" }).click();
  await page.getByRole("button", { name: /Guardar/ }).click();
  await expect(page.getByText("Tarea registrada")).toBeVisible();
  expect(enviados.find((e) => e.ruta === "maquinaria").body).toMatchObject({ accion: "registro_crear", tarea_id: 40 });
  await sinCorrerseALoAncho(page);
});
