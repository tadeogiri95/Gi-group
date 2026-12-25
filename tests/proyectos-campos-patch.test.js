// tests/proyectos-campos-patch.test.js — 10/12 (pedido de Tadeo): la casilla
// "Lleva IVA" de la OT se destildaba al volver a entrar. /api/data descartaba
// sin aviso los campos de `proyectos` que no estaban en CAMPOS_PERMITIDOS
// (schemas.ts). Acá se arma cada cambio como lo arma la pantalla y se
// comprueba que pase entero, y que validarPatch rechace valores raros.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { stripUnallowedFields } from "../app/lib/validate.ts";
import { CAMPOS_PERMITIDOS } from "../app/lib/schemas.ts";
import { cambioSemana } from "../app/lib/semanaEditable.js";
import { cuerpoTiempos } from "../app/lib/disenoTecnicaPlan.js";
import { cuerposConfirmar } from "../app/lib/planDisenoTecnica.js";

const pasa = (body) => assert.deepEqual(stripUnallowedFields(body, "proyectos", "PATCH"), body);
const s = { rol: "gerencial" };

test("Lleva IVA se guarda (Detalle OT y Cuenta por OT)", () => {
  pasa({ lleva_iva: true });
  pasa({ lleva_iva: false });
});

test("la SEMANA cambiada a mano se guarda entera", () => {
  const cambio = cambioSemana({ semana_planilla: 50 }, 51, { modo: "semana", hoy: "2026-12-10", ahora: "2026-12-10T17:00:00.000Z" });
  assert.ok("semana_objetivo" in cambio && "semana_app" in cambio);
  pasa(cambio);
});

test("Diseño y Técnica: clase, tiempos y plan confirmado se guardan", () => {
  pasa({ clase_complejidad: "B" });
  const { cuerpo } = cuerpoTiempos({ dias: "2", horas: "3,5" });
  assert.ok(cuerpo);
  pasa(cuerpo);
  const [c] = cuerposConfirmar([{ proyecto: { id: 7, arquitecta_tecnica: "e1" }, ot: "M-1", tecnica: { fin: "2026-12-20" } }]);
  pasa(c.cuerpo);
});

test("cada campo literal que la app manda en sb.patch de proyectos está permitido", () => {
  const permitidos = new Set(CAMPOS_PERMITIDOS.proyectos.PATCH);
  const dir = new URL("../app/components/", import.meta.url);
  const archivos = readdirSync(dir, { recursive: true }).filter((f) => /\.jsx?$/.test(f));
  const faltan = [];
  for (const f of archivos) {
    const src = readFileSync(new URL(f, dir), "utf8");
    for (const m of src.matchAll(/sb\.patch\(`proyectos\?[^`]*`,\s*\{([^}]*)\}/g)) {
      for (const k of m[1].matchAll(/([a-z_]+)\s*:/g)) if (!permitidos.has(k[1])) faltan.push(`${f}: ${k[1]}`);
    }
  }
  assert.deepEqual(faltan, []);
});

test("validarPatch rechaza valores raros de los campos nuevos", async () => {
  const { validarPatch } = await import("../app/lib/dataPolicy.js");
  assert.equal(validarPatch("proyectos", { lleva_iva: true }, s), null);
  assert.equal(validarPatch("proyectos", { lleva_iva: "si" }, s)?.status, 400);
  assert.equal(validarPatch("proyectos", { semana_objetivo: 51, fecha_objetivo: "2026-12-14", semana_app: 51, semana_app_at: "2026-12-10T17:00:00.000Z" }, s), null);
  assert.equal(validarPatch("proyectos", { semana_objetivo: null, fecha_objetivo: null, semana_app: null, semana_app_at: null }, s), null);
  assert.equal(validarPatch("proyectos", { semana_objetivo: 56, fecha_objetivo: "2027-01-24", semana_app: 56 }, s), null, "pasado diciembre sigue contando");
  assert.equal(validarPatch("proyectos", { semana_objetivo: 161 }, s)?.status, 400);
  assert.equal(validarPatch("proyectos", { semana_app: 1.5 }, s)?.status, 400);
  assert.equal(validarPatch("proyectos", { fecha_objetivo: "14/12/2026" }, s)?.status, 400);
  assert.equal(validarPatch("proyectos", { semana_app_at: "ayer" }, s)?.status, 400);
});
