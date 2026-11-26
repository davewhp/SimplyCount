import { test } from "node:test";
import assert from "node:assert/strict";
import { SEED_TAX_TABLE } from "./fixtures";
import {
  formatTaxValue,
  joinEs,
  missingMessage,
  missingOn,
  ratePct,
  recentChanges,
  retentionOn,
  rowOn,
  toTaxTable,
  valueOn,
  YEARLY_KEYS,
} from "./params";

test("valor vigente por fecha: la fecha final es exclusiva", () => {
  assert.equal(valueOn(SEED_TAX_TABLE, "uvt", "2025-12-31"), 49_799);
  assert.equal(valueOn(SEED_TAX_TABLE, "uvt", "2026-01-01"), 52_374);
  assert.equal(valueOn(SEED_TAX_TABLE, "uvt", "2026-12-31"), 52_374);
  assert.equal(valueOn(SEED_TAX_TABLE, "uvt", "2027-01-01"), null);
  assert.equal(rowOn(SEED_TAX_TABLE, "smmlv", "2026-06-30")?.validFrom, "2026-01-01");
});

test("no usa los valores de otro año: dice qué falta", () => {
  assert.deepEqual(missingOn(SEED_TAX_TABLE, YEARLY_KEYS, "2026-12-31"), []);
  assert.deepEqual(missingOn(SEED_TAX_TABLE, YEARLY_KEYS, "2027-01-02"), ["uvt", "smmlv", "aux_transporte"]);
  assert.deepEqual(missingOn(SEED_TAX_TABLE, YEARLY_KEYS, "2024-12-31"), ["uvt", "smmlv", "aux_transporte"]);
});

test("mensaje igual al de la base (tax_require)", () => {
  assert.equal(
    missingMessage(["uvt"], 2027),
    "Falta la UVT de 2027 en SimplyCount. No calculamos con valores de otro año; te avisamos cuando quede cargado.",
  );
  assert.equal(
    missingMessage(["smmlv", "aux_transporte"], 2027),
    "Faltan el salario mínimo y el auxilio de transporte de 2027 en SimplyCount. No calculamos con valores de otro año; te avisamos cuando quede cargado.",
  );
  assert.equal(joinEs(["a", "b", "c"]), "a, b y c");
  assert.equal(joinEs(["a"]), "a");
});

test("retención: las tres reglas del Decreto 572 según la fecha", () => {
  const antes = retentionOn(SEED_TAX_TABLE, "2025-05-31").tax;
  assert.equal(antes.rules.compras.baseUvt, 27);
  assert.equal(antes.rules.servicios.baseUvt, 4);
  const con572 = retentionOn(SEED_TAX_TABLE, "2025-06-01").tax;
  assert.equal(con572.rules.compras.baseUvt, 10);
  assert.equal(con572.rules.servicios.baseUvt, 2);
  const suspendido = retentionOn(SEED_TAX_TABLE, "2026-05-08").tax;
  assert.equal(suspendido.rules.compras.baseUvt, 27);
  assert.equal(suspendido.rules.arrendamientos.baseUvt, 27);
  const deNuevo = retentionOn(SEED_TAX_TABLE, "2026-07-01");
  assert.deepEqual(deNuevo.missing, []);
  assert.equal(deNuevo.tax.uvt, 52_374);
  assert.deepEqual(deNuevo.tax.rules, {
    compras: { rateMil: 25, baseUvt: 10 },
    servicios: { rateMil: 40, baseUvt: 2 },
    honorarios: { rateMil: 110, baseUvt: 0 },
    arrendamientos: { rateMil: 35, baseUvt: 10 },
  });
  assert.equal(ratePct(deNuevo.tax.rules.compras), "2,5 %");
  // En 2027 las reglas siguen (no tienen fecha final), pero falta la UVT
  const enero = retentionOn(SEED_TAX_TABLE, "2027-01-04");
  assert.deepEqual(enero.missing, ["uvt"]);
  assert.equal(enero.tax.uvt, 0);
});

test("solo las filas vigentes entran a los cálculos", () => {
  const t = toTaxTable([
    { key: "uvt", valid_from: "2027-01-01", valid_to: "2028-01-01", value: "55673.0000", status: "proyecto" },
    { key: "uvt", valid_from: "2026-01-01", valid_to: "2027-01-01", value: "52374.0000", status: "vigente" },
    { key: "uvt", valid_from: "2025-01-01", valid_to: "2026-01-01", value: "49799", status: "anulado" },
    { key: "otra_cosa", valid_from: "2026-01-01", valid_to: null, value: 1 },
  ]);
  assert.equal(t.length, 1);
  assert.equal(valueOn(t, "uvt", "2027-06-01"), null);
  assert.equal(valueOn(t, "uvt", "2026-06-01"), 52_374);
});

test("formato por unidad", () => {
  assert.equal(formatTaxValue("uvt", 52_374), "$ 52.374");
  assert.equal(formatTaxValue("ret_compras_tarifa", 2.5), "2,5 %");
  assert.equal(formatTaxValue("ret_servicios_base_uvt", 2), "2 UVT");
  assert.equal(formatTaxValue("renta_tope_ingresos_uvt", 1400), "1.400 UVT");
});

test("cambios recientes para el aviso del inicio", () => {
  const t = [...SEED_TAX_TABLE, { key: "uvt" as const, validFrom: "2027-01-01", validTo: "2028-01-01", value: 55_673 }];
  assert.deepEqual(recentChanges(t, "2027-01-15"), [{ key: "uvt", value: 55_673, previous: 52_374, since: "2027-01-01" }]);
  assert.deepEqual(recentChanges(t, "2027-03-15"), []);
  assert.deepEqual(recentChanges(SEED_TAX_TABLE, "2026-11-26"), []);
});
