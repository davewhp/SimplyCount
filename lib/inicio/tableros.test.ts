import { test } from "node:test";
import assert from "node:assert/strict";
import { activeModules } from "../modules";
import {
  agregar,
  cambiar,
  catalogo,
  columnas,
  empacar,
  inicioDeSiempre,
  leerLayout,
  mismoInicio,
  moverJunto,
  paraGuardar,
  quitar,
  tamanoPorColumnas,
  TABLEROS,
  type Item,
} from "./tableros";

test("catálogo: 18 tableros de empresa y 5 de la cuenta personal, sin repetir", () => {
  assert.equal(TABLEROS.filter((t) => t.scope === "empresa").length, 18);
  assert.equal(TABLEROS.filter((t) => t.scope === "personal").length, 5);
  assert.equal(new Set(TABLEROS.map((t) => t.id)).size, TABLEROS.length);
});

test("solo aparecen los tableros de los módulos encendidos", () => {
  assert.equal(catalogo("empresa", null).length, 18);
  const ids = catalogo("empresa", activeModules(["ventas", "contabilidad"])).map((t) => t.id);
  assert.ok(ids.includes("cartera") && ids.includes("clientes") && ids.includes("pendientes"));
  assert.ok(!ids.includes("caja") && !ids.includes("nomina") && !ids.includes("flujo_caja") && !ids.includes("vencimientos"));
  // Próximos vencimientos: con impuestos o con nómina
  assert.ok(catalogo("empresa", activeModules(["nomina"])).some((t) => t.id === "vencimientos"));
});

test("filas parejas: cada fila llega a 12 columnas", () => {
  assert.deepEqual(empacar([3, 3, 3, 3]), [3, 3, 3, 3]);
  assert.deepEqual(empacar([8, 3]), [8, 4]);
  assert.deepEqual(empacar([3, 3, 3]), [4, 4, 4]);
  assert.deepEqual(empacar([6, 3]), [8, 4]);
  assert.deepEqual(empacar([3, 6]), [4, 8]);
  assert.deepEqual(empacar([3, 3]), [6, 6]);
  assert.deepEqual(empacar([3]), [12]);
  assert.deepEqual(empacar([8, 6]), [12, 12]);
  assert.deepEqual(empacar([3, 3, 6, 12, 8, 3, 3]), [3, 3, 6, 12, 8, 4, 12]);
  for (const base of [[3, 6, 8, 3, 3, 12, 6, 6, 3], [8, 8, 8], [6, 3, 3, 3, 8], [6, 6, 12, 6, 12, 6]]) {
    let sum = 0;
    for (const s of empacar(base)) {
      sum += s;
      assert.ok(sum <= 12);
      if (sum === 12) sum = 0;
    }
    assert.equal(sum, 0);
  }
});

test("el Inicio de siempre queda como antes: 4 cifras, gráfica con vencimientos y tres tableros", () => {
  const items = inicioDeSiempre("empresa");
  assert.deepEqual(columnas(items, "lg"), [3, 3, 3, 3, 8, 4, 4, 4, 4]);
  // Sin tesorería se van caja y saldos, y lo demás se acomoda
  const sinCaja = items.filter((i) => i.id !== "caja" && i.id !== "saldos");
  assert.deepEqual(columnas(sinCaja, "lg"), [4, 4, 4, 8, 4, 6, 6]);
  // En pantalla mediana, de a dos; en el celular, las cifras de a dos y lo demás a lo ancho
  assert.deepEqual(columnas(items, "md"), [6, 6, 6, 6, 12, 6, 6, 6, 6]);
  assert.deepEqual(columnas(items, "sm"), [6, 6, 6, 6, 12, 12, 12, 12, 12]);
  // Una cifra agrandada va a lo ancho en el celular
  assert.deepEqual(columnas([{ id: "caja", size: "M" }, { id: "ingresos_mes", size: "P" }], "sm"), [12, 12]);
  assert.deepEqual(columnas(inicioDeSiempre("personal"), "lg"), [4, 4, 4, 8, 4]);
});

test("lo guardado se revisa: sin repetidos, sin tableros de otro tipo de cuenta y con tamaños válidos", () => {
  assert.equal(leerLayout(null, "empresa"), null);
  assert.equal(leerLayout({ items: "x" }, "empresa"), null);
  assert.deepEqual(leerLayout({ v: 1, items: [] }, "empresa"), []);
  assert.deepEqual(
    leerLayout(
      {
        v: 1,
        items: [
          { id: "cartera", size: "G" },
          { id: "cartera", size: "P" },
          { id: "p_renta", size: "P" },
          { id: "inventado", size: "P" },
          { id: "caja", size: "XL" },
          { id: "ingresos_gastos", size: "C", meses: 12 },
          { id: "pendientes", size: "M", meses: 12 },
          7,
        ],
      },
      "empresa",
    ),
    [
      { id: "cartera", size: "G" },
      { id: "caja", size: "P" },
      { id: "ingresos_gastos", size: "C", meses: 12 },
      { id: "pendientes", size: "M" },
    ],
  );
});

test("mover, agregar, quitar y cambiar el tamaño", () => {
  const base: Item[] = [
    { id: "caja", size: "P" },
    { id: "cartera", size: "M" },
    { id: "pendientes", size: "M" },
  ];
  assert.deepEqual(moverJunto(base, "pendientes", "caja", false).map((i) => i.id), ["pendientes", "caja", "cartera"]);
  assert.deepEqual(moverJunto(base, "caja", "pendientes", true).map((i) => i.id), ["cartera", "pendientes", "caja"]);
  assert.deepEqual(moverJunto(base, "caja", "caja", true), base);
  assert.deepEqual(agregar(base, "flujo_caja").at(-1), { id: "flujo_caja", size: "G" });
  assert.equal(agregar(base, "caja"), base);
  assert.deepEqual(quitar(base, "cartera").map((i) => i.id), ["caja", "pendientes"]);
  assert.deepEqual(cambiar(base, "cartera", { size: "C" })[1], { id: "cartera", size: "C" });
  const doce = cambiar([{ id: "ingresos_gastos", size: "G" }], "ingresos_gastos", { meses: 12 });
  assert.deepEqual(doce, [{ id: "ingresos_gastos", size: "G", meses: 12 }]);
  assert.deepEqual(cambiar(doce, "ingresos_gastos", { meses: 6 }), [{ id: "ingresos_gastos", size: "G" }]);
});

test("guardar y comparar con el Inicio de siempre", () => {
  const items = inicioDeSiempre("empresa");
  assert.ok(mismoInicio(items, inicioDeSiempre("empresa")));
  assert.ok(!mismoInicio(items, quitar(items, "caja")));
  assert.deepEqual(paraGuardar([{ id: "flujo_caja", size: "G", meses: 12 }]), { v: 1, items: [{ id: "flujo_caja", size: "G", meses: 12 }] });
  assert.deepEqual(leerLayout(JSON.parse(JSON.stringify(paraGuardar(items))), "empresa"), items);
});

test("arrastrar la esquina: el tamaño más cercano", () => {
  assert.deepEqual([2, 4, 4.6, 6, 7.2, 8, 9.9, 10, 12].map(tamanoPorColumnas), ["P", "P", "M", "M", "G", "G", "G", "C", "C"]);
});

test("textos y cuentas de los tableros", async () => {
  const { agruparGastos, comparacion, venceTexto } = await import("./calc");
  assert.deepEqual(comparacion(112, 100, 27, "octubre"), { text: "12 % más que al 27 de octubre", dir: 1 });
  assert.deepEqual(comparacion(50, 200, 5, "octubre"), { text: "75 % menos que al 5 de octubre", dir: -1 });
  assert.equal(comparacion(10, 0, 5, "octubre"), null);
  assert.equal(venceTexto("2026-11-20", "2026-11-27").text, "Venció hace 7 días");
  assert.equal(venceTexto("2026-11-26", "2026-11-27").text, "Venció ayer");
  assert.equal(venceTexto("2026-11-27", "2026-11-27").text, "Vence hoy");
  assert.equal(venceTexto("2026-12-03", "2026-11-27").text, "Vence en 6 días");
  assert.equal(venceTexto("2027-01-14", "2026-11-27").text, "Vence el 14 ene");
  const g = agruparGastos([
    { code: "6135", name: "Comercio al por mayor y al por menor", amount: 500 },
    { code: "5105", name: "Gastos de personal", amount: 100 },
    { code: "5205", name: "Gastos de personal", amount: 50 },
    { code: "5305", name: "Financieros", amount: 20 },
    { code: "5120", name: "Arrendamientos", amount: 40 },
    { code: "5195", name: "Diversos", amount: -5 },
  ]);
  assert.deepEqual(g, [
    { label: "Costo de lo vendido", amount: 500 },
    { label: "Gastos de personal", amount: 150 },
    { label: "Arrendamientos", amount: 40 },
    { label: "Gastos financieros", amount: 20 },
  ]);
  const muchos = agruparGastos(["5105", "5110", "5115", "5120", "5125", "5130", "5135", "5140"].map((code, i) => ({ code, name: code, amount: 100 - i })));
  assert.equal(muchos.length, 7);
  assert.deepEqual(muchos.at(-1), { label: "Otros", amount: 94 + 93 });
});
