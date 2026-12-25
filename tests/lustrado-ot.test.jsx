// tests/lustrado-ot.test.jsx — 🎨 Lustrado tercerizado de una OT (Tadeo,
// 29/11; migración 221; app/lib/lustradoOt.js): lleva lustrado antes o
// después del armado, salió al lustrador, volvió; se ve en la lista, el
// Tablero y el detalle.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import {
  validarLustrado, validarCambioLustrado, estadoLustrado, lustradoPorOt, lustradosDe, diasEnLustrador,
  lustradoAtrasado, vuelveElDia, textoLustrado,
} from "../app/lib/lustradoOt.js";
import { autorizar, prepararBodyPost, validarPatch } from "../app/lib/dataPolicy.js";
import { estadoOtLista } from "../app/lib/otLista.js";
import { describirCambio, TABLAS_OT } from "../app/lib/historialOt.js";
import { MIGRACIONES } from "../app/lib/esquemaMigraciones.js";
import { CAMPOS_PERMITIDOS } from "../app/lib/schemas.ts";

const { default: LustradoOt } = await import("../app/components/LustradoOt.jsx");

const sinRed = async () => new Response(JSON.stringify({ data: [] }), { status: 200, headers: { "content-type": "application/json" } });
global.fetch = sinRed;
afterEach(() => { cleanup(); global.fetch = sinRed; });
const esperar = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); });

// Salió el lunes 23/11 a las 9 (Argentina), 7 días previstos
const AFUERA = { id: 3, ot: "7100", momento: "antes_armado", que: "Frentes", dias_previstos: 7, enviado_at: "2026-11-23T12:00:00Z", vuelto_at: null, created_at: "2026-11-20T12:00:00Z" };
const el = (d) => new Date(d);

test("validación de un lustrado nuevo y de sus cambios", () => {
  assert.equal(validarLustrado({ ot: "7100", momento: "antes_armado" }), null);
  assert.equal(validarLustrado({ ot: "7100" }), "Elegí si va antes o después del armado");
  assert.equal(validarLustrado({ ot: "", momento: "antes_armado" }), "Falta la OT");
  assert.equal(validarLustrado({ ot: "7100", momento: "despues_armado", dias_previstos: 0 }), "Los días que tarda van de 1 a 90");
  assert.equal(validarLustrado({ ot: "7100", momento: "despues_armado", enviado_at: "2026-11-23T12:00:00Z" }), "Un lustrado nuevo arranca sin salir");
  assert.equal(validarCambioLustrado({ enviado_at: "2026-11-23T12:00:00Z", enviado_nombre: "Tadeo" }), null);
  assert.equal(validarCambioLustrado({ enviado_at: null, enviado_nombre: null }), null, "deshacer la salida");
  assert.equal(validarCambioLustrado({ ot: "7200" }), "A un lustrado no se le puede cambiar eso");
  assert.equal(validarCambioLustrado({ vuelto_at: "ayer" }), "Fecha inválida");
  assert.equal(validarCambioLustrado({}), "Falta el cambio");
});

test("estados, días afuera, atraso y texto", () => {
  assert.equal(estadoLustrado({ momento: "antes_armado" }), "por_enviar");
  assert.equal(estadoLustrado(AFUERA), "en_lustrador");
  assert.equal(estadoLustrado({ ...AFUERA, vuelto_at: "2026-11-27T12:00:00Z" }), "volvio");
  assert.equal(estadoLustrado({ momento: "antes_armado", anulado_at: "2026-11-21T12:00:00Z" }), "anulado");
  assert.equal(diasEnLustrador(AFUERA, el("2026-11-26T12:00:00Z")), 3);
  assert.equal(diasEnLustrador({ ...AFUERA, vuelto_at: "2026-11-27T12:00:00Z" }, el("2026-12-20T12:00:00Z")), 4);
  assert.equal(vuelveElDia(AFUERA), "2026-11-30");
  assert.equal(lustradoAtrasado(AFUERA, el("2026-11-30T11:00:00Z")), false);
  assert.equal(lustradoAtrasado(AFUERA, el("2026-12-01T12:00:00Z")), true);
  assert.equal(textoLustrado(AFUERA, el("2026-11-26T12:00:00Z")), "🎨 En el lustrador · día 4 de 7");
  assert.equal(textoLustrado(AFUERA, el("2026-12-02T12:00:00Z")), "🎨 En el lustrador · atrasado (día 10, eran 7)");
  assert.equal(textoLustrado({ momento: "despues_armado" }), "🎨 Para mandar al lustrador (después del armado)");
  assert.equal(textoLustrado({ ...AFUERA, vuelto_at: "2026-11-27T12:00:00Z" }), "🎨 Volvió del lustrador el 27/11");
});

test("por OT: manda la tanda sin volver; las anuladas no cuentan", () => {
  const lista = [
    { id: 1, ot: "7100", momento: "antes_armado", enviado_at: "2026-11-01T12:00:00Z", vuelto_at: "2026-11-05T12:00:00Z", created_at: "2026-11-01T10:00:00Z" },
    AFUERA,
    { id: 4, ot: "7200", momento: "despues_armado", anulado_at: "2026-11-21T12:00:00Z", created_at: "2026-11-21T10:00:00Z" },
  ];
  const m = lustradoPorOt(lista);
  assert.equal(m.get("7100").id, 3);
  assert.equal(m.has("7200"), false);
  assert.deepEqual(lustradosDe(lista, "7100").map((l) => l.id), [3, 1]);
});

test("lista de OT — en el lustrador, atrasado y falta mandar", () => {
  const ot = { ot: "7100", estado: "activo" };
  assert.equal(estadoOtLista(ot, { porcentaje: 60, lustrado: { ...AFUERA, enviado_at: new Date().toISOString() } }).texto, "🎨 En el lustrador");
  const viejo = estadoOtLista(ot, { porcentaje: 60, lustrado: { ...AFUERA, enviado_at: "2026-01-01T12:00:00Z" } });
  assert.deepEqual(viejo, { texto: "🎨 Lustrador atrasado", tono: "red" });
  assert.equal(estadoOtLista(ot, { porcentaje: 100, lustrado: { momento: "despues_armado" } }).texto, "🎨 Falta mandar al lustrador");
  assert.equal(estadoOtLista(ot, { porcentaje: 100, lustrado: { ...AFUERA, vuelto_at: "2026-11-27T12:00:00Z" } }).texto, "Producción terminada");
  assert.equal(estadoOtLista(ot, { porcentaje: 60, pausa: { motivo: "falta_pago" }, lustrado: AFUERA }).texto, "⏸ En pausa");
});

test("permisos — gestión marca; todos ven; no se borra", () => {
  assert.equal(autorizar("lustrados_ot", "POST", { rol: "gerencial" }).ok, true);
  assert.equal(autorizar("lustrados_ot", "PATCH", { rol: "administrativo" }).ok, true);
  assert.equal(autorizar("lustrados_ot", "POST", { rol: "operativo" }).ok, false);
  assert.equal(autorizar("lustrados_ot", "GET", { rol: "operativo" }).ok, true);
  assert.equal(autorizar("lustrados_ot", "DELETE", { rol: "gerencial" }).ok, false);
  const r = prepararBodyPost("lustrados_ot", { ot: "7100", momento: "antes_armado", que: "  ", creado_por: "otro" }, { rol: "gerencial", empleado_id: "e-1" }, null);
  assert.equal(r.body.creado_por, "e-1");
  assert.equal(r.body.que, null);
  assert.equal(r.body.dias_previstos, 7);
  assert.equal(prepararBodyPost("lustrados_ot", { ot: "7100" }, { rol: "gerencial" }, null).status, 400);
  assert.equal(validarPatch("lustrados_ot", { ot: "7200" }, { rol: "gerencial" })?.status, 400);
  assert.ok(!validarPatch("lustrados_ot", { vuelto_at: "2026-11-27T12:00:00Z", vuelto_nombre: "Tadeo" }, { rol: "gerencial" }));
  assert.ok(CAMPOS_PERMITIDOS.lustrados_ot.POST.includes("momento"));
  assert.ok(CAMPOS_PERMITIDOS.lustrados_ot.PATCH.includes("vuelto_at"));
  const ruta = readFileSync(new URL("../app/api/data/route.js", import.meta.url), "utf8");
  assert.equal(ruta.match(/"lustrados_ot"/g).length, 2, "en TABLAS_PERMITIDAS y en TABLAS_CON_EMPRESA");
});

test("historial y migración 221", () => {
  assert.ok(TABLAS_OT.includes("lustrados_ot"));
  assert.equal(describirCambio({ tabla: "lustrados_ot", metodo: "POST", campos: { momento: "despues_armado", que: "Puertas" } }), "🎨 Marcó que lleva lustrado (después del armado) · Puertas");
  assert.equal(describirCambio({ tabla: "lustrados_ot", metodo: "PATCH", campos: { enviado_at: "x" } }), "🎨 Salió al lustrador");
  assert.equal(describirCambio({ tabla: "lustrados_ot", metodo: "PATCH", campos: { vuelto_at: "x" } }), "🎨 Volvió del lustrador");
  assert.ok(MIGRACIONES.some((m) => m.n === 221 && m.tablas.lustrados_ot));
  const sql = readFileSync(new URL("../supabase/migrations/221_lustrado_ot.sql", import.meta.url), "utf8");
  assert.match(sql, /do \$mig\$/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /grant select, insert, update on public\.lustrados_ot to authenticated/);
  assert.match(sql, /momento in \('antes_armado', 'despues_armado'\)/);
  assert.match(sql, /uq_lustrados_ot_abierto[\s\S]*where vuelto_at is null and anulado_at is null/);
});

test("Detalle OT — lleva lustrado, salió y volvió", async () => {
  const posts = [], patches = [];
  global.fetch = async (url, opts = {}) => {
    const { method, path, body } = JSON.parse(opts.body || "{}");
    if (method === "POST" && path === "lustrados_ot") { posts.push(body); return new Response(JSON.stringify({ data: [{ ...body, id: 9, created_at: "2026-11-29T15:00:00Z" }] }), { status: 200 }); }
    if (method === "PATCH") { patches.push({ path, body }); return new Response(JSON.stringify({ data: [] }), { status: 200 }); }
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  };
  let cambios = 0;
  render(<LustradoOt ot="7100" lustrados={[]} puedeEditar usuarioNombre="Tadeo" onCambio={() => cambios++} />);
  fireEvent.click(screen.getByRole("button", { name: "🎨 Lleva lustrado tercerizado" }));
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  assert.equal(screen.getByRole("alert").textContent, "Elegí si va antes o después del armado");
  fireEvent.click(screen.getByRole("radio", { name: "Antes del armado" }));
  fireEvent.change(screen.getByLabelText("¿Qué se lustra? (si querés)"), { target: { value: "Frentes" } });
  fireEvent.change(screen.getByLabelText("¿Cuántos días suele tardar el lustrador? (corridos)"), { target: { value: "5" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await esperar();
  assert.deepEqual(posts[0], { ot: "7100", momento: "antes_armado", que: "Frentes", dias_previstos: 5, creado_nombre: "Tadeo" });
  assert.match(screen.getByRole("region", { name: "Lustrado tercerizado" }).textContent, /Para mandar al lustrador \(antes del armado\)/);
  fireEvent.click(screen.getByRole("button", { name: "🚚 Salió al lustrador" }));
  await esperar();
  assert.equal(patches[0].path, "lustrados_ot?id=eq.9");
  assert.ok(patches[0].body.enviado_at);
  assert.equal(patches[0].body.enviado_nombre, "Tadeo");
  assert.match(screen.getByRole("region", { name: "Lustrado tercerizado" }).textContent, /En el lustrador · día 1 de 5/);
  fireEvent.click(screen.getByRole("button", { name: "✅ Volvió del lustrador" }));
  await esperar();
  assert.ok(patches[1].body.vuelto_at);
  assert.ok(screen.getByRole("button", { name: "🎨 Mandar otra tanda al lustrador" }));
  assert.match(screen.getByRole("region", { name: "Lustrado tercerizado" }).textContent, /en el lustrador \(antes del armado\) · Frentes/);
  assert.equal(cambios, 3);
});

test("Detalle OT — sin permiso solo se ve en qué está", () => {
  const { container, unmount } = render(<LustradoOt ot="7100" lustrados={[]} />);
  assert.equal(container.textContent, "", "sin lustrado y sin permiso, nada");
  unmount();
  render(<LustradoOt ot="7100" lustrados={[AFUERA]} />);
  assert.match(screen.getByRole("region", { name: "Lustrado tercerizado" }).textContent, /En el lustrador/);
  assert.ok(!screen.queryByRole("button"));
});

// ─── Parte 2: Gantt ───
import { tramoLustrado, esperarLustrado } from "../app/lib/lustradoOt.js";

test("Gantt — tramo del lustrado: estimado, afuera, atrasado y vuelto", () => {
  const fila = { procesos: [{ etapa: "mecanizado", hasta: "2026-12-02" }, { etapa: "armado", hasta: "2026-12-04" }] };
  assert.deepEqual(tramoLustrado({ momento: "antes_armado", dias_previstos: 5 }, fila, "2026-11-30"),
    { desde: "2026-12-02", hasta: "2026-12-07", estado: "por_enviar", estimado: true, atrasado: false });
  assert.equal(tramoLustrado({ momento: "despues_armado", dias_previstos: 5 }, fila, "2026-11-30").desde, "2026-12-04");
  assert.equal(tramoLustrado({ momento: "despues_armado" }, null, "2026-11-30").desde, "2026-11-30", "sin plan, desde hoy");
  assert.deepEqual(tramoLustrado(AFUERA, fila, "2026-11-26", el("2026-11-26T12:00:00Z")),
    { desde: "2026-11-23", hasta: "2026-11-30", estado: "en_lustrador", estimado: false, atrasado: false });
  const tarde = tramoLustrado(AFUERA, fila, "2026-12-03", el("2026-12-03T12:00:00Z"));
  assert.equal(tarde.atrasado, true);
  assert.equal(tarde.hasta, "2026-12-03", "atrasado: hasta hoy");
  assert.equal(tramoLustrado({ ...AFUERA, vuelto_at: "2026-11-27T12:00:00Z" }, fila, "2026-12-03").hasta, "2026-11-27");
  assert.equal(tramoLustrado({ ...AFUERA, enviado_at: null, anulado_at: "2026-11-21T12:00:00Z" }, fila, "2026-12-03"), null);
});

test("Instalación — espera que vuelva el lustrado", () => {
  const fin = new Map([["7100", { fin: "2026-11-27" }], ["7200", { fin: "2026-12-20" }]]);
  const producidas = new Set(["7300"]);
  const porOt = lustradoPorOt([
    AFUERA,
    { id: 5, ot: "7200", momento: "despues_armado", dias_previstos: 3, created_at: "2026-11-20T12:00:00Z" },
    { id: 6, ot: "7300", momento: "despues_armado", dias_previstos: 4, created_at: "2026-11-20T12:00:00Z" },
    { id: 7, ot: "7400", momento: "despues_armado", dias_previstos: 4, created_at: "2026-11-20T12:00:00Z" },
  ]);
  const filas = new Map([["7200", { procesos: [{ etapa: "armado", hasta: "2026-12-20" }] }]]);
  const esperan = esperarLustrado(fin, producidas, porOt, filas, "2026-11-26", el("2026-11-26T12:00:00Z"));
  assert.equal(fin.get("7100").fin, "2026-11-30", "vuelve el 30/11");
  assert.equal(fin.get("7200").fin, "2026-12-23", "sale cuando termina Armado y tarda 3 días");
  assert.equal(fin.get("7300").fin, "2026-11-30", "ya producida: espera desde hoy 4 días");
  assert.equal(producidas.has("7300"), false);
  assert.equal(fin.has("7400"), false, "sin producción en el plan no se toca");
  assert.deepEqual([...esperan].sort(), ["7100", "7200", "7300"]);
});

test("Gantt — renglón y aviso del lustrador", () => {
  const src = readFileSync(new URL("../app/components/GanttOt.jsx", import.meta.url), "utf8");
  const avisos = readFileSync(new URL("../app/components/GanttAvisos.jsx", import.meta.url), "utf8");
  assert.match(avisos, /aria-label="OT en el lustrador"/, "el aviso está en la barra de avisos (C1, 24/12)");
  assert.match(src, /data-lustrado=\{t\.estado\}/);
  assert.match(src, /lustrados=\{props\.lustrados\}/, "el Gantt de instalación también");
  const inst = readFileSync(new URL("../app/components/GanttInstalacion.jsx", import.meta.url), "utf8");
  assert.match(inst, /esperarLustrado\(finProduccion, producidas/);
});

// ─── Parte 3: Logística ───
import { pendientesLustrador, cambiosPorParada } from "../app/lib/lustradoOt.js";

test("Logística — para llevar y para traer; qué cambia al cumplir la parada", () => {
  const lista = [
    { id: 1, ot: "7100", momento: "antes_armado", created_at: "2026-11-20T12:00:00Z" },
    { id: 2, ot: "7200", momento: "despues_armado", enviado_at: "2026-11-21T12:00:00Z", created_at: "2026-11-20T12:00:00Z" },
    { id: 3, ot: "7300", momento: "despues_armado", created_at: "2026-11-20T12:00:00Z" },
  ];
  assert.deepEqual(pendientesLustrador(lista), { llevar: ["7100", "7300"], traer: ["7200"] });
  assert.deepEqual(pendientesLustrador(lista, new Set(["7100", "7200"])), { llevar: ["7100"], traer: ["7200"] }, "solo las abiertas");
  const ahora = "2026-11-29T15:00:00Z";
  assert.deepEqual(cambiosPorParada("entregar", lista, ["7100", "7200"], "Viaje N° 3", ahora), [{ id: 1, ot: "7100", cambio: { enviado_at: ahora, enviado_nombre: "Viaje N° 3" } }]);
  assert.deepEqual(cambiosPorParada("retirar", lista, ["7100", "7200"], "Viaje N° 3", ahora), [{ id: 2, ot: "7200", cambio: { vuelto_at: ahora, vuelto_nombre: "Viaje N° 3" } }]);
  assert.equal(cambiosPorParada("entregar_retirar", lista, ["7100", "7200"], null, ahora).length, 2);
  assert.deepEqual(cambiosPorParada("entregar", lista, ["9999"], null, ahora), [], "solo las OT de la parada");
});
