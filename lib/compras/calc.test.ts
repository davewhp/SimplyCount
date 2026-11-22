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

const UVT = 52_374;
const resma: PurchaseLineInput = {
  lineType: "inventario", productId: "p1", accountCode: "1435", accountName: "", description: "Resma",
  withholding: "compras", quantity: 300, unitPrice: 11_200, discountPct: 0, vat: "19",
};
const flete: PurchaseLineInput = {
  lineType: "gasto", productId: null, accountCode: "513550", accountName: "Transporte, fletes y acarreos", description: "Flete",
  withholding: "servicios", quantity: 1, unitPrice: 180_000, discountPct: 0, vat: "19",
};

test("factura de proveedor con mercancía y flete: igual que la base de datos", () => {
  const pre = calculatePurchase([resma, flete], NO_PURCHASE_RET, UVT);
  const choice = suggestPurchaseRetentions({ responsibilities: [], vatResponsible: true }, { withholdingAgent: true, largeTaxpayer: false }, pre.bases, pre.vat, UVT);
  const c = calculatePurchase([resma, flete], choice, UVT);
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
  const pre = calculatePurchase([small], NO_PURCHASE_RET, UVT);
  assert.equal(suggestPurchaseRetentions({ responsibilities: [], vatResponsible: true }, { withholdingAgent: true, largeTaxpayer: false }, pre.bases, pre.vat, UVT).services, false);
  const big = calculatePurchase([resma], NO_PURCHASE_RET, UVT);
  assert.equal(suggestPurchaseRetentions({ responsibilities: ["O-15"], vatResponsible: true }, { withholdingAgent: true, largeTaxpayer: false }, big.bases, big.vat, UVT).goods, false);
});

test("si la empresa no es responsable de IVA, el IVA va al costo", () => {
  const c = calculatePurchase([resma], NO_PURCHASE_RET, UVT, false);
  assert.equal(c.stock, 3_360_000 + 638_400);
  assert.equal(purchaseEntry(c, "X").some((r) => r.code === "2408"), false);
});

test("estados y periodos de IVA", () => {
  assert.equal(purchaseState({ status: "posted", net_total: 100, paid: 0, due_date: "2026-11-01" }, "2026-11-22"), "due");
  assert.equal(purchaseState({ status: "posted", net_total: 100, paid: 100, due_date: "2026-11-01" }, "2026-11-22"), "paid");
  assert.deepEqual(vatPeriods(2026, "cuatrimestral").map((p) => p.from), ["2026-01-01", "2026-05-01", "2026-09-01"]);
  assert.equal(vatPeriods(2026, "bimestral")[0].to, "2026-02-28");
});
