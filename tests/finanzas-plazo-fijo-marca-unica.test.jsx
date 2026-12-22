// tests/finanzas-plazo-fijo-marca-unica.test.jsx — 22/12 (T1, auditoría: un
// plazo fijo entraba por el libro, el extracto, la planilla y la orden de
// pago, y Gypi los unía solo por importe y fecha). Ahora el renglón del banco
// que dice "Operacion: <certificado>" va con ese paso de ese plazo fijo, y la
// base (migración 254, columna hecho) no deja guardar dos veces el mismo paso.
import "./helpers/domSetup.js";
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createFetchMock } from "./helpers/mockFetch.js";
import { claveHecho, emparejarExtracto, operacionDeMovimiento, plazoDelBanco } from "../app/lib/finanzasBanco.js";
import { operacionPlazo } from "../app/lib/finanzasPlazosFijos.js";
import { esHechoRepetido, faltaHecho, textoHechoRepetido } from "../app/lib/finanzasMotor.js";
import { MIGRACIONES } from "../app/lib/esquemaMigraciones.js";

before(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
const { registrarOperaciones } = await import("../app/lib/finanzasMotor.js");

const BCO = "01.01.01.003.002";
const PF = "01.01.01.006.001";
const INT = "04.01.02.002.001";
const CONST = "Constitucion de Plazo Fijo (Exento) Operacion: 17633910 - Circular: 037";
const VENC = "Vencimiento Plazo Fijo (Exento) Operacion: 17516140 - Circular: 037";

test("plazoDelBanco — lee el certificado y el paso del texto del Credicoop", () => {
  assert.deepEqual(plazoDelBanco(CONST, -20725075.97), { certificado: "17633910", paso: "c" });
  assert.deepEqual(plazoDelBanco(VENC, 1849420.56), { certificado: "17516140", paso: "r" });
  assert.deepEqual(plazoDelBanco("Intereses Plazo Fijo Operacion: 17516140", 56417.22), { certificado: "17516140", paso: "i" });
  // Sin número, o con el sentido al revés, no es un paso reconocible
  assert.equal(plazoDelBanco("ACREDITACION PLAZO FIJO", 1030000), null);
  assert.equal(plazoDelBanco(CONST, 100), null);
  assert.equal(plazoDelBanco("Transferencia Operacion: 12345678", -100), null);
  assert.equal(claveHecho("17633910", "c"), "pf17633910:c");
});

test("extracto — la constitución va con la de la planilla por el número, aunque la fecha esté lejos", () => {
  const planilla = { id: 1, fecha: "2026-11-18", tipo: "PLAZO FIJO", total: 20725075.97, total_ars: 20725075.97, cuenta_debe: PF, cuenta_haber: BCO, origen: "plazo_fijo", origen_id: "pf17633910:c", descripcion: "Constitución de plazo fijo · Operacion: 17633910" };
  const mov = [{ fecha: "2026-11-30", descripcion: CONST, importe: -20725075.97 }];
  // Fuera de la ventana de fechas no estaba en las operaciones, pero sí en toda la cuenta
  const { filas } = emparejarExtracto(mov, [], BCO, { todas: [planilla] });
  assert.equal(filas[0].op?.id, 1);
  assert.equal(filas[0].sospecha, null);
});

test("extracto — dos plazos fijos del mismo importe el mismo día van cada uno con el suyo", () => {
  const a = { id: 1, fecha: "2026-12-03", tipo: "PLAZO FIJO", total: 2461696.85, total_ars: 2461696.85, cuenta_debe: PF, cuenta_haber: BCO, origen: "plazo_fijo", origen_id: "pf17638767:c", descripcion: "Constitución · Operacion: 17638767" };
  const b = { ...a, id: 2, origen_id: "pf17638765:c", descripcion: "Constitución · Operacion: 17638765" };
  const mov = [
    { fecha: "2026-12-03", descripcion: "Constitucion de Plazo Fijo (Exento) Operacion: 17638765 - Circular: 037", importe: -2461696.85 },
    { fecha: "2026-12-03", descripcion: "Constitucion de Plazo Fijo (Exento) Operacion: 17638767 - Circular: 037", importe: -2461696.85 },
  ];
  const { filas } = emparejarExtracto(mov, [a, b], BCO, { todas: [a, b] });
  assert.deepEqual(filas.map((f) => f.op?.id), [2, 1]);
});

test("extracto — vencimiento con capital e interés en un renglón: el capital y el interés de la planilla", () => {
  const r = { id: 10, fecha: "2026-11-26", tipo: "PLAZO FIJO", total: 1793003.34, total_ars: 1793003.34, cuenta_debe: BCO, cuenta_haber: PF, origen: "plazo_fijo", origen_id: "pf17516140:r", descripcion: "Vencimiento de plazo fijo · Operacion: 17516140" };
  const i = { id: 11, fecha: "2026-11-26", tipo: "RENDIMIENTOS FINANCIEROS", total: 56417.22, total_ars: 56417.22, cuenta_debe: BCO, cuenta_haber: INT, origen: "plazo_fijo", origen_id: "pf17516140:i", descripcion: "Intereses del plazo fijo · Operacion: 17516140" };
  const { filas, sin_banco } = emparejarExtracto([{ fecha: "2026-11-27", descripcion: VENC, importe: 1849420.56 }], [r, i], BCO, { todas: [r, i] });
  assert.equal(filas[0].op?.id, 10);
  assert.deepEqual(filas[0].junto.map((o) => o.id), [11]);
  assert.equal(filas[0].ajuste_interes, null);
  assert.equal(sin_banco.length, 0);
  // El banco pagó otro interés: se avisa para dejarlo como dice el banco
  const otro = emparejarExtracto([{ fecha: "2026-11-27", descripcion: VENC, importe: 1850000 }], [r, i], BCO, { todas: [r, i] });
  assert.deepEqual(otro.filas[0].ajuste_interes, { id: 11, de: 56417.22, a: 56996.66 });
});

test("extracto — ese plazo fijo ya está con otro importe: no se carga ni se une con otra cosa por el importe", () => {
  const libro = { id: 5, fecha: "2026-11-30", tipo: "PLAZO FIJO", total: 20000000, total_ars: 20000000, cuenta_debe: PF, cuenta_haber: BCO, origen: "libro", descripcion: CONST };
  // Otra salida del mismo importe que el renglón, el mismo día: antes se unían por el importe
  const pago = { id: 6, fecha: "2026-11-30", tipo: "PAGO A PROVEEDORES", total: 20725075.97, total_ars: 20725075.97, cuenta_debe: "PROV", cuenta_haber: BCO, origen: "orden_pago", descripcion: "Orden de pago" };
  const { filas } = emparejarExtracto([{ fecha: "2026-11-30", descripcion: CONST, importe: -20725075.97 }], [libro, pago], BCO, { todas: [libro, pago] });
  assert.equal(filas[0].op, null);
  assert.equal(filas[0].sospecha?.motivo, "plazo");
  assert.equal(filas[0].sospecha?.parecida.id, 5);
});

test("extracto — el mismo renglón de un extracto anterior con otro importe lo reemplaza (manda el banco)", () => {
  const viejo = { id: 7, fecha: "2026-11-30", tipo: "PLAZO FIJO", total: 20000000, total_ars: 20000000, cuenta_debe: PF, cuenta_haber: BCO, origen: "banco", origen_id: "x:20261130:s2000000000:abc:1", descripcion: CONST };
  const { filas } = emparejarExtracto([{ fecha: "2026-11-30", descripcion: CONST, importe: -20725075.97 }], [viejo], BCO, { todas: [viejo] });
  assert.equal(filas[0].op, null);
  assert.equal(filas[0].reemplaza?.id, 7);
  assert.equal(filas[0].sospecha, null);
});

test("extracto — lo que no es de un plazo fijo sigue como antes (sin el número, por importe y fecha)", () => {
  const r = { id: 10, fecha: "2026-11-20", tipo: "PLAZO FIJO", total: 1000000, total_ars: 1000000, cuenta_debe: BCO, cuenta_haber: "PF", origen: "plazo_fijo", origen_id: "pf17546006:r" };
  const i = { id: 11, fecha: "2026-11-20", tipo: "RENDIMIENTOS FINANCIEROS", total: 30000, total_ars: 30000, cuenta_debe: BCO, cuenta_haber: "INT", origen: "plazo_fijo", origen_id: "pf17546006:i" };
  const { filas } = emparejarExtracto([{ fecha: "2026-11-20", descripcion: "ACREDITACION PLAZO FIJO", importe: 1030000 }], [r, i], BCO);
  assert.equal(filas[0].op.id, 10);
  assert.deepEqual(filas[0].junto.map((o) => o.id), [11]);
});

test("las operaciones llevan la marca del paso: la del extracto y la del registro de plazos fijos", () => {
  const op = operacionDeMovimiento({ fecha: "2026-11-30", descripcion: CONST, importe: -20725075.97, marca: "x:1", tipo: "PLAZO FIJO", contra: PF }, BCO);
  assert.equal(op.hecho, "pf17633910:c");
  const otra = operacionDeMovimiento({ fecha: "2026-11-30", descripcion: "Comision", importe: -600, marca: "x:2", tipo: "GASTOS", contra: "GB" }, BCO);
  assert.equal("hecho" in otra, false);
  const ctx = { banco: BCO, nombre_banco: "Credicoop", cuenta_pf: PF, tipo_c: "PLAZO FIJO", tipo_r: "PLAZO FIJO", tipo_i: "RENDIMIENTOS FINANCIEROS", cuenta_interes: INT };
  const p = { certificado: "17633910", depositado: 100, interes: 5, vencimiento: "2026-12-31" };
  assert.equal(operacionPlazo(p, "c", ctx, "2026-11-30").hecho, "pf17633910:c");
  assert.equal(operacionPlazo(p, "r", ctx).hecho, "pf17633910:r");
  assert.equal(operacionPlazo(p, "i", ctx).hecho, "pf17633910:i");
  assert.equal(operacionPlazo(p, "ij", ctx, null, 5).hecho, "pf17633910:ij");
});

/** Base de mentira con el índice único de la 254 (o sin la columna). */
function mockBase({ previas = [], sinColumna = false } = {}) {
  const filas = [...previas];
  const posts = [];
  global.fetch = createFetchMock([
    {
      match: (u) => u.includes("/rest/v1/fin_operaciones"),
      respond: (u, o) => {
        if (!o?.method || o.method === "GET") {
          const d = decodeURIComponent(u);
          if (d.includes("hecho=")) {
            if (sinColumna) return { status: 400, body: { code: "42703", message: "column fin_operaciones.hecho does not exist" } };
            const claves = [...d.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
            return { status: 200, body: filas.filter((f) => !f.anulada_at && claves.includes(f.hecho)) };
          }
          return { status: 200, body: [] };
        }
        const lista = [].concat(JSON.parse(o.body));
        posts.push(lista);
        if (sinColumna && lista.some((f) => "hecho" in f)) return { status: 400, body: { code: "PGRST204", message: "Could not find the 'hecho' column of 'fin_operaciones' in the schema cache" } };
        if (lista.some((f) => f.hecho && filas.some((x) => !x.anulada_at && x.hecho === f.hecho))) {
          return { status: 409, body: { code: "23505", message: "duplicate key value violates unique constraint \"fin_operaciones_hecho\" (hecho)" } };
        }
        const nuevas = lista.map((f) => ({ id: filas.length + 1, ...f }));
        filas.push(...nuevas);
        return { status: 201, body: nuevas };
      },
    },
  ]);
  return { filas, posts };
}

const sesion = { empresa_id: "11111111-1111-1111-1111-111111111111", empleado_id: "22222222-2222-2222-2222-222222222222" };
const constitucion = { fecha: "2026-11-30", tipo: "PLAZO FIJO", total: 100, total_ars: 100, cuenta_debe: PF, cuenta_haber: BCO, hecho: "pf17633910:c" };

test("motor — el mismo paso del mismo plazo fijo no se guarda dos veces (aviso claro)", async () => {
  const { filas } = mockBase({ previas: [{ id: 1, ...constitucion, origen: "banco" }] });
  const r = await registrarOperaciones(sesion, [{ ...constitucion, origen: "plazo_fijo" }], { avisar: false });
  assert.equal(r.respuesta?.status, 409);
  const d = await r.respuesta.json();
  assert.match(d.error, /constitución del plazo fijo 17633910/);
  assert.equal(filas.length, 1);
  // Si estaba anulado, sí se guarda
  const libre = mockBase({ previas: [{ id: 1, ...constitucion, anulada_at: "2026-12-01" }] });
  const ok = await registrarOperaciones(sesion, [constitucion], { avisar: false });
  assert.equal(ok.respuesta, undefined);
  assert.equal(libre.filas.length, 2);
});

test("motor — sin la migración 254 guarda igual, sin la marca", async () => {
  const { filas, posts } = mockBase({ sinColumna: true });
  const r = await registrarOperaciones(sesion, [constitucion], { avisar: false });
  assert.equal(r.respuesta, undefined);
  assert.equal(filas.length, 1);
  assert.equal("hecho" in filas[0], false);
  assert.equal(posts.length, 2);
});

test("motor — reconoce los errores de la columna hecho", () => {
  assert.ok(faltaHecho(new Error("{\"code\":\"PGRST204\",\"message\":\"Could not find the 'hecho' column\"}")));
  assert.ok(!faltaHecho(new Error("otra cosa")));
  assert.ok(esHechoRepetido(new Error("duplicate key value violates unique constraint \"fin_operaciones_hecho\" (hecho)")));
  assert.ok(!esHechoRepetido(new Error("duplicate key value violates unique constraint \"fin_operaciones_op_id\" (op_id)")));
  assert.match(textoHechoRepetido([{ hecho: "pf1234567:r" }]), /vencimiento del plazo fijo 1234567/);
});

test("migración 254 — columna, marca de lo ya cargado e índice único de lo vivo", () => {
  const sql = readFileSync(new URL("../supabase/migrations/254_hecho_plazo_fijo.sql", import.meta.url), "utf8");
  assert.match(sql, /do \$mig\$/);
  assert.match(sql, /add column if not exists hecho text/);
  assert.match(sql, /create unique index if not exists fin_operaciones_hecho/);
  assert.match(sql, /where hecho is not null and anulada_at is null/);
  assert.match(sql, /row_number\(\) over \(partition by c\.empresa_id, c\.hecho order by c\.id\)/);
  assert.deepEqual(MIGRACIONES.find((m) => m.n === 254)?.tablas, { fin_operaciones: ["hecho"] });
});
