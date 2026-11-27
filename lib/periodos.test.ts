import { test } from "node:test";
import assert from "node:assert/strict";
import {
  capToToday,
  inRange,
  isIsoDate,
  parseSelection,
  periodEnd,
  periodLabel,
  periodStart,
  rangeLabel,
  resolve,
  selectionLabel,
  selectionParams,
  shiftPeriod,
  type Selection,
} from "./periodos";

const HOY = "2026-11-26"; // jueves

test("atajos a la fecha de hoy", () => {
  assert.deepEqual(resolve({ kind: "preset", key: "todo" }, HOY), { from: null, to: null });
  assert.deepEqual(resolve({ kind: "preset", key: "hoy" }, HOY), { from: HOY, to: HOY });
  assert.deepEqual(resolve({ kind: "preset", key: "semana" }, HOY), { from: "2026-11-23", to: "2026-11-29" });
  assert.deepEqual(resolve({ kind: "preset", key: "mes" }, HOY), { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(resolve({ kind: "preset", key: "mes-anterior" }, HOY), { from: "2026-10-01", to: "2026-10-31" });
  assert.deepEqual(resolve({ kind: "preset", key: "trimestre" }, HOY), { from: "2026-10-01", to: "2026-12-31" });
  assert.deepEqual(resolve({ kind: "preset", key: "anio" }, HOY), { from: "2026-01-01", to: "2026-12-31" });
  assert.deepEqual(resolve({ kind: "preset", key: "anio-anterior" }, HOY), { from: "2025-01-01", to: "2025-12-31" });
  assert.deepEqual(resolve({ kind: "preset", key: "ultimos-3-meses" }, HOY), { from: "2026-09-01", to: HOY });
  assert.deepEqual(resolve({ kind: "preset", key: "ultimos-12-meses" }, HOY), { from: "2025-12-01", to: HOY });
  assert.deepEqual(resolve({ kind: "preset", key: "fin-mes-anterior" }, HOY), { from: null, to: "2026-10-31" });
  assert.deepEqual(resolve({ kind: "preset", key: "fin-trimestre-anterior" }, HOY), { from: null, to: "2026-09-30" });
  assert.deepEqual(resolve({ kind: "preset", key: "fin-anio-anterior" }, HOY), { from: null, to: "2025-12-31" });
  // Enero: el mes anterior es diciembre del año pasado; un domingo cierra la semana del lunes anterior
  assert.deepEqual(resolve({ kind: "preset", key: "mes-anterior" }, "2027-01-15"), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(resolve({ kind: "preset", key: "semana" }, "2026-11-29"), { from: "2026-11-23", to: "2026-11-29" });
  assert.deepEqual(resolve({ kind: "preset", key: "ultimos-3-meses" }, "2026-02-10"), { from: "2025-12-01", to: "2026-02-10" });
});

test("periodos alineados con el año, como los del IVA", () => {
  assert.equal(periodStart("bimestre", "2026-10-31"), "2026-09-01");
  assert.equal(periodEnd("bimestre", "2026-09-01"), "2026-10-31");
  assert.equal(periodStart("cuatrimestre", "2026-11-26"), "2026-09-01");
  assert.equal(periodEnd("cuatrimestre", "2026-09-01"), "2026-12-31");
  assert.equal(periodStart("trimestre", "2026-02-28"), "2026-01-01");
  assert.equal(periodEnd("trimestre", "2026-01-01"), "2026-03-31");
  assert.equal(periodStart("semestre", "2026-07-01"), "2026-07-01");
  assert.equal(periodEnd("semestre", "2026-01-01"), "2026-06-30");
  assert.equal(periodEnd("mes", "2028-02-01"), "2028-02-29");
  assert.equal(periodStart("anio", "2026-11-26"), "2026-01-01");
  assert.deepEqual(resolve({ kind: "periodo", type: "bimestre", start: "2026-10-15" }, HOY), { from: "2026-09-01", to: "2026-10-31" });
});

test("flechas: periodo anterior y siguiente, cruzando el año", () => {
  assert.equal(shiftPeriod("bimestre", "2026-01-01", -1), "2025-11-01");
  assert.equal(shiftPeriod("bimestre", "2026-11-01", 1), "2027-01-01");
  assert.equal(shiftPeriod("cuatrimestre", "2026-09-01", 1), "2027-01-01");
  assert.equal(shiftPeriod("mes", "2026-12-01", 1), "2027-01-01");
  assert.equal(shiftPeriod("anio", "2026-01-01", -1), "2025-01-01");
  assert.equal(shiftPeriod("semestre", "2026-07-01", -1), "2026-01-01");
});

test("nombres de periodos y rangos", () => {
  assert.equal(periodLabel("mes", "2026-11-01"), "Noviembre 2026");
  assert.equal(periodLabel("bimestre", "2026-09-01"), "Septiembre – octubre 2026");
  assert.equal(periodLabel("cuatrimestre", "2026-09-01"), "Septiembre – diciembre 2026");
  assert.equal(periodLabel("semestre", "2026-01-01"), "Enero – junio 2026");
  assert.equal(periodLabel("anio", "2026-01-01"), "2026");
  assert.equal(rangeLabel({ from: "2026-09-01", to: "2026-10-31" }), "1 sep – 31 oct 2026");
  assert.equal(rangeLabel({ from: "2025-12-01", to: "2026-01-31" }), "1 dic 2025 – 31 ene 2026");
  assert.equal(rangeLabel({ from: HOY, to: HOY }), "26 nov 2026");
  assert.equal(rangeLabel({ from: null, to: "2026-10-31" }), "Hasta el 31 oct 2026");
  assert.equal(rangeLabel({ from: null, to: null }), "Todas las fechas");
  assert.equal(selectionLabel({ kind: "preset", key: "mes-anterior" }), "Mes anterior");
  assert.equal(selectionLabel({ kind: "periodo", type: "trimestre", start: "2026-07-01" }), "Julio – septiembre 2026");
});

test("dentro del rango y tope en hoy", () => {
  const r = { from: "2026-09-01", to: "2026-10-31" };
  assert.ok(inRange("2026-09-01", r));
  assert.ok(inRange("2026-10-31", r));
  assert.ok(!inRange("2026-11-01", r));
  assert.ok(!inRange(null, r));
  assert.ok(inRange("1999-01-01", { from: null, to: null }));
  assert.deepEqual(capToToday({ from: "2026-01-01", to: "2026-12-31" }, HOY), { from: "2026-01-01", to: HOY });
  assert.deepEqual(capToToday({ from: null, to: null }, HOY), { from: null, to: HOY });
  assert.deepEqual(capToToday({ from: "2026-09-01", to: "2026-10-31" }, HOY), { from: "2026-09-01", to: "2026-10-31" });
});

test("ida y vuelta por la dirección (URL)", () => {
  const casos: Selection[] = [
    { kind: "preset", key: "mes" },
    { kind: "periodo", type: "bimestre", start: "2026-09-01" },
    { kind: "rango", from: "2026-09-15", to: "2026-10-20" },
  ];
  for (const s of casos) assert.deepEqual(parseSelection(new URLSearchParams(selectionParams(s))), s);
  assert.deepEqual(selectionParams({ kind: "rango", from: "2026-10-31", to: "2026-10-31" }, "corte"), { corte: "2026-10-31" });
  assert.deepEqual(parseSelection(new URLSearchParams("corte=2026-10-31")), { kind: "rango", from: "2026-10-31", to: "2026-10-31" });
  // Un periodo con una fecha que no es el inicio se alinea; lo que no se entiende se ignora
  assert.deepEqual(parseSelection(new URLSearchParams("periodo=bimestre&desde=2026-10-15")), { kind: "periodo", type: "bimestre", start: "2026-09-01" });
  assert.equal(parseSelection(new URLSearchParams("rango=siempre")), null);
  assert.equal(parseSelection(new URLSearchParams("desde=2026-11-01&hasta=2026-10-01")), null);
  assert.equal(parseSelection(new URLSearchParams("desde=2026-02-30&hasta=2026-03-01")), null);
  assert.equal(parseSelection(new URLSearchParams("")), null);
  assert.ok(isIsoDate("2028-02-29") && !isIsoDate("2026-02-29") && !isIsoDate("26-11-2026"));
});
