import { test } from "node:test";
import assert from "node:assert/strict";
import { SEED_TAX_TABLE } from "@/lib/tax/fixtures";
import { toTaxTable } from "@/lib/tax/params";
import { invoiceAmount, rentaCheck, rentaYear, whenToFile, yearTotals, type RentaInput } from "./renta";

const BASE: RentaInput = { year: 2026, ingresos: 0, compras: 0, patrimonio: 0, consignaciones: 0, tarjeta: 0, ivaResponsible: false };
const plain = (s: string) => s.replace(/ /g, " ");

test("el ejemplo del diseño: los ingresos superan el tope con la UVT de 2026", () => {
  const r = rentaCheck({ ...BASE, ingresos: 78_400_000, consignaciones: 64_000_000, patrimonio: 180_000_000, compras: 41_200_000, tarjeta: 12_500_000 }, SEED_TAX_TABLE);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.uvt, 52374);
  const by = Object.fromEntries(r.rows.map((x) => [x.key, x]));
  assert.equal(by.ingresos.tope, 73_323_600);
  assert.equal(by.patrimonio.tope, 235_683_000);
  assert.equal(by.ingresos.status, "supera");
  assert.equal(by.consignaciones.status, "cerca");
  assert.equal(by.patrimonio.status, "debajo");
  assert.equal(by.compras.status, "debajo");
  assert.equal(by.tarjeta.status, "debajo");
  assert.ok(r.must);
  assert.equal(r.reasons.length, 1);
  assert.equal(plain(r.reasons[0]), "Tus ingresos del año, $ 78.400.000, superan el tope de 1.400 UVT ($ 73.323.600).");
  assert.ok(by.ingresos.fill > 0.8 && by.ingresos.fill < 1);
  assert.equal(by.tarjeta.fill, 12_500_000 / (73_323_600 / 0.8));
});

test("ingresos iguales al tope obligan; los demás topes solo si se superan", () => {
  const igual = rentaCheck({ ...BASE, ingresos: 73_323_600 }, SEED_TAX_TABLE);
  assert.ok(igual.ok && igual.must && plain(igual.reasons[0]).includes("llegan al tope"));
  const compras = rentaCheck({ ...BASE, compras: 73_323_600 }, SEED_TAX_TABLE);
  assert.ok(compras.ok && !compras.must);
  const patrimonio = rentaCheck({ ...BASE, patrimonio: 235_683_001 }, SEED_TAX_TABLE);
  assert.ok(patrimonio.ok && patrimonio.must && plain(patrimonio.reasons[0]).startsWith("Tu patrimonio bruto, $ 235.683.001, supera el tope de 4.500 UVT"));
});

test("responsable de IVA declara aunque no llegue a los topes; los datos que faltan quedan pendientes", () => {
  const iva = rentaCheck({ ...BASE, ivaResponsible: true }, SEED_TAX_TABLE);
  assert.ok(iva.ok && iva.must && iva.reasons[0].startsWith("Eres responsable de IVA"));
  const falta = rentaCheck({ ...BASE, patrimonio: null, tarjeta: null }, SEED_TAX_TABLE);
  assert.ok(falta.ok && !falta.must);
  assert.deepEqual(falta.ok && falta.pending, ["patrimonio", "tarjeta"]);
});

test("cada año usa su propia UVT y sin UVT no hay resultado", () => {
  const r2025 = rentaCheck({ ...BASE, year: 2025, ingresos: 70_000_000 }, SEED_TAX_TABLE);
  assert.ok(r2025.ok && r2025.uvt === 49799 && r2025.must); // 1.400 × 49.799 = 69.718.600
  const r2027 = rentaCheck({ ...BASE, year: 2027 }, SEED_TAX_TABLE);
  assert.ok(!r2027.ok);
  assert.deepEqual(!r2027.ok && r2027.missing, ["uvt"]);
  // Sin los topes nuevos (base anterior a la 0029) tampoco se calcula
  const viejos = toTaxTable([{ key: "uvt", valid_from: "2026-01-01", valid_to: null, value: 52374 }]);
  const r = rentaCheck(BASE, viejos);
  assert.ok(!r.ok && r.missing.length === 5);
});

test("año que toca revisar y cuándo se declara", () => {
  assert.equal(rentaYear("2026-11-26"), 2026);
  assert.equal(rentaYear("2027-03-15"), 2026);
  assert.equal(rentaYear("2027-10-31"), 2026);
  assert.equal(rentaYear("2027-11-01"), 2027);
  assert.equal(
    whenToFile(2026, "2026-11-26"),
    "En 2027, el día que corresponde a los dos últimos dígitos de tu NIT. En 2026 los plazos fueron del 12 de agosto al 26 de octubre.",
  );
  assert.ok(whenToFile(2025, "2026-11-26").startsWith("Los plazos fueron del 12 de agosto al 26 de octubre de 2026."));
  assert.ok(whenToFile(2025, "2026-05-01").startsWith("Entre el 12 de agosto y el 26 de octubre de 2026"));
});

test("totales del año: ingresos sin factura, facturas emitidas y compras con notas crédito", () => {
  const incomes = [
    { year: 2026, amount: 62_400_000 },
    { year: 2026, amount: "13600000" },
    { year: 2025, amount: 50_000_000 },
  ];
  const invoices = [
    { kind: "ingreso", doc_type: "factura", issue_date: "2026-11-02", subtotal: 2_400_000, total: 2_856_000 },
    { kind: "compra", doc_type: "factura", issue_date: "2026-11-14", subtotal: 156_000, total: 186_400 },
    { kind: "compra", doc_type: "nota_credito", issue_date: "2026-11-20", subtotal: 10_000, total: 11_900 },
    { kind: "revisar", doc_type: "factura", issue_date: "2026-10-01", subtotal: 1, total: 1 },
    { kind: "descartada", doc_type: "factura", issue_date: "2026-10-01", subtotal: 9, total: 9 },
    { kind: "compra", doc_type: "factura", issue_date: "2025-12-31", subtotal: 1000, total: 1190 },
  ];
  assert.equal(invoiceAmount(invoices[2]), -11_900);
  const t = yearTotals(incomes, invoices, 2026);
  assert.equal(t.sinFactura, 76_000_000);
  assert.equal(t.facturado, 2_400_000);
  assert.equal(t.ingresos, 78_400_000);
  assert.equal(t.compras, 174_500);
  assert.equal(t.facturas, 4);
  assert.equal(t.porRevisar, 1);
});
