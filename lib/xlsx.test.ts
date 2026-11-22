import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { buildXlsx, fileName, sheetName } from "./xlsx";

test("arma un .xlsx válido (zip) con texto, números y acentos", () => {
  const bytes = buildXlsx([
    { name: "Cartera", rows: [["Cliente", "Saldo"], ["Hotel Brisas del Río SAS", 1234567], ["Ñandú & <Cía>", 0.5]] },
    { name: "Cartera", rows: [["Otra"]] },
  ]);
  assert.equal(bytes[0], 0x50); // "PK"
  assert.equal(bytes[1], 0x4b);
  if (process.env.XLSX_OUT) writeFileSync(process.env.XLSX_OUT, bytes);
});

test("nombres de hoja y de archivo seguros", () => {
  const used = new Set<string>();
  assert.equal(sheetName("Balance: 2026/11", used), "Balance  2026 11");
  assert.equal(sheetName("Balance: 2026/11", used), "Balance  2026 11 2");
  assert.equal(fileName("Cartera", "Caribe/SAS", "2026-11-22"), "Cartera Caribe SAS 2026-11-22");
});
