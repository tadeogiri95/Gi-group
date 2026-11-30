// tests/stock-sku-numero.test.jsx — 30/11 (Fase 2 / A1 del análisis MRP + Gypi):
// el número del artículo no cambia; con él Gypi reconoce el mismo artículo
// aunque la planilla le haya cambiado el SKU.
import { test } from "node:test";
import assert from "node:assert/strict";
import { numeroDeSku, renombresPorNumero, buscarArticuloPorSku } from "../app/lib/stock.js";

test("número del SKU", () => {
  assert.equal(numeroDeSku("1.3.2.21.155.5.3.2828"), "2828");
  assert.equal(numeroDeSku(" 1.3.007 "), "7");
  assert.equal(numeroDeSku("ABC"), null);
  assert.equal(numeroDeSku(null), null);
});

test("renombres — mismo número, SKU nuevo, y el viejo dejó de venir", () => {
  const existentes = ["1.3.2.21.155.5.3.2828", "1.1.1.2.22.1.4.2054", "9.9.9.10"];
  const entrantes = ["1.3.2.99.155.5.3.2828", "1.1.1.2.22.1.4.2054", "9.9.9.11"];
  assert.deepEqual(renombresPorNumero(existentes, entrantes), [{ antes: "1.3.2.21.155.5.3.2828", sku: "1.3.2.99.155.5.3.2828" }]);
  assert.deepEqual(renombresPorNumero(["1.1.5"], ["1.1.5", "2.2.5"]), [], "si el viejo sigue viniendo, no se toca");
  assert.deepEqual(renombresPorNumero(["1.1.5"], ["2.2.5", "3.3.5"]), [], "dos nuevos con el mismo número: no se adivina");
  assert.deepEqual(renombresPorNumero(["1.1.5", "4.4.5"], ["2.2.5"]), [], "dos viejos con el mismo número: tampoco");
});

test("buscar por SKU — el de un rótulo viejo encuentra el activo con el mismo número", async () => {
  const pedidos = [];
  const base = [
    { sku: "1.3.2.21.155.5.3.2828", activo: false, nombre: "viejo" },
    { sku: "1.3.2.99.155.5.3.2828", activo: true, nombre: "Bisagra" },
    { sku: "7.7.12828", activo: true, nombre: "otro" },
  ];
  const get = async (path) => {
    pedidos.push(path);
    const eq = /sku=eq\.([^&]+)/.exec(path);
    if (eq) return base.filter((a) => a.sku === decodeURIComponent(eq[1]));
    const like = /sku=like\.\*\.(\d+)/.exec(path);
    return base.filter((a) => a.activo && a.sku.endsWith(`.${like[1]}`));
  };
  assert.equal((await buscarArticuloPorSku(get, "1.3.2.99.155.5.3.2828")).nombre, "Bisagra");
  assert.equal(pedidos.length, 1, "si está activo no busca más");
  assert.equal((await buscarArticuloPorSku(get, "1.3.2.21.155.5.3.2828", "sku,nombre")).nombre, "Bisagra");
  assert.match(pedidos[1], /select=sku,nombre,activo/);
  assert.equal(await buscarArticuloPorSku(get, "5.5.5.999"), null);
});
