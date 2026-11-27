import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { actionTone, dayKeyOf, dayTitle, downloadName, isCode, legendBottom, legendPrint, legendTop, newCode, timeOf } from "./bitacora";
import { sheetsWithLegend } from "./descargas";
import { buildXlsx } from "./xlsx";

const stamp = { code: "D-7F3A2C", at: "2026-11-26T21:41:00Z", name: "Dave Blanco", email: "dave@correo.co" };

test("la leyenda dice quién, cuándo (hora de Colombia) y el código", () => {
  assert.equal(timeOf(stamp.at), "4:41 p. m.");
  assert.equal(
    legendTop(stamp),
    "Descargado por Dave Blanco (dave@correo.co) el 26 de noviembre de 2026 a las 4:41 p. m. · Código D-7F3A2C",
  );
  assert.equal(legendBottom(stamp), "Descargado por Dave Blanco el 26/11/2026 4:41 p. m. · Código D-7F3A2C · SimplyCount");
  assert.equal(
    legendPrint({ ...stamp, code: "P-91B0E4", name: null }),
    "Impreso desde SimplyCount por dave@correo.co el 26/11/2026 a las 4:41 p. m. · Código P-91B0E4",
  );
  // Sin nombre, el correo va una sola vez
  assert.equal(legendTop({ ...stamp, name: "  " }).startsWith("Descargado por dave@correo.co el 26"), true);
});

test("días en hora de Colombia y títulos de día", () => {
  assert.equal(dayKeyOf("2026-11-27T03:30:00Z"), "2026-11-26"); // 10:30 p. m. del 26 en Bogotá
  assert.equal(dayTitle("2026-11-26"), "Jueves 26 de noviembre de 2026");
  assert.equal(dayTitle("2027-01-01"), "Viernes 1 de enero de 2027");
});

test("códigos y nombres de archivo", () => {
  for (let i = 0; i < 50; i++) {
    assert.match(newCode("D"), /^D-[0-9A-F]{6}$/);
    assert.match(newCode("P"), /^P-[0-9A-F]{6}$/);
  }
  assert.equal(isCode(" d-7f3a2c "), true);
  assert.equal(isCode("D-7F3A2"), false);
  assert.equal(downloadName("Balance de prueba", "Andina Servicios Digitales SAS", "2026-11-26", "xlsx"), "balance-de-prueba-andina-servicios-digitales-2026-11-26.xlsx");
  assert.equal(downloadName("Kárdex · Café molido", "Comercializadora Caribe S.A.S.", "2026-11-26", "xlsx"), "kardex-cafe-molido-comercializadora-caribe-2026-11-26.xlsx");
  assert.equal(downloadName("Cartera", "Pérez & Cía Ltda", "2026-11-26", "xlsx"), "cartera-perez-y-cia-2026-11-26.xlsx");
});

test("tono de cada acción", () => {
  assert.equal(actionTone("contabilizar"), "solid");
  assert.equal(actionTone("anular"), "warn");
  assert.equal(actionTone("descargar"), "outline");
  assert.equal(actionTone("crear"), "soft");
});

test("cada hoja lleva empresa, título, leyenda arriba y abajo, y los títulos de columna fijos", () => {
  const [sh] = sheetsWithLegend(
    {
      module: "informes",
      title: "Balance de prueba",
      range: "1 ene – 30 nov 2026",
      sheets: [{ name: "Balance", rows: [["Cuenta", "Código", "Saldo"], ["Caja general", "110505", 645000], ["Totales", "", 645000]], bold: [2] }],
    },
    { name: "Andina Servicios Digitales SAS", nit: "901234567-8" },
    stamp,
  );
  assert.deepEqual(sh.rows[0], ["Andina Servicios Digitales SAS · NIT 901234567-8"]);
  assert.deepEqual(sh.rows[1], ["Balance de prueba · 1 ene – 30 nov 2026"]);
  assert.equal(String(sh.rows[2][0]).includes("Código D-7F3A2C"), true);
  assert.deepEqual(sh.rows[4], ["Cuenta", "Código", "Saldo"]);
  assert.equal(String(sh.rows.at(-1)?.[0]).endsWith("· SimplyCount"), true);
  assert.deepEqual(sh.headRows, [4]);
  assert.deepEqual(sh.legendRows, [2, sh.rows.length - 1]);
  assert.deepEqual(sh.boldRows, [0, 6]); // la empresa y la fila de totales
  assert.equal(sh.freeze, 5);
  assert.equal(sh.span, 3);
  // Los anchos salen de la tabla, no de la leyenda
  assert.equal(Math.max(...(sh.widths ?? [])) < 30, true);
  const bytes = buildXlsx([sh]);
  assert.equal(bytes[0], 0x50);
  if (process.env.XLSX_OUT) writeFileSync(process.env.XLSX_OUT, bytes);
});
