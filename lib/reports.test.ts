import { test } from "node:test";
import assert from "node:assert/strict";
import { closing, incomeStatement, opening, rollup, type TbRow } from "./reports";

const row = (account_id: string, code: string, d: number, c: number): TbRow => ({ account_id, code, name: `Cuenta ${code}`, total_debit: d, total_credit: c });

test("agrupa por niveles con saldo anterior y movimientos del periodo", () => {
  const before = [row("a", "110505", 100, 0), row("b", "130505", 0, 0), row("c", "413524", 0, 100), row("d", "1399", 0, 0)];
  const to = [row("a", "110505", 400, 50), row("b", "130505", 300, 0), row("c", "413524", 0, 650), row("d", "1399", 0, 20)];
  const nodes = rollup(to, before, { "11": "Disponible", "1105": "Caja" });
  const cls1 = nodes.find((n) => n.code === "1")!;
  assert.equal(opening(cls1), 100);
  assert.equal(cls1.d, 600);
  assert.equal(cls1.c, 70);
  assert.equal(closing(cls1), 630); // 350 caja + 300 clientes − 20 deterioro
  assert.equal(nodes.find((n) => n.code === "11")!.name, "Disponible");
  assert.equal(nodes.find((n) => n.code === "110505")!.accountId, "a");
  assert.equal(nodes.find((n) => n.code === "1105")!.accountId, undefined);
  const cls4 = nodes.find((n) => n.code === "4")!;
  assert.equal(closing(cls4), 650);
  assert.equal(opening(cls4), 100);
  // débitos = créditos en el periodo
  const roots = nodes.filter((n) => n.level === 1);
  assert.equal(roots.reduce((s, n) => s + n.d, 0), 600);
  assert.equal(roots.reduce((s, n) => s + n.c, 0), 620);
});

test("estado de resultados por función", () => {
  const to = [row("i", "413524", 0, 1000), row("k", "613524", 600, 0), row("g", "513530", 100, 0), row("v", "523560", 50, 0), row("n", "421005", 0, 20), row("f", "530505", 10, 0), row("r", "540505", 80, 0)];
  const pnl = incomeStatement(rollup(to, null, {}), 4);
  assert.deepEqual(pnl.map((b) => b.total), [400, 250, 260, 180]);
  assert.equal(pnl[0].lines[1].detail[0].code, "6135");
});
