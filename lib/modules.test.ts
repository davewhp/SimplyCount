import { test } from "node:test";
import assert from "node:assert/strict";
import { activeModules, initialSelection, moduleOfPath, normalizeModules, sameModules, showsProductos, showsTerceros, MODULE_KEYS } from "./modules";

test("sin módulos guardados todo queda encendido", () => {
  assert.equal(activeModules(null).size, 10);
  assert.equal(activeModules(undefined).size, 10);
  assert.deepEqual([...activeModules(["impuestos", "ventas", "cripto"])], ["ventas", "impuestos"]);
});

test("persona jurídica: lo básico siempre va; persona natural: solo lo que marca", () => {
  assert.deepEqual(normalizeModules(["nomina"], "juridica"), ["ventas", "compras", "tesoreria", "nomina", "impuestos", "fe", "contabilidad"]);
  assert.deepEqual(normalizeModules(["fe", "ventas", "ventas"], "natural"), ["ventas", "fe"]);
  assert.deepEqual(normalizeModules([], "natural"), []);
});

test("con qué arranca la selección", () => {
  assert.equal(initialSelection(null, "natural", true).size, 0);
  assert.equal(initialSelection(null, "juridica", true).size, 10);
  assert.equal(initialSelection(null, "natural", false).size, 10);
  assert.deepEqual([...initialSelection(["impuestos"], "natural", true)], ["impuestos"]);
  assert.equal(initialSelection(["impuestos"], "juridica", false).size, 6);
});

test("páginas y módulos", () => {
  assert.equal(moduleOfPath("/ventas/facturas"), "ventas");
  assert.equal(moduleOfPath("/treasury"), "tesoreria");
  assert.equal(moduleOfPath("/reports"), "contabilidad");
  assert.equal(moduleOfPath("/facturacion-electronica"), "fe");
  assert.equal(moduleOfPath(""), null);
  assert.equal(moduleOfPath("/terceros"), null);
  assert.equal(moduleOfPath("/panel"), null);
  assert.equal(moduleOfPath("/perfil-tributario"), null);
});

test("terceros y productos aparecen con los módulos que los usan", () => {
  assert.equal(showsTerceros(activeModules(["impuestos", "fe"])), false);
  assert.equal(showsTerceros(activeModules(["nomina"])), true);
  assert.equal(showsProductos(activeModules(["nomina"])), false);
  assert.equal(showsProductos(activeModules(["inventario"])), true);
  assert.ok(sameModules(["fe", "ventas"], ["ventas", "fe", "fe"]));
  assert.ok(!sameModules(MODULE_KEYS, ["ventas"]));
});
