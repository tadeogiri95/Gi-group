// tests/proveedor-libro-juntar.test.js — 05/12 (Tadeo: Nestor Jara quedó
// repetido): la cuenta que vino del libro solo con el nombre se junta con el
// proveedor de la lista que tiene ese nombre.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nombresParaJuntar, opsDeNombre, saldosProveedores } from "../app/lib/finanzasProveedores.js";

const PROV = "02.01.02.001.001";
const CP = new Set([PROV]);
const PROVEEDORES = [{ id: 40, nombre: "Nestor Jara", activo: true }, { id: 41, nombre: "EGGER ARGENTINA", activo: true }];
const OPS = [
  { id: 1, fecha: "2026-10-01", entidad: "NESTOR JARA", total_ars: 1000, cuenta_debe: "05.01", cuenta_haber: PROV },
  { id: 2, fecha: "2026-10-05", entidad: "Néstor Jara", total_ars: 300, cuenta_debe: PROV, cuenta_haber: "01.01" },
  { id: 3, fecha: "2026-12-04", proveedor_id: 40, total_ars: 500, cuenta_debe: PROV, cuenta_haber: "01.01.03.001.001" },
  { id: 4, fecha: "2026-10-01", entidad: "OTRO SIN LISTA", total_ars: 50, cuenta_debe: "05.01", cuenta_haber: PROV },
  { id: 5, fecha: "2026-10-01", entidad: "NESTOR JARA", total_ars: 9, cuenta_debe: "05.01", cuenta_haber: "01.01" },
];

test("nombresParaJuntar — la cuenta del libro con el mismo nombre que un proveedor de la lista", () => {
  const r = nombresParaJuntar(OPS, CP, PROVEEDORES);
  assert.equal(r.length, 1);
  assert.equal(r[0].clave, "eNESTORJARA");
  assert.equal(r[0].proveedor_id, 40);
  assert.equal(r[0].cantidad, 2, "solo lo que toca Proveedores");
});

test("opsDeNombre — los movimientos a pasar; después queda una sola cuenta con el saldo de todo", () => {
  const ids = opsDeNombre(OPS, "eNESTORJARA", CP);
  assert.deepEqual(ids, [1, 2]);
  assert.deepEqual(opsDeNombre(OPS, "p40", CP), []);
  const juntas = OPS.map((o) => (ids.includes(o.id) ? { ...o, proveedor_id: 40 } : o));
  const s = saldosProveedores(juntas, CP, PROVEEDORES).filter((x) => /NESTOR|Nestor/i.test(x.nombre));
  assert.equal(s.length, 1);
  assert.equal(s[0].deuda, 200);
});
