import { test } from "node:test";
import assert from "node:assert/strict";
import { businessDay, easter, holidays, pairDue, shortDay, standardDue } from "./calendar";

test("festivos de Colombia 2026 (Ley 51 de 1983)", () => {
  assert.equal(easter(2026), "2026-04-05");
  assert.equal(easter(2027), "2027-03-28");
  assert.deepEqual([...holidays(2026)].sort(), [
    "2026-01-01", "2026-01-12", "2026-03-23", "2026-04-02", "2026-04-03", "2026-05-01", "2026-05-18", "2026-06-08", "2026-06-15",
    "2026-06-29", "2026-07-20", "2026-08-07", "2026-08-17", "2026-10-12", "2026-11-02", "2026-11-16", "2026-12-08", "2026-12-25",
  ]);
});

test("plazos que publicó la DIAN (Decreto 2229 de 2023)", () => {
  // Noviembre 2026: retención de octubre e IVA bimestral, del 11 al 25 según el último dígito
  assert.equal(standardDue(2026, 11, 1), "2026-11-11");
  assert.equal(standardDue(2026, 11, 0), "2026-11-25");
  // IVA bimestral enero-febrero 2026: desde el 10 de marzo; personas jurídicas en mayo; segunda cuota en julio
  assert.equal(standardDue(2026, 3, 1), "2026-03-10");
  assert.equal(standardDue(2026, 5, 1), "2026-05-12");
  assert.equal(standardDue(2026, 5, 5), "2026-05-19");
  assert.equal(standardDue(2026, 7, 1), "2026-07-09");
  // Grandes contribuyentes 2026: 10 de febrero, 13 de abril y 10 de junio (NIT terminado en 1)
  assert.deepEqual([2, 4, 6].map((m) => standardDue(2026, m, 1)), ["2026-02-10", "2026-04-13", "2026-06-10"]);
  // IVA cuatrimestral: septiembre 2026 y enero 2027
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((d) => Number(standardDue(2026, 9, d).slice(8))), [9, 10, 11, 14, 15, 16, 17]);
  assert.equal(standardDue(2027, 1, 1), "2027-01-13");
  // Anticipos del SIMPLE: del 13 al 26 de noviembre de 2024 y del 13 al 24 de enero de 2025
  assert.equal(standardDue(2024, 11, 1), "2024-11-13");
  assert.equal(standardDue(2024, 11, 0), "2024-11-26");
  assert.equal(standardDue(2025, 1, 1), "2025-01-13");
  assert.equal(standardDue(2025, 1, 0), "2025-01-24");
  // SIMPLE anual 2026: IVA del 16 al 20 de febrero y formulario 260 del 20 al 24 de abril (por pares de dígitos)
  assert.equal(pairDue(2026, 2, 1, 11), "2026-02-16");
  assert.equal(pairDue(2026, 2, 0, 11), "2026-02-20");
  assert.equal(pairDue(2026, 4, 2, 12), "2026-04-20");
  assert.equal(pairDue(2026, 4, 9, 12), "2026-04-24");
});

test("días hábiles y formato", () => {
  assert.equal(businessDay(2026, 12, 8), "2026-12-11"); // el 8 de diciembre es festivo
  assert.equal(shortDay("2027-01-14"), "14 ene 2027");
});
