import { test } from "node:test";
import assert from "node:assert/strict";
import { validMunicipalityCode } from "./geo";
import { isUuid, profileMissing, stepStates, type Overview } from "./profile";

const base: Overview = {
  role: "owner",
  company: {
    name: "Comercializadora Caribe SAS",
    nit: "999000101",
    person_type: "juridica",
    fiscal_responsibilities: ["R-99-PN"],
    trade_name: null,
    ciiu: null,
    address: null,
    municipality_code: null,
    municipality_name: null,
    invoice_email: null,
    phone: null,
    vat_responsible: true,
  },
  certificate: null,
  software: [],
  numbering: null,
  audit: [],
};
const now = new Date("2026-11-22T15:00:00-05:00");

test("datos fiscales: dice qué falta", () => {
  assert.deepEqual(profileMissing(base.company), ["la dirección", "el municipio", "el correo de facturación"]);
  assert.deepEqual(
    profileMissing({ ...base.company, address: "Cra. 53 # 76-120", municipality_code: "08001", municipality_name: "Barranquilla", invoice_email: "fe@caribe.co" }),
    [],
  );
  assert.equal(validMunicipalityCode("08001"), true);
  assert.equal(validMunicipalityCode("02001"), false); // no existe el departamento 02
  assert.equal(isUuid("7B1D8A3E-52C1-4F0B-9A7D-3C2E9F61D4AA"), true);
  assert.equal(isUuid("7b1d8a3e52c14f0b9a7d3c2e9f61d4aa"), false);
});

test("avance: empieza en el paso 1 y salta el 4 mientras no haya conexión", () => {
  const empty = stepStates(base, "2026-11-22", now);
  assert.deepEqual(empty.states, ["wait", "wait", "wait", "wait", "wait"]);
  assert.equal(empty.first, 0);
  assert.equal(empty.done, 0);

  const full: Overview = {
    ...base,
    company: { ...base.company, address: "Cra. 53 # 76-120", municipality_code: "08001", municipality_name: "Barranquilla", invoice_email: "fe@caribe.co" },
    certificate: { subject: "CN=X", issuer: "CN=Y", serial: "1", key_type: "RSA de 2048 bits", nit_in_cert: "999000101", nit_matches: true, valid_from: "2026-11-01T00:00:00Z", valid_to: "2028-11-01T00:00:00Z", uploaded_at: "2026-11-22T00:00:00Z", uploaded_by: "a@b.co" },
    software: [{ doc_type: "factura", software_id: "7b1d8a3e-52c1-4f0b-9a7d-3c2e9f61d4aa", test_set_id: null, status: "inscrito", environment: "habilitacion", updated_at: "", has_pin: true }],
    numbering: { id: "n", prefix: "FECA", resolution_number: "18764000123456", resolution_date: "2026-11-20", range_from: 1, range_to: 5000, valid_from: "2026-11-20", valid_to: "2028-11-20", has_technical_key: true },
  };
  const s = stepStates(full, "2026-11-22", now);
  assert.deepEqual(s.states, ["ok", "ok", "ok", "warn", "ok"]);
  assert.equal(s.done, 4);
  assert.equal(s.detail[2], "Factura inscrita · nómina pendiente");
  assert.equal(s.detail[3], "Pendiente de conexión con la DIAN");

  // certificado por vencer (menos de 30 días) y numeración vencida
  const soon = stepStates({ ...full, certificate: { ...full.certificate!, valid_to: "2026-12-10T00:00:00Z" }, numbering: { ...full.numbering!, valid_to: "2026-11-01" } }, "2026-11-22", now);
  assert.equal(soon.states[1], "warn");
  assert.equal(soon.states[4], "warn");
  assert.equal(soon.first, 1);
});
