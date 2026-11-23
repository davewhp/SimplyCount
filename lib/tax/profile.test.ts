import { test } from "node:test";
import assert from "node:assert/strict";
import { eInvoicing, formatNit, obligations, profileGaps, verificationDigit, type TaxProfile } from "./profile";

const today = "2026-11-23";
const base: TaxProfile = { person_type: "juridica", nit: "901448812", rut: ["05", "07", "14", "42", "48", "52"], vat_period: "cuatrimestral", municipality_name: "Barranquilla" };

test("dígito de verificación de la DIAN", () => {
  assert.equal(verificationDigit("800197268"), 4); // NIT de la DIAN
  assert.equal(verificationDigit("901448812"), 6);
  assert.equal(formatNit("901.448.812"), "901.448.812-6");
});

test("persona jurídica, responsable de IVA cuatrimestral y agente de retención", () => {
  const o = obligations(base, today);
  assert.deepEqual(o.map((x) => x.key), ["retencion", "iva", "renta", "exogena", "ica"]);
  assert.deepEqual(o.slice(0, 3).map((x) => [x.due, x.period]), [
    ["2026-12-11", "noviembre 2026"],
    ["2027-01-14", "Septiembre a diciembre 2026"],
    ["2027-05-13", "Año 2026"],
  ]);
  assert.equal(o[2].detail, "Declaración y primera cuota");
  assert.equal(eInvoicing(base).required, true);
});

test("gran contribuyente: IVA cada 2 meses y renta en 3 cuotas", () => {
  const o = obligations({ ...base, rut: ["05", "07", "13", "48"] }, today);
  const iva = o.find((x) => x.key === "iva")!;
  assert.equal(iva.every, "Cada 2 meses");
  assert.equal(iva.due, "2027-01-14");
  assert.equal(iva.period, "noviembre y diciembre 2026");
  const renta = o.find((x) => x.key === "renta")!;
  assert.equal(renta.due, "2027-02-10");
  assert.equal(renta.detail, "Primera cuota");
});

test("persona natural que no cobra IVA: sin IVA y sin obligación de facturar electrónicamente", () => {
  const p: TaxProfile = { person_type: "natural", nit: "72123456", rut: ["49"], vat_period: "cuatrimestral" };
  assert.deepEqual(obligations(p, today).map((x) => x.key), ["ica"]);
  assert.equal(eInvoicing(p).required, false);
  assert.equal(eInvoicing({ ...p, rut: ["05", "48"] }).required, true);
  const renta = obligations({ ...p, rut: ["05", "49"] }, today).find((x) => x.key === "renta")!;
  assert.equal(renta.due, null);
  assert.match(renta.detail ?? "", /agosto y octubre de 2027/);
});

test("Régimen Simple: anticipos, IVA anual y declaración anual", () => {
  const p: TaxProfile = { person_type: "natural", nit: "901448812", rut: ["47", "48"], vat_period: "cuatrimestral" };
  const o = obligations(p, today);
  assert.deepEqual(o.map((x) => [x.key, x.due]), [
    ["simple-anticipo", "2027-01-14"],
    ["iva", "2027-02-15"],
    ["simple-anual", "2027-04-16"],
    ["ica", null],
  ]);
  assert.equal(o.find((x) => x.key === "renta"), undefined);
});

test("lo que falta del perfil", () => {
  assert.deepEqual(profileGaps({ person_type: "juridica", ciiu: null, address: "", municipality_code: null, invoice_email: "x", rut: [] }), [
    "la actividad económica (CIIU)", "el municipio", "la dirección", "el correo", "cómo declaras renta", "si cobras IVA",
  ]);
  assert.deepEqual(profileGaps({ person_type: "natural", ciiu: "4690", address: "Cra 1 # 2-3", municipality_code: "08001", invoice_email: "a@b.co", rut: ["49"] }), []);
});
