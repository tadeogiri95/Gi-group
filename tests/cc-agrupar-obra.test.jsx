// tests/cc-agrupar-obra.test.jsx — Cuenta corriente de clientes (01/12, sin
// migración): las OT entregadas agrupadas por obra con el subtotal de cada
// obra, en la pantalla y en el PDF. Datos de mentira.
import "./helpers/domSetup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { agruparPorObra, SIN_OBRA } from "../app/lib/finanzasOtClientes.js";
import { estadoCliente, htmlEstadoCuenta } from "../app/lib/finanzasEstadoCuenta.js";

test("agrupar por obra — subtotal por obra, mismo nombre aunque cambien mayúsculas o espacios, sin obra al final", () => {
  const g = agruparPorObra([
    { ot: "1", obra: "", valor: 50, cobrado: 0, saldo: 50 },
    { ot: "2", obra: "Casa Lago", valor: 100, cobrado: 40, saldo: 60 },
    { ot: "3", obra: "Edificio Centro", valor: 300, cobrado: 300, saldo: 0 },
    { ot: "4", obra: "casa  lago ", valor: 200, cobrado: 0, saldo: 200 },
  ]);
  assert.deepEqual(g.map((x) => [x.obra, x.n, x.valor, x.cobrado, x.saldo, x.ots.map((o) => o.ot)]), [
    ["Casa Lago", 2, 300, 40, 260, ["2", "4"]],
    ["Edificio Centro", 1, 300, 300, 0, ["3"]],
    [SIN_OBRA, 1, 50, 0, 50, ["1"]],
  ]);
  assert.deepEqual(agruparPorObra([]), []);
});

const CLI = {
  ots: [
    { proyecto_id: 1, ot: "7801", obra: "Casa Lago", descripcion: "Cocina", fecha: "2026-03-10", valor: 1000, entregada: true, entrega: "2026-03-10" },
    { proyecto_id: 2, ot: "7802", obra: "Casa Lago", descripcion: "Placares", fecha: "2026-06-20", valor: 500, entregada: true, entrega: "2026-06-20" },
    { proyecto_id: 3, ot: "7803", obra: "Oficina Sur", descripcion: "Escritorios", fecha: "2026-09-05", valor: 300, entregada: true, entrega: "2026-09-05" },
    { proyecto_id: 4, ot: "7804", obra: "Oficina Sur", descripcion: "Recepción", fecha: "2026-10-12", valor: 400, entregada: false },
  ],
  cobros: [{ fecha: "2026-04-01", importe: 1000, proyecto_id: 1, medio: "Efectivo" }],
};

test("PDF — las entregadas por obra, pagadas o no, con el subtotal de cada obra; las pendientes aparte", () => {
  const s = estadoCliente(CLI, { hoy: "2026-11-20" });
  assert.deepEqual(s.entrega.por_obra.map((g) => [g.obra, g.n, g.importe, g.pagado, g.falta]), [
    ["Casa Lago", 2, 1500, 1000, 500],
    ["Oficina Sur", 1, 300, 0, 300],
  ]);
  assert.deepEqual([s.entrega.importe_por_obra, s.entrega.pagado_por_obra, s.entrega.falta_entregadas], [1800, 1000, 800]);
  // Desde julio: la 7801 (pagada, de marzo) no sale; la 7802 (de junio, debe) sí
  const desde = estadoCliente(CLI, { desde: "2026-07-01", hoy: "2026-11-20" });
  assert.deepEqual(desde.entrega.por_obra.map((g) => [g.obra, g.ots.map((o) => o.concepto.slice(0, 7))]), [["Casa Lago", ["OT 7802"]], ["Oficina Sur", ["OT 7803"]]]);
  const html = htmlEstadoCuenta({ empresa: { nombre: "Muebles" }, nombre: "Cliente", cliente: s, hoy: "2026-11-20" });
  assert.match(html, /OT entregadas por obra/);
  assert.match(html, /class="obra"><td><\/td><td>Casa Lago \(2 OT\)/);
  assert.match(html, /Pagada/);
});
