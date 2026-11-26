import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NO_PURCHASE_RET,
  calculatePurchase,
  purchaseEntry,
  purchaseState,
  suggestPurchaseRetentions,
  vatPeriods,
  type PurchaseLineInput,
} from "./calc";
import { SEED_TAX_TABLE } from "../tax/fixtures";
import { retentionOn } from "../tax/params";

// Reglas vigentes el 26 de noviembre de 2026 (Decreto 572: compras desde 10 UVT, servicios desde 2 UVT)
const TAX = retentionOn(SEED_TAX_TABLE, "2026-11-26").tax;
const resma: PurchaseLineInput = {
  lineType: "inventario", productId: "p1", accountCode: "1435", accountName: "", description: "Resma",
  withholding: "compras", quantity: 300, unitPrice: 11_200, discountPct: 0, vat: "19",
};
const flete: PurchaseLineInput = {
  lineType: "gasto", productId: null, accountCode: "513550", accountName: "Transporte, fletes y acarreos", description: "Flete",
  withholding: "servicios", quantity: 1, unitPrice: 180_000, discountPct: 0, vat: "19",
};

test("factura de proveedor con mercancía y flete: igual que la base de datos", () => {
  const pre = calculatePurchase([resma, flete], NO_PURCHASE_RET, TAX);
  const choice = suggestPurchaseRetentions({ responsibilities: [], vatResponsible: true }, { withholdingAgent: true, largeTaxpayer: false }, pre.bases, pre.vat, TAX);
  const c = calculatePurchase([resma, flete], choice, TAX);
  assert.equal(c.base, 3_540_000);
  assert.equal(c.vat, 672_600);
  assert.equal(c.ret.goods, 84_000);
  assert.equal(c.ret.services, 7_200);
  assert.equal(c.net, 4_121_400);
  assert.equal(c.stock, 3_360_000);
  const e = purchaseEntry(c, "Papeles del Norte SAS");
  assert.equal(e.reduce((s, r) => s + r.debit, 0), e.reduce((s, r) => s + r.credit, 0));
  assert.deepEqual(e.find((r) => r.code === "220505")?.credit, 4_121_400);
});

test("autorretenedor y bases mínimas: sin retención", () => {
  const small = { ...flete, unitPrice: 90_000 }; // menos de 2 UVT
  const pre = calculatePurchase([small], NO_PURCHASE_RET, TAX);
  assert.equal(suggestPurchaseRetentions({ responsibilities: [], vatResponsible: true }, { withholdingAgent: true, largeTaxpayer: false }, pre.bases, pre.vat, TAX).services, false);
  const big = calculatePurchase([resma], NO_PURCHASE_RET, TAX);
  assert.equal(suggestPurchaseRetentions({ responsibilities: ["O-15"], vatResponsible: true }, { withholdingAgent: true, largeTaxpayer: false }, big.bases, big.vat, TAX).goods, false);
});

test("si la empresa no es responsable de IVA, el IVA va al costo", () => {
  const c = calculatePurchase([resma], NO_PURCHASE_RET, TAX, false);
  assert.equal(c.stock, 3_360_000 + 638_400);
  assert.equal(purchaseEntry(c, "X").some((r) => r.code === "2408"), false);
});

test("estados y periodos de IVA", () => {
  assert.equal(purchaseState({ status: "posted", net_total: 100, paid: 0, due_date: "2026-11-01" }, "2026-11-22"), "due");
  assert.equal(purchaseState({ status: "posted", net_total: 100, paid: 100, due_date: "2026-11-01" }, "2026-11-22"), "paid");
  assert.deepEqual(vatPeriods(2026, "cuatrimestral").map((p) => p.from), ["2026-01-01", "2026-05-01", "2026-09-01"]);
  assert.equal(vatPeriods(2026, "bimestral")[0].to, "2026-02-28");
});

test("compra durante la suspensión del Decreto 572: vuelven las bases anteriores", () => {
  // 8 de mayo a 30 de junio de 2026: servicios desde 4 UVT; el 1 de julio vuelve a 2 UVT
  const servicio = { ...flete, unitPrice: 150_000 }; // entre 2 y 4 UVT
  const enJunio = retentionOn(SEED_TAX_TABLE, "2026-06-15").tax;
  const enJulio = retentionOn(SEED_TAX_TABLE, "2026-07-01").tax;
  const all = { ...NO_PURCHASE_RET, services: true };
  assert.equal(calculatePurchase([servicio], all, enJunio).ret.services, 0);
  assert.equal(calculatePurchase([servicio], all, enJulio).ret.services, 6_000);
});
