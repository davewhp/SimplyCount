import { test } from "node:test";
import assert from "node:assert/strict";
import { breakEven, companyStatus, fillMonths, hundred, insights, millions, openMonthOf, periodRange, pct, pl, type ClientRow, type MonthRow, type ProductRow } from "./rentabilidad";

// Cifras de la demo: Comercializadora Caribe SAS (comercio) y Andina Servicios Digitales SAS (servicios), mayo a noviembre de 2026
const ROWS: MonthRow[] = [{"company_id": "caribe", "month": "2026-05", "sales": 91464100.0, "other_income": 133000.0, "cost": 54703170.11, "admin": 35011385.0, "selling": 0, "other_expenses": 57000.0, "income_tax": 0, "depreciation": 0, "impairment": 0}, {"company_id": "caribe", "month": "2026-06", "sales": 97675900.0, "other_income": 125000.0, "cost": 60241274.58, "admin": 33766705.0, "selling": 0, "other_expenses": 57000.0, "income_tax": 0, "depreciation": 0, "impairment": 0}, {"company_id": "caribe", "month": "2026-07", "sales": 100341050.0, "other_income": 103000.0, "cost": 60187681.25, "admin": 34518845.0, "selling": 0, "other_expenses": 47000.0, "income_tax": 0, "depreciation": 0, "impairment": 0}, {"company_id": "caribe", "month": "2026-08", "sales": 121216650.0, "other_income": 127000.0, "cost": 75205345.8, "admin": 33919636.0, "selling": 0, "other_expenses": 41000.0, "income_tax": 0, "depreciation": 0, "impairment": 0}, {"company_id": "caribe", "month": "2026-09", "sales": 124516850.0, "other_income": 138000.0, "cost": 77309270.25, "admin": 35351874.0, "selling": 0, "other_expenses": 54000.0, "income_tax": 0, "depreciation": 0, "impairment": 648312}, {"company_id": "caribe", "month": "2026-10", "sales": 125364250.0, "other_income": 111000.0, "cost": 76961428.24, "admin": 48782286.0, "selling": 0, "other_expenses": 41000.0, "income_tax": 0, "depreciation": 0, "impairment": 14960721}, {"company_id": "caribe", "month": "2026-11", "sales": 106406200.0, "other_income": 2000000.0, "cost": 65187658.0, "admin": 11946000.0, "selling": 0, "other_expenses": 0, "income_tax": 0, "depreciation": 0, "impairment": 0}, {"company_id": "andina", "month": "2026-05", "sales": 46920000.0, "other_income": 0, "cost": 0, "admin": 39329154.0, "selling": 0, "other_expenses": 28000.0, "income_tax": 0, "depreciation": 0, "impairment": 0}, {"company_id": "andina", "month": "2026-06", "sales": 53520000.0, "other_income": 0, "cost": 0, "admin": 37409245.0, "selling": 0, "other_expenses": 33000.0, "income_tax": 0, "depreciation": 0, "impairment": 0}, {"company_id": "andina", "month": "2026-07", "sales": 54470000.0, "other_income": 0, "cost": 0, "admin": 39083154.0, "selling": 0, "other_expenses": 42000.0, "income_tax": 0, "depreciation": 0, "impairment": 0}, {"company_id": "andina", "month": "2026-08", "sales": 54780000.0, "other_income": 0, "cost": 0, "admin": 36921002.0, "selling": 0, "other_expenses": 41000.0, "income_tax": 0, "depreciation": 0, "impairment": 0}, {"company_id": "andina", "month": "2026-09", "sales": 58140000.0, "other_income": 0, "cost": 0, "admin": 41097729.0, "selling": 0, "other_expenses": 43000.0, "income_tax": 0, "depreciation": 0, "impairment": 0}, {"company_id": "andina", "month": "2026-10", "sales": 63950000.0, "other_income": 0, "cost": 0, "admin": 44455703.0, "selling": 0, "other_expenses": 39000.0, "income_tax": 0, "depreciation": 0, "impairment": 0}, {"company_id": "andina", "month": "2026-11", "sales": 46280000.0, "other_income": 0, "cost": 0, "admin": 7653000.0, "selling": 0, "other_expenses": 0, "income_tax": 0, "depreciation": 0, "impairment": 0}];
const PRODUCTS: ProductRow[] = [{"product_id": "p0", "name": "Silla ergonómica de oficina", "code": "MOB-003", "kind": "producto", "quantity": 353.0, "sales": 231159500.0, "cost": 151749004.05, "invoices": 1}, {"product_id": "p1", "name": "Resma papel carta 75 g", "code": "PAP-001", "kind": "producto", "quantity": 9977.0, "sales": 184574500.0, "cost": 111435714.82, "invoices": 1}, {"product_id": "p2", "name": "Escritorio en L", "code": "MOB-008", "kind": "producto", "quantity": 95.0, "sales": 114562500.0, "cost": 68852480.0, "invoices": 1}, {"product_id": "p3", "name": "Tóner láser negro (1.600 hojas)", "code": "TON-014", "kind": "producto", "quantity": 460.0, "sales": 112700000.0, "cost": 67262900.0, "invoices": 1}, {"product_id": "p4", "name": "Café molido 500 g", "code": "CAF-002", "kind": "producto", "quantity": 2030.0, "sales": 44457000.0, "cost": 26660151.01, "invoices": 1}, {"product_id": "p5", "name": "Bolsas de basura × 100", "code": "ASE-012", "kind": "producto", "quantity": 1619.0, "sales": 46141500.0, "cost": 28699543.01, "invoices": 1}, {"product_id": "p6", "name": "Detergente industrial 20 L", "code": "ASE-007", "kind": "producto", "quantity": 265.0, "sales": 25440000.0, "cost": 15118896.03, "invoices": 1}, {"product_id": "p7", "name": "Mantenimiento de impresoras", "code": "SER-010", "kind": "servicio", "quantity": 53.0, "sales": 7950000.0, "cost": 0, "invoices": 1}];
const CLIENTS: ClientRow[] = [{"tercero_id": "t0", "name": "Ferretería El Puerto SAS", "invoices": 19, "sales": 188277050.0, "cost": 115335611.98, "receivable": 62003039.0}, {"tercero_id": "t1", "name": "Constructora Palmar SAS", "invoices": 15, "sales": 162543500.0, "cost": 101276915.66, "receivable": 99135239.0}, {"tercero_id": "t2", "name": "Distribuciones Mar Azul SAS", "invoices": 15, "sales": 138445500.0, "cost": 83641553.93, "receivable": 47561241.0}, {"tercero_id": "t3", "name": "Hotel Brisas del Río SAS", "invoices": 9, "sales": 101805450.0, "cost": 62055766.44, "receivable": 30818844.0}, {"tercero_id": "t4", "name": "Restaurante Sabor Costeño SAS", "invoices": 7, "sales": 68611450.0, "cost": 42638454.68, "receivable": 27891000.0}, {"tercero_id": "t5", "name": "Colegio Los Almendros SAS", "invoices": 6, "sales": 59559000.0, "cost": 37010855.03, "receivable": 14734497.0}, {"tercero_id": "t6", "name": "Clínica Dental Sonrisa SAS", "invoices": 7, "sales": 43279750.0, "cost": 25276598.51, "receivable": 0}, {"tercero_id": "t7", "name": "María Fernanda Ruiz", "invoices": 3, "sales": 4463300.0, "cost": 2542932.69, "receivable": 0}];
const caribe = ROWS.filter((r) => r.company_id === "caribe");
const andina = ROWS.filter((r) => r.company_id === "andina");
const close = (a: number, b: number, tol = 0.6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

test("estado de resultados y márgenes del año", () => {
  const p = pl(caribe);
  close(p.sales, 766985000);
  close(p.gross, 297189172, 1);
  close(p.operating, 63892441, 1);
  close(p.net, 66332441, 1);
  assert.equal(pct(p.grossMargin), "38,7 %");
  assert.equal(pct(p.operatingMargin), "8,3 %");
  assert.equal(pct(p.netMargin), "8,6 %");
  assert.equal(millions(p.net), "$ 66,3 M");
  assert.equal(pct(pl(andina).netMargin), "34,9 %");
  assert.equal(pl([]).netMargin, null);
});

test("periodos y meses en cero", () => {
  assert.deepEqual(periodRange("anio", "2026-11-23"), { from: "2026-01-01", to: "2026-11-23", months: ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"] });
  assert.equal(periodRange("3m", "2026-11-23").from, "2026-09-01");
  assert.equal(periodRange("12m", "2026-11-23").from, "2025-12-01");
  assert.equal(periodRange("12m", "2026-11-23").months.length, 12);
  assert.equal(periodRange("mes", "2027-01-05").from, "2027-01-01");
  assert.equal(periodRange("3m", "2027-01-05").from, "2026-11-01");
  const filled = fillMonths(caribe, periodRange("anio", "2026-11-23").months, "caribe");
  assert.equal(filled.length, 11);
  assert.equal(filled[0].sales, 0);
  assert.equal(filled[4].sales, 91464100);
  assert.equal(openMonthOf("2026-11-23", "2026-10-31"), "2026-11");
  assert.equal(openMonthOf("2026-11-23", "2026-11-30"), null);
  assert.equal(openMonthOf("2026-11-23", null), "2026-11");
});

test("de cada $ 100 que vendes", () => {
  const h = hundred(pl(caribe))!;
  const by = Object.fromEntries(h.map((x) => [x.key, x]));
  close(by.costo.value, -61.25, 0.01);
  close(by.gastos.value, -30.42, 0.01);
  close(by.otros.value, 0.32, 0.01);
  close(by.neta.value, 8.65, 0.01);
  close(by.costo.start, 38.75, 0.01);
  assert.equal(by.costo.end, 100);
  assert.equal(by.renta.tone, "none");
  assert.equal(by.neta.label, "Te quedan");
  assert.equal(hundred(pl([])), null);
});

test("punto de equilibrio con los meses completos", () => {
  const full = caribe.filter((m) => m.month !== "2026-11");
  const be = breakEven(pl(full), full.length)!;
  close(be.monthly / 1e6, 95.2, 0.05);
  close(be.average / 1e6, 110.1, 0.05);
  assert.equal(Math.round(be.over), 16);
  assert.equal(breakEven(pl([]), 0), null);
});

test("lo que vemos: pérdida de octubre, margen bajo, concentración, mes en curso y renta", () => {
  const list = insights({ months: caribe, openMonth: "2026-11", products: PRODUCTS, clients: CLIENTS });
  assert.deepEqual(list.map((i) => i.key), ["perdida", "margen-bajo", "concentracion", "en-curso", "renta"]);
  assert.equal(list[0].title, "Octubre cerró en pérdida: −$ 309.464");
  assert.match(list[0].detail, /14\.960\.721.*11,7 %/);
  assert.equal(list[1].title, "Silla ergonómica de oficina: el que más deja, con el margen más bajo");
  assert.equal(list[2].title, "3 clientes dejan el 64 % de tu utilidad bruta");
  // Sin productos a pérdida ni clientes: solo lo que aplica
  const andinaList = insights({ months: andina, openMonth: null });
  assert.deepEqual(andinaList.map((i) => i.key), ["renta"]);
  // Un producto vendido por debajo del costo pasa primero que el margen bajo
  const withLoss = [...PRODUCTS, { ...PRODUCTS[0], product_id: "x", name: "Archivador metálico", sales: 1000000, cost: 1200000 }];
  assert.equal(insights({ months: caribe, openMonth: null, products: withLoss })[1].key, "bajo-costo");
});

test("comparativo de empresas", () => {
  assert.deepEqual(companyStatus(pl(caribe)), { status: "ok", weight: { label: "Costo de ventas", per100: 61 } });
  assert.deepEqual(companyStatus(pl(andina)), { status: "ok", weight: { label: "Gastos de administración", per100: 65 } });
  const loss: MonthRow = { ...caribe[0], sales: 100, cost: 70, admin: 40, other_income: 0, other_expenses: 0 };
  assert.equal(companyStatus(pl([loss])).status, "loss");
  const low: MonthRow = { ...caribe[0], sales: 100, cost: 70, admin: 27, other_income: 0, other_expenses: 0 };
  assert.equal(companyStatus(pl([low])).status, "low");
  assert.equal(companyStatus(pl([])).status, "empty");
});
