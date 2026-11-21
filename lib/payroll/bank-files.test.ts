// Pruebas de los archivos planos: longitudes, posiciones y exclusiones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { asciiText, generateGenericCsv, generatePab, nitCheckDigit, pabFileName, type PaymentLine } from "./bank-files";

const header = {
  payerNit: "900123456",
  payerAccount: "12345678901",
  payerAccountType: "ahorros" as const,
  purpose: "NOMINA",
  sequence: "A1",
  application: "I" as const,
  transmissionDate: "2026-11-21",
  applicationDate: "2026-11-30",
};

const ana: PaymentLine = {
  docType: "CC",
  docNumber: "1.045.678.901",
  name: "Ana María Peña Gómez",
  bankCode: "1007",
  bankName: "Bancolombia",
  accountType: "ahorros",
  accountNumber: "10203040506",
  amount: 1_859_928,
  email: "Ana@Correo.com",
  reference: "NOMINA NOV 2026",
};
const luis: PaymentLine = { ...ana, docNumber: "72123456", name: "Luis Pérez", bankCode: "1051", accountType: "corriente", accountNumber: "0550123456789", amount: 2_500_000.5, email: null };
const efectivo: PaymentLine = { ...ana, docNumber: "1001", name: "Pago en efectivo", accountNumber: null };
const ppt: PaymentLine = { ...ana, docType: "PPT", docNumber: "9876543", name: "Con PPT" };

test("PAB: registros de 264 posiciones con los campos en su lugar", () => {
  const { content, included, excluded, total } = generatePab(header, [ana, luis, efectivo, ppt]);
  const lines = content.split("\r\n");
  assert.equal(lines.at(-1), ""); // termina en salto de línea
  const [control, d1, d2] = lines;
  assert.equal(lines.length, 4);
  for (const rec of [control, d1, d2]) assert.equal(rec.length, 264);

  const at = (s: string, from: number, to: number) => s.slice(from - 1, to);
  // Registro de control
  assert.equal(at(control, 1, 1), "1");
  assert.equal(at(control, 2, 16), "000000900123456");
  assert.equal(at(control, 17, 17), "I");
  assert.equal(at(control, 33, 35), "225");
  assert.equal(at(control, 36, 45), "NOMINA    ");
  assert.equal(at(control, 46, 53), "20261121");
  assert.equal(at(control, 54, 55), "A1");
  assert.equal(at(control, 56, 63), "20261130");
  assert.equal(at(control, 64, 69), "000002");
  assert.equal(at(control, 70, 86), "0".repeat(17));
  assert.equal(at(control, 87, 103), "00000000435992850"); // 4.359.928,50
  assert.equal(at(control, 104, 114), "12345678901");
  assert.equal(at(control, 115, 115), "S");
  // Detalle
  assert.equal(at(d1, 1, 1), "6");
  assert.equal(at(d1, 2, 16), "1045678901     ");
  assert.equal(at(d1, 17, 46), "ANA MARIA PENA GOMEZ          ");
  assert.equal(at(d1, 47, 55), "000001007");
  assert.equal(at(d1, 56, 72), "10203040506      ");
  assert.equal(at(d1, 73, 73), "S");
  assert.equal(at(d1, 74, 75), "37");
  assert.equal(at(d1, 76, 92), "00000000185992800");
  assert.equal(at(d1, 93, 100), "20261130");
  assert.equal(at(d1, 101, 121), "NOMINA NOV 2026      ");
  assert.equal(at(d1, 122, 122), "1");
  assert.equal(at(d1, 123, 127), "00000");
  assert.equal(at(d1, 143, 222).trim(), "ANA@CORREO.COM");
  assert.equal(at(d2, 47, 55), "000001051");
  assert.equal(at(d2, 74, 75), "27"); // cuenta corriente
  assert.equal(at(d2, 56, 72), "0550123456789    "); // conserva ceros a la izquierda
  // Exclusiones con motivo
  assert.equal(included.length, 2);
  assert.equal(total, 4_359_928.5);
  assert.deepEqual(
    excluded.map((e) => e.reason),
    ["no tiene cuenta bancaria registrada", "el formato no admite el tipo de documento PPT"],
  );
  assert.match(content, /^[\x20-\x7E\r\n]+$/); // solo ASCII
});

test("PAB: valida la secuencia y que haya pagos", () => {
  assert.throws(() => generatePab({ ...header, sequence: "A" }, [ana]), /exactamente 2/);
  assert.throws(() => generatePab(header, [efectivo]), /No hay pagos válidos/);
  assert.throws(() => generatePab({ ...header, payerAccount: "123456789012" }, [ana]), /más de 11 dígitos/);
});

test("CSV genérico con BOM y separador punto y coma", () => {
  const { content, included } = generateGenericCsv([ana, efectivo, ppt]);
  assert.ok(content.startsWith("﻿"));
  const rows = content.slice(1).trim().split("\r\n");
  assert.equal(rows.length, 3); // encabezado + Ana + PPT (el genérico sí admite PPT)
  assert.equal(included.length, 2);
  assert.equal(rows[1], "CC;1045678901;Ana María Peña Gómez;1007;Bancolombia;Ahorros;10203040506;1859928;NOMINA NOV 2026;Ana@Correo.com");
});

test("utilidades: texto ASCII, nombre de archivo y dígito de verificación", () => {
  assert.equal(asciiText("  José Ñúñez & Cía. "), "JOSE NUNEZ CIA.");
  assert.equal(pabFileName("900.123.456", new Date(2026, 10, 21, 9, 5, 7)), "PAB90012345620261121090507.txt");
  assert.equal(nitCheckDigit("890903938"), 8); // Bancolombia
  assert.equal(nitCheckDigit("800197268"), 4); // DIAN
});
