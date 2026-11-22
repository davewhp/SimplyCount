// Informes contables a partir del balance de prueba (RPC trial_balance): niveles del PUC, saldo anterior,
// movimientos del periodo y estado de resultados por función.

export type TbRow = { account_id: string; code: string; name: string; total_debit: number; total_credit: number };
export type Node = { code: string; name: string; level: number; prevD: number; prevC: number; d: number; c: number; accountId?: string };

export const CLASSES: Record<string, string> = {
  "1": "Activo",
  "2": "Pasivo",
  "3": "Patrimonio",
  "4": "Ingresos",
  "5": "Gastos",
  "6": "Costos de ventas",
  "7": "Costos de producción o de operación",
  "8": "Cuentas de orden deudoras",
  "9": "Cuentas de orden acreedoras",
};
export const LEVELS = [
  { len: 1, label: "Clase" },
  { len: 2, label: "Grupo" },
  { len: 4, label: "Cuenta" },
  { len: 6, label: "Subcuenta" },
  { len: 8, label: "Auxiliar" },
] as const;

const r2 = (n: number) => Math.round(n * 100) / 100;
export const debitClass = (code: string) => ["1", "5", "6", "7", "8"].includes(code[0]);
// Saldo según la naturaleza de la clase: activo, gastos y costos = débitos − créditos; pasivo, patrimonio e ingresos = créditos − débitos
export const natural = (code: string, d: number, c: number) => r2(debitClass(code) ? d - c : c - d);
export const levelOf = (code: string) => (code.length <= 1 ? 1 : code.length <= 2 ? 2 : code.length <= 4 ? 4 : code.length <= 6 ? 6 : 8);
export const opening = (n: Node) => natural(n.code, n.prevD, n.prevC);
export const closing = (n: Node) => natural(n.code, n.prevD + n.d, n.prevC + n.c);

/** Agrupa por niveles del PUC. `before` es el balance al día anterior al periodo (null: desde el inicio). */
export function rollup(to: TbRow[], before: TbRow[] | null, names: Record<string, string>): Node[] {
  const prev = new Map((before ?? []).map((r) => [r.account_id, r]));
  const nodes = new Map<string, Node>();
  for (const r of to) {
    const b = prev.get(r.account_id);
    const prevD = Number(b?.total_debit ?? 0);
    const prevC = Number(b?.total_credit ?? 0);
    const d = Number(r.total_debit) - prevD;
    const c = Number(r.total_credit) - prevC;
    if (!prevD && !prevC && !d && !c) continue;
    const prefixes = [1, 2, 4, 6].filter((len) => r.code.length >= len).map((len) => r.code.slice(0, len));
    if (!prefixes.includes(r.code)) prefixes.push(r.code);
    for (const code of prefixes) {
      const n = nodes.get(code) ?? { code, name: names[code] ?? CLASSES[code] ?? code, level: levelOf(code), prevD: 0, prevC: 0, d: 0, c: 0 };
      n.prevD = r2(n.prevD + prevD);
      n.prevC = r2(n.prevC + prevC);
      n.d = r2(n.d + d);
      n.c = r2(n.c + c);
      if (code === r.code) {
        n.accountId = r.account_id;
        n.name = r.name || n.name;
      }
      nodes.set(code, n);
    }
  }
  return [...nodes.values()].sort((a, b) => a.code.localeCompare(b.code));
}

/** Códigos de clase/grupo/cuenta sin nombre conocido (para pedirlos a la plantilla PUC). */
export function missingNames(rows: TbRow[], names: Record<string, string>) {
  const known = new Set(rows.map((r) => r.code));
  const need = new Set<string>();
  for (const r of rows) for (const len of [2, 4, 6]) if (r.code.length > len && !known.has(r.code.slice(0, len)) && !names[r.code.slice(0, len)]) need.add(r.code.slice(0, len));
  return [...need];
}

export type PnlLine = { key: string; label: string; sign: 1 | -1; codes: string[] };
export type PnlBlock = { key: string; label: string; total: number; lines: { line: PnlLine; amount: number; detail: Node[] }[] };

// Estado de resultados por función (estructura usual en Colombia)
export const PNL: { lines: PnlLine[]; subtotal: string }[] = [
  { lines: [{ key: "41", label: "Ingresos operacionales", sign: 1, codes: ["41"] }, { key: "6", label: "Costo de ventas", sign: -1, codes: ["6", "7"] }], subtotal: "Utilidad bruta" },
  { lines: [{ key: "51", label: "Gastos de administración", sign: -1, codes: ["51"] }, { key: "52", label: "Gastos de ventas", sign: -1, codes: ["52"] }], subtotal: "Utilidad operacional" },
  {
    lines: [
      { key: "42", label: "Ingresos no operacionales", sign: 1, codes: ["42", "43", "44", "45", "46", "47", "48", "49"] },
      { key: "53", label: "Gastos no operacionales", sign: -1, codes: ["53", "55", "56", "57", "58", "59"] },
    ],
    subtotal: "Utilidad antes de impuestos",
  },
  { lines: [{ key: "54", label: "Impuesto de renta y complementarios", sign: -1, codes: ["54"] }], subtotal: "Utilidad neta del periodo" },
];

/** Montos del periodo por línea (en positivo; el signo dice si suma o resta) y subtotales acumulados. */
export function incomeStatement(nodes: Node[], detailLevel: 2 | 4) {
  const amountOf = (n: Node) => (n.code[0] === "4" ? r2(n.c - n.d) : r2(n.d - n.c));
  let running = 0;
  return PNL.map((blk) => {
    const lines = blk.lines.map((line) => {
      const groups = nodes.filter((n) => n.level === (line.codes[0].length === 1 ? 1 : 2) && line.codes.includes(n.code));
      const amount = r2(groups.reduce((s, n) => s + amountOf(n), 0));
      const detail = nodes.filter((n) => n.level === detailLevel && n.level > line.codes[0].length && line.codes.some((c) => n.code.startsWith(c)) && amountOf(n) !== 0);
      running = r2(running + line.sign * amount);
      return { line, amount, detail: detail.map((n) => ({ ...n, d: amountOf(n), c: 0 })) };
    });
    return { label: blk.subtotal, lines, total: running };
  });
}
