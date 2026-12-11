// e2e/celular-presupuestos.spec.js — 🧮 Presupuestero, parte 1 (Tadeo,
// 10/12): una persona del área Diseño (operaria) arma un presupuesto desde
// el celular: nuevo con el número que sigue, un ítem, un artículo del MRP con
// su último precio, la cantidad con coma, el total y Guardar. Parte 2: horas
// de mano de obra con el valor hora de la empresa, otro ítem y un servicio
// tercerizado con su rentabilidad, confirmar un precio y el total con IVA.
// Parte 3: pasarlo a Enviado, bajar el cómputo en Excel y PDF y armar la
// versión -1. Parte 4: dos mesadas como opciones y el resumen para el
// cliente en PDF ("P-2026-226-Aguilar Cecilia"). UX (10/12): el cliente se
// da de alta desde la agenda con sus datos y el editor va por pestañas.
// Con CAPTURAS=<carpeta> deja las fotos de cada paso.
import { test, expect } from "@playwright/test";
import { CELULAR, entrar, persona, preparar, sinCorrerseALoAncho } from "./helpers/celular.js";

test.use(CELULAR);

const ARQUITECTA = persona({ id: "44444444-4444-4444-4444-444444444444", legajo: 31, nombre: "Laura Diseño", apodo: "Laura", area: "diseño" });
const foto = async (page, nombre) => {
  if (!process.env.CAPTURAS) return;
  await page.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png` });
};

test("área Diseño: nuevo presupuesto → ítem → artículo con su último precio → guardar", async ({ page }) => {
  test.setTimeout(120_000);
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
          ], costo_hora: 26000 };
        }
        if (url.searchParams.get("clientes")) return { ok: true, clientes: [{ clave: "c5", cliente_id: 5, nombre: "Gastaudo Fernando", telefono: "351 444" }] };
        if (b.accion === "cliente") return { ok: true, nuevo: true, cliente: { clave: "c9", cliente_id: 9, nombre: b.datos.nombre, telefono: b.datos.telefono, cuit: null, email: null, direccion: b.datos.direccion, contacto: null, notas: null } };
        if (b.accion === "nueva_version") return { ok: true, presupuesto: { ...guardado, id: 8, codigo: "P-2026-226-1", version: 1, estado: "borrador" } };
        if (url.searchParams.get("id") === "8") return { ok: true, presupuesto: { ...guardado, id: 8, codigo: "P-2026-226-1", version: 1, estado: "borrador" } };
        if (b.accion === "confirmar_precio") return { ok: true, sku: b.sku, precio: b.precio, fecha: "2026-12-10" };
        if (url.searchParams.get("id")) return { ok: true, presupuesto: guardado, empresa: { nombre: "GI Amoblamientos", cuit: "30714467073" } };
        if (b.codigo) { Object.assign(guardado, { cliente: b.cliente, cliente_id: b.cliente_id }); return { ok: true, presupuesto: guardado }; }
        if (b.items) { Object.assign(guardado, b); return { ok: true, presupuesto: guardado }; }
        return { ok: true, presupuestos: [{ id: 3, codigo: "P-2026-225", cliente: "Gastaudo Fernando", fecha: "2026-11-27", estado: "enviado", total: 9876543.21 }], siguiente: { anio: 2026, numero: 226 } };
      },
    },
  });
  await entrar(page, ARQUITECTA);
  // El cartelito de Next en modo desarrollo queda abajo a la derecha y tapa los botones de las ventanas
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });

  await page.getByRole("button", { name: /Presupuestos/ }).click();
  const pantalla = page.getByRole("dialog", { name: "Presupuestos" });
  await expect(pantalla.getByText("P-2026-225 · Gastaudo Fernando")).toBeVisible();
  await foto(page, "cel-1-lista");

  await pantalla.getByRole("button", { name: /Nuevo presupuesto/ }).click();
  // El código viene sugerido (P-Año-N°-1) y se puede cambiar
  await expect(page.getByLabel(/Código \(sugerido/)).toHaveValue(/^P-\d{4}-226-1$/);
  // El cliente no está en la agenda: se da de alta ahí mismo con sus datos
  await page.getByLabel("Buscar cliente en la agenda").fill("Aguilar Cecilia");
  await page.getByRole("button", { name: "＋ Nuevo cliente «Aguilar Cecilia»" }).click();
  await page.getByLabel("Teléfono").fill("351 555 1234");
  await page.getByLabel("Dirección de la obra o del cliente").fill("Los Álamos 123, Córdoba");
  await foto(page, "cel-2-nuevo-cliente");
  await page.getByRole("button", { name: "Dar de alta y elegir" }).click();
  expect(enviados.find((e) => e.body.accion === "cliente").body.datos).toMatchObject({ nombre: "Aguilar Cecilia", telefono: "351 555 1234", direccion: "Los Álamos 123, Córdoba" });
  await expect(page.getByLabel("Cliente elegido")).toContainText("Tel 351 555 1234");
  await foto(page, "cel-2-nuevo");
  await page.getByRole("button", { name: "Crear presupuesto" }).click();
  expect(enviados.find((e) => e.body.codigo).body).toMatchObject({ codigo: expect.stringMatching(/^P-\d{4}-226-1$/), cliente: "Aguilar Cecilia", cliente_id: 9 });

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

  // ─── Parte 2: confirmar el precio nuevo de la bisagra ───
  await pantalla.getByRole("button", { name: "✓ Confirmar precio para el artículo" }).click();
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(pantalla.getByText("precio cambiado")).toHaveCount(0);
  expect(enviados.find((e) => e.body.accion === "confirmar_precio").body).toMatchObject({ presupuesto_id: 7, sku: "3.1", precio: 1400 });

  // Mano de obra: un solo valor hora, el de la empresa
  await pantalla.getByRole("tab", { name: /Mano de obra/ }).click();
  await pantalla.getByLabel("Horas de producción de Cocina").fill("10");
  await pantalla.getByLabel("Horas de instalación de Cocina").fill("4");
  await expect(pantalla.getByText("$ 260.000,00")).toBeVisible();
  // Otro ítem escrito a mano y un tercerizado, con el 35 % general
  await pantalla.getByRole("tab", { name: /Otros ítems/ }).click();
  await pantalla.getByLabel("Agregar a Otros ítems").fill("Mesada granito gris perla");
  await pantalla.getByRole("button", { name: /Agregar «Mesada granito gris perla» escrito a mano/ }).click();
  await pantalla.getByLabel("Cantidad de Mesada granito gris perla").fill("1");
  await pantalla.getByLabel("Precio unitario de Mesada granito gris perla").fill("1209510");
  await pantalla.getByRole("tab", { name: /Tercerizados/ }).click();
  await pantalla.getByLabel("Agregar a Servicios tercerizados").fill("Lustrado");
  await pantalla.getByRole("button", { name: "Agregar", exact: true }).click();
  await pantalla.getByLabel("Cantidad de Lustrado").fill("1");
  await pantalla.getByLabel("Precio unitario de Lustrado").fill("50000");
  // (192.332,92 + 364.000) × 1,8 + 1.209.510 × 1,35 + 50.000 × 1,35 = 2.701.737,76 + 21 % de IVA
  await pantalla.getByRole("tab", { name: /Cuentas/ }).click();
  await expect(pantalla.getByText("$ 2.701.737,76").first()).toBeVisible();
  await expect(pantalla.getByText("$ 3.269.102,69").first()).toBeVisible();
  await sinCorrerseALoAncho(page);
  await foto(page, "cel-5-cuentas");

  await pantalla.getByRole("button", { name: "Guardar" }).click();
  await expect(pantalla.getByRole("button", { name: "Guardado ✓" })).toBeVisible();
  const patch = enviados.find((e) => e.ruta === "presupuestos" && e.body.items);
  expect(patch.body.cliente_id).toBe(9);
  expect(patch.body.items[0].nombre).toBe("Cocina");
  expect(patch.body.items[0].materiales.map((r) => [r.sku, r.cantidad, r.precio])).toEqual([["1.1", 1.5, 113049.76], ["3.1", 14, 1400], ["2.1", 12, 263.19]]);
  expect(patch.body.items[0]).toMatchObject({ horas_produccion: 10, horas_instalacion: 4 });
  expect(patch.body.items[0].otros.map((r) => [r.nombre, r.precio])).toEqual([["Mesada granito gris perla", 1209510]]);
  expect(patch.body.items[0].tercerizados.map((r) => [r.nombre, r.precio])).toEqual([["Lustrado", 50000]]);
  expect(patch.body.ajustes).toEqual({ valor_hora: 26000, rentabilidad: 80, descuento: 0, iva: 21, rentabilidad_otros: 35, condiciones: expect.stringContaining("validez de 5 días"), contacto: "" });
  await pantalla.getByRole("tab", { name: "Total y PDF" }).click();
  await foto(page, "cel-6-total");

  // ─── Parte 3: estado, cómputo en Excel y PDF, versión nueva ───
  await pantalla.getByRole("tab", { name: "Cliente y valores" }).click();
  await expect(pantalla.getByLabel("Cliente elegido")).toContainText("Aguilar Cecilia");
  await pantalla.getByLabel("Estado").selectOption("enviado");
  await pantalla.getByRole("button", { name: "Guardar" }).click();
  await expect(pantalla.getByRole("button", { name: "Guardado ✓" })).toBeVisible();
  expect(enviados.filter((e) => e.ruta === "presupuestos" && e.body.items).at(-1).body.estado).toBe("enviado");
  await foto(page, "cel-4-datos");
  await pantalla.getByRole("tab", { name: "Total y PDF" }).click();
  await foto(page, "cel-7-exportar");
  const [excel] = await Promise.all([page.waitForEvent("download"), pantalla.getByRole("button", { name: "⬇ Cómputo Excel" }).click()]);
  expect(excel.suggestedFilename()).toBe("P-2026-226 - Aguilar Cecilia - Computo.xlsx");
  const [pdf] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), pantalla.getByRole("button", { name: "⬇ Cómputo PDF" }).click()]);
  expect(pdf.suggestedFilename()).toBe("P-2026-226 - Aguilar Cecilia - Computo.pdf");
  if (process.env.CAPTURAS) await pdf.saveAs(`${process.env.CAPTURAS}/computo-ejemplo.pdf`);

  // ─── Parte 4: dos mesadas alternativas y el resumen para el cliente ───
  await pantalla.getByRole("tab", { name: "Ítems" }).click();
  for (const [nombre, precio] of [["Mesada Op 01", "1209510"], ["Mesada Op 02", "1327146"]]) {
    await pantalla.getByRole("button", { name: "＋ Nuevo ítem" }).click();
    await page.getByPlaceholder("Cocina, Vestidor suite, Lavadero…").fill(nombre);
    await page.getByRole("button", { name: "Agregar ítem" }).click();
    await pantalla.getByLabel(`Opción de ${nombre}`).fill("Mesada");
    await pantalla.getByLabel(/^Detalle del ítem/).fill(`${nombre === "Mesada Op 01" ? "Granito Gris Perla" : "Granito Negro Boreal"} Leather. Frentes simples, e=20mm. Incluye apertura para bacha y anafe.`);
    await pantalla.getByRole("tab", { name: /Otros ítems/ }).click();
    await pantalla.getByLabel(`Agregar a Otros ítems`).fill(`Granito ${nombre}`);
    await pantalla.getByRole("button", { name: new RegExp(`Agregar «Granito ${nombre}» escrito a mano`) }).click();
    await pantalla.getByLabel(`Cantidad de Granito ${nombre}`).fill("1");
    await pantalla.getByLabel(`Precio unitario de Granito ${nombre}`).fill(precio);
  }
  // 1.209.510 × 1,35 × 1,21 = 1.975.734,59 → Op 1 suma eso; Op 2 = 1.327.146 × 1,35 × 1,21 = 2.167.889,99
  await pantalla.getByRole("tab", { name: "Total y PDF" }).click();
  await expect(pantalla.getByText("Total con Mesada Op 01")).toBeVisible();
  await expect(pantalla.getByText("$ 5.244.837,28").first()).toBeVisible();
  await expect(pantalla.getByText("Total con Mesada Op 02")).toBeVisible();
  await pantalla.getByLabel(/^Contacto/).fill("Tel: 351-153471822\nMail: gi.amoblamientos@ejemplo.com");
  await foto(page, "cel-8-resumen");
  const [resumen] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), pantalla.getByRole("button", { name: "⬇ P-2026-226-Aguilar Cecilia.pdf" }).click()]);
  expect(resumen.suggestedFilename()).toBe("P-2026-226-Aguilar Cecilia.pdf");
  if (process.env.CAPTURAS) await resumen.saveAs(`${process.env.CAPTURAS}/resumen-cliente-ejemplo.pdf`);
  await pantalla.getByRole("button", { name: "Guardar" }).click();
  await expect(pantalla.getByRole("button", { name: "Guardado ✓" })).toBeVisible();
  const conOpciones = enviados.filter((e) => e.ruta === "presupuestos" && e.body.items).at(-1).body;
  expect(conOpciones.items.map((it) => it.opcion)).toEqual(["", "Mesada", "Mesada"]);
  expect(conOpciones.ajustes.contacto).toContain("Tel: 351-153471822");

  await pantalla.getByRole("button", { name: "⧉ Nueva versión" }).click();
  await page.getByRole("button", { name: "Armar versión" }).click();
  await expect(pantalla.getByRole("heading", { name: "P-2026-226-1" })).toBeVisible();
  expect(enviados.find((e) => e.body.accion === "nueva_version").body).toEqual({ accion: "nueva_version", id: 7 });
});
