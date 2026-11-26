import { test } from "node:test";
import assert from "node:assert/strict";
import {
  agingBucket,
  allocateOldestFirst,
  calculateInvoice,
  daysBetween,
  invoiceEntry,
  invoiceState,
  lineAmounts,
  nextInvoiceNumber,
  suggestRetentions,
  impairmentBand,
  impairmentEntry,
  writeOffEntry,
  type InvoiceLineInput,
} from "./calc";
import { SEED_TAX_TABLE } from "../tax/fixtures";
import { retentionOn } from "../tax/params";

// Reglas vigentes el 26 de noviembre de 2026 (Decreto 572: compras desde 10 UVT, servicios desde 2 UVT)
const TAX_2026 = retentionOn(SEED_TAX_TABLE, "2026-11-26").tax;
const line = (p: Partial<InvoiceLineInput>): InvoiceLineInput => ({
  productId: null,
  description: "x",
  kind: "producto",
  withholding: "compras",
  incomeAccount: "4135",
  quantity: 1,
  unitPrice: 0,
  discountPct: 0,
  vat: "19",
  ...p,
});

// La factura FE 1048 del diseño (y de la prueba de la base de datos)
const FE1048 = [
  line({ description: "Resma papel carta 75 g", quantity: 10, unitPrice: 18500 }),
  line({ description: "Tóner láser negro", quantity: 2, unitPrice: 245000, discountPct: 5 }),
  line({ description: "Café molido 500 g", quantity: 6, unitPrice: 21900, vat: "5" }),
  line({ description: "Mantenimiento de impresoras", kind: "servicio", withholding: "servicios", incomeAccount: "4155", unitPrice: 150000 }),
];

test("FE 1048: totales, IVA por tarifa y retenciones propuestas", () => {
  const base = calculateInvoice(FE1048, suggestRetentions(null, { goods: 0, services: 0, fees: 0 }, 0, TAX_2026), TAX_2026);
  const choice = suggestRetentions({ withholdsIncome: true, responsibilities: [] }, base.bases, base.vat, TAX_2026);
  assert.deepEqual(choice, { goods: true, services: true, fees: false, vat: false, ica: false, icaRate: 0 });
  const c = calculateInvoice(FE1048, choice, TAX_2026);
  assert.equal(c.subtotal, 956400);
  assert.equal(c.discount, 24500);
  assert.equal(c.base, 931900);
  assert.deepEqual(c.vatByRate.map((v) => [v.rate, v.vat]), [["19", 152095], ["5", 6570]]);
  assert.equal(c.vat, 158665);
  assert.equal(c.total, 1090565);
  assert.deepEqual(c.bases, { goods: 781900, services: 150000, fees: 0 });
  assert.equal(c.ret.goods, 19548); // 2,5 % de 781.900 = 19.547,5 → 19.548
  assert.equal(c.ret.services, 6000);
  assert.equal(c.net, 1065017);
  assert.deepEqual(c.lines.map((l) => l.total), [220150, 553945, 137970, 178500]);
});

test("asiento de la factura: cuadra y usa las cuentas del diseño", () => {
  const c = calculateInvoice(FE1048, { goods: true, services: true, fees: false, vat: false, ica: false, icaRate: 0 }, TAX_2026);
  const rows = invoiceEntry(c, "Ferretería El Puerto SAS");
  assert.deepEqual(rows.map((r) => [r.code, r.debit - r.credit]), [
    ["130505", 1065017],
    ["135515", 25548],
    ["4135", -781900],
    ["4155", -150000],
    ["2408", -158665],
  ]);
  const d = rows.reduce((s, r) => s + r.debit, 0);
  const k = rows.reduce((s, r) => s + r.credit, 0);
  assert.equal(d, k);
});

test("bases mínimas en UVT: compras desde 10 y servicios desde 2", () => {
  const goodsBelow = calculateInvoice([line({ unitPrice: 523739 })], { goods: true, services: true, fees: true, vat: false, ica: false, icaRate: 0 }, TAX_2026);
  assert.equal(goodsBelow.thresholds.goods, 523740);
  assert.equal(goodsBelow.ret.goods, 0);
  const goodsAt = calculateInvoice([line({ unitPrice: 523740 })], { goods: true, services: false, fees: false, vat: false, ica: false, icaRate: 0 }, TAX_2026);
  assert.equal(goodsAt.ret.goods, 13094); // 13.093,5 → 13.094
  const servBelow = calculateInvoice([line({ kind: "servicio", withholding: "servicios", unitPrice: 104747 })], { goods: false, services: true, fees: false, vat: false, ica: false, icaRate: 0 }, TAX_2026);
  assert.equal(servBelow.ret.services, 0);
  const servAt = calculateInvoice([line({ kind: "servicio", withholding: "servicios", unitPrice: 104748 })], { goods: false, services: true, fees: false, vat: false, ica: false, icaRate: 0 }, TAX_2026);
  assert.equal(servAt.ret.services, 4190);
  const fees = calculateInvoice([line({ kind: "servicio", withholding: "honorarios", unitPrice: 50000 })], { goods: false, services: false, fees: true, vat: false, ica: false, icaRate: 0 }, TAX_2026);
  assert.equal(fees.ret.fees, 5500);
});

test("ReteIVA para gran contribuyente y ReteICA por mil", () => {
  const ls = [line({ quantity: 4, unitPrice: 250000 })];
  const pre = calculateInvoice(ls, { goods: false, services: false, fees: false, vat: false, ica: false, icaRate: 0 }, TAX_2026);
  const choice = suggestRetentions({ withholdsIncome: true, responsibilities: ["O-13"] }, pre.bases, pre.vat, TAX_2026, 9.66);
  assert.equal(choice.vat, true);
  const c = calculateInvoice(ls, { ...choice, ica: true }, TAX_2026);
  assert.equal(c.ret.goods, 25000);
  assert.equal(c.ret.vat, 28500); // 15 % de 190.000
  assert.equal(c.ret.ica, 9660); // 9,66 por mil de 1.000.000
  assert.equal(c.net, 1190000 - 25000 - 28500 - 9660);
  const rows = invoiceEntry(c, "Constructora Palmar SAS");
  assert.equal(rows.reduce((s, r) => s + r.debit - r.credit, 0), 0);
});

test("cantidades con decimales y descuentos: redondeo a pesos sin errores de coma flotante", () => {
  assert.deepEqual(lineAmounts({ quantity: 2.5, unitPrice: 18500, discountPct: 7.5, vat: "19" }), {
    gross: 46250, discount: 3469, base: 42781, vatAmount: 8128, total: 50909,
  });
  assert.deepEqual(lineAmounts({ quantity: 0.333, unitPrice: 30000, discountPct: 0, vat: "5" }), {
    gross: 9990, discount: 0, base: 9990, vatAmount: 500, total: 10490,
  });
  assert.equal(lineAmounts({ quantity: 3, unitPrice: 10000, discountPct: 0, vat: "excluido" }).vatAmount, 0);
});

test("consecutivo, edades de cartera y estado de la factura", () => {
  assert.equal(nextInvoiceNumber("FE 1047"), "FE 1048");
  assert.equal(nextInvoiceNumber("FV-0099"), "FV-0100");
  assert.equal(nextInvoiceNumber("SETT9"), "SETT10");
  assert.equal(nextInvoiceNumber("SIN NUMERO"), "");
  assert.equal(nextInvoiceNumber(null), "");
  assert.deepEqual([0, 1, 30, 31, 60, 61, 90, 91, -5].map(agingBucket), [0, 1, 1, 2, 2, 3, 3, 4, 0]);
  assert.equal(daysBetween("2026-08-17", "2026-11-21"), 96);
  const today = "2026-11-21";
  assert.equal(invoiceState({ status: "posted", net_total: 100, paid: 0, due_date: "2026-11-20" }, today), "due");
  assert.equal(invoiceState({ status: "posted", net_total: 100, paid: 40, due_date: "2026-11-30" }, today), "partial");
  assert.equal(invoiceState({ status: "posted", net_total: 100, paid: 100, due_date: "2026-11-01" }, today), "paid");
  assert.equal(invoiceState({ status: "voided", net_total: 100, paid: 0, due_date: "2026-11-01" }, today), "void");
  assert.equal(invoiceState({ status: "written_off", net_total: 100, paid: 0, due_date: "2026-01-01" }, today), "written_off");
});

test("cobro: se aplica primero a las facturas más antiguas", () => {
  const inv = [
    { id: "b", due_date: "2026-10-02", issue_date: "2026-09-02", balance: 990250 },
    { id: "a", due_date: "2026-09-13", issue_date: "2026-08-14", balance: 530000 },
    { id: "c", due_date: "2026-11-05", issue_date: "2026-10-06", balance: 1514500 },
    { id: "d", due_date: "2026-12-04", issue_date: "2026-11-04", balance: 3378500 },
  ];
  assert.deepEqual(allocateOldestFirst(inv, 3034750), { a: 530000, b: 990250, c: 1514500, d: 0 });
  assert.deepEqual(allocateOldestFirst(inv, 1000000), { a: 530000, b: 470000, c: 0, d: 0 });
});

test("tramo del deterioro por días de vencida (3, 6 y 12 meses)", () => {
  assert.equal(impairmentBand(0), 0);
  assert.equal(impairmentBand(90), 0);
  assert.equal(impairmentBand(91), 1);
  assert.equal(impairmentBand(180), 1);
  assert.equal(impairmentBand(181), 2);
  assert.equal(impairmentBand(365), 2);
  assert.equal(impairmentBand(366), 3);
});

test("asiento del castigo: usa el deterioro y el resto va al gasto", () => {
  const rows = writeOffEntry(8432150, 421608, "Cliente");
  assert.deepEqual(
    rows.map((r) => [r.code, r.debit, r.credit]),
    [["139905", 421608, 0], ["519910", 8010542, 0], ["130505", 0, 8432150]],
  );
  // Si el deterioro supera el saldo, el exceso vuelve como ingreso
  const over = writeOffEntry(207180, 410718, "");
  assert.deepEqual(over.map((r) => [r.code, r.debit, r.credit]), [["139905", 410718, 0], ["130505", 0, 207180], ["425035", 0, 203538]]);
  const sum = (k: "debit" | "credit") => over.reduce((s, r) => s + r[k], 0);
  assert.equal(sum("debit"), sum("credit"));
});

test("asiento del deterioro: sube al gasto, baja como ingreso", () => {
  assert.deepEqual(impairmentEntry(1000, 0).map((r) => [r.code, r.debit, r.credit]), [["519910", 1000, 0], ["139905", 0, 1000]]);
  assert.deepEqual(impairmentEntry(0, 400).map((r) => [r.code, r.debit, r.credit]), [["139905", 400, 0], ["425035", 0, 400]]);
  const mixed = impairmentEntry(100, 30);
  assert.deepEqual(mixed.map((r) => [r.code, r.debit, r.credit]), [["519910", 100, 0], ["139905", 0, 70], ["425035", 0, 30]]);
  assert.deepEqual(impairmentEntry(0, 0), []);
});
