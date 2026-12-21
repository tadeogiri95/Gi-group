// tests/organigrama-dibujo.test.jsx — El organigrama clásico (Tadeo, 21/12):
// cada puesto en la fila de su nivel (un operario que reporta directo a un
// supervisor no queda a la altura de un coordinador), los operarios sin hijos
// apilados, nada encimado, entra entero en la hoja, y se puede reordenar.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { organigrama } from "../app/lib/puestosTrabajo.js";
import { CAJA, dibujarOrganigrama, escalaPara } from "../app/lib/organigramaDibujo.js";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";
const { signAccessToken } = await import("../app/lib/jwt.ts");

const N = { ger: { id: "ger", nombre: "Gerencia", orden: 4 }, sup: { id: "sup", nombre: "Supervisión", orden: 3 }, coo: { id: "coo", nombre: "Coordinación", orden: 2 }, op: { id: "op", nombre: "Operativo", orden: 1 } };
const P = (id, nivel_id, reporta_a = null, extra = {}) => ({ id, nombre: id, nivel_id, reporta_a, ...extra });
const CAT = {
  areas: [], niveles: Object.values(N),
  puestos: [
    P("gop", "ger"), P("spm", "sup", "gop"), P("com", "sup", "gop"),
    P("cpm", "coo", "spm"), P("arm", "op", "cpm"),
    P("can", "op", "spm", { orden: 104 }), P("cnc", "op", "spm", { orden: 103 }), P("sec", "op", "spm", { orden: 100 }),
    P("cpp", "coo", "spm"), P("p1", "op", "cpp"), P("p2", "op", "cpp"), P("p3", "op", "cpp"), P("p4", "op", "cpp"), P("p5", "op", "cpp"),
  ],
};
const caja = (d, id) => d.cajas.find((c) => c.nodo.puesto.id === id);
const fila = (d, id) => caja(d, id).y;

test("cada puesto a la altura de su nivel, aunque reporte salteando niveles", () => {
  const d = dibujarOrganigrama(organigrama(CAT, []));
  assert.equal(fila(d, "gop"), 0);
  assert.equal(fila(d, "spm"), fila(d, "com"));
  assert.ok(fila(d, "cpm") > fila(d, "spm"));
  // Canteador reporta al supervisor pero es operativo: va en la fila de Armador, no en la de Coordinación
  assert.equal(fila(d, "sec"), fila(d, "arm"), "el primero de la pila arranca en la fila de los operativos");
  assert.ok(fila(d, "sec") > fila(d, "cpm"));
  assert.equal(d.cajas.length, CAT.puestos.length);
});

test("nada encimado; operarios apilados (de a dos columnas desde 4) y orden de hermanos", () => {
  const d = dibujarOrganigrama(organigrama(CAT, []));
  for (const a of d.cajas) for (const b of d.cajas) {
    if (a === b) continue;
    const separados = a.x + CAJA.w <= b.x || b.x + CAJA.w <= a.x || a.y + CAJA.h <= b.y || b.y + CAJA.h <= a.y;
    assert.ok(separados, `${a.nodo.puesto.id} y ${b.nodo.puesto.id} se enciman`);
  }
  // Los 3 operarios del supervisor van en una columna, en su orden (sec, cnc, can)
  assert.equal(caja(d, "sec").x, caja(d, "cnc").x);
  assert.ok(caja(d, "sec").y < caja(d, "cnc").y && caja(d, "cnc").y < caja(d, "can").y);
  // Los 5 de Puertas en dos columnas
  assert.equal(new Set(["p1", "p2", "p3", "p4", "p5"].map((id) => caja(d, id).x)).size, 2);
  // Todo dentro del dibujo
  for (const c of d.cajas) assert.ok(c.x >= 0 && c.x + CAJA.w <= d.ancho + 0.5 && c.y + CAJA.h <= d.alto + 0.5);
  // Entra en la hoja: nunca agranda
  assert.ok(escalaPara(d, 1040, 520) <= 1);
  assert.equal(escalaPara({ ancho: 100, alto: 100 }, 1040, 520), 1);
  // Al cambiar el orden, cambia de izquierda a derecha
  const cambiado = dibujarOrganigrama(organigrama({ ...CAT, puestos: CAT.puestos.map((p) => (p.id === "cpp" ? { ...p, orden: -1 } : p)) }, []));
  assert.ok(caja(cambiado, "cpp").x < caja(cambiado, "cpm").x);
  assert.ok(caja(d, "cpm").x < caja(d, "cpp").x);
});

const E = "11111111-1111-1111-1111-111111111111";
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", B = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
afterEach(() => { delete global.fetch; });

test("/api/puestos ordenar: guarda 10, 20… solo lo que cambió y rechaza puestos de otra empresa", async () => {
  const { POST } = await import("../app/api/puestos/route.js");
  const { token } = await signAccessToken({ empleadoId: "22222222-2222-2222-2222-222222222222", empresaId: E, legajo: 1, rol: "gerencial" });
  const parches = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u, o) => u.includes("/rest/v1/puestos_trabajo?id=eq.") && o?.method === "PATCH", respond: (u, o) => { parches.push([u, JSON.parse(o.body)]); return { status: 200, body: [{}] }; } },
    { match: (u) => u.includes("/rest/v1/puestos_trabajo?empresa_id"), respond: () => ({ status: 200, body: [{ id: A, nombre: "A", orden: 10 }, { id: B, nombre: "B", orden: 0 }] }) },
    { match: (u) => u.includes("/rest/v1/areas_trabajo") || u.includes("/rest/v1/niveles_puesto"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/"), respond: () => ({ status: 200, body: [] }) },
  ]);
  const pedir = (body) => POST(new Request("http://x/api/puestos", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) }));
  const r = await pedir({ accion: "ordenar", ids: [A, B] });
  const d = await r.json();
  assert.equal(r.status, 200, JSON.stringify(d));
  assert.equal(d.ordenados, 1);
  assert.equal(parches.length, 1);
  assert.match(parches[0][0], new RegExp(`id=eq.${B}&empresa_id=eq.${E}`));
  assert.equal(parches[0][1].orden, 20);
  assert.equal((await pedir({ accion: "ordenar", ids: [A, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9"] })).status, 400);
  assert.equal((await pedir({ accion: "ordenar", ids: [A, A] })).status, 400);
  assert.equal((await pedir({ accion: "ordenar", ids: [] })).status, 400);
});
