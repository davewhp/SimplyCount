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
// Grupos y cuentas del PUC (Decreto 2650 de 1993) para los que a veces no hay nombre en la empresa ni en la
// plantilla: así un grupo nunca aparece solo con su número
export const PUC_NAMES: Record<string, string> = {
  "11": "Disponible",
  "12": "Inversiones",
  "13": "Deudores",
  "14": "Inventarios",
  "15": "Propiedades, planta y equipo",
  "16": "Intangibles",
  "17": "Diferidos",
  "18": "Otros activos",
  "19": "Valorizaciones",
  "21": "Obligaciones financieras",
  "22": "Proveedores",
  "23": "Cuentas por pagar",
  "24": "Impuestos, gravámenes y tasas",
  "25": "Obligaciones laborales",
  "26": "Pasivos estimados y provisiones",
  "27": "Diferidos",
  "28": "Otros pasivos",
  "29": "Bonos y papeles comerciales",
  "31": "Capital social",
  "32": "Superávit de capital",
  "33": "Reservas",
  "34": "Revalorización del patrimonio",
  "36": "Resultados del ejercicio",
  "37": "Resultados de ejercicios anteriores",
  "38": "Superávit por valorizaciones",
  "41": "Operacionales",
  "42": "No operacionales",
  "51": "Operacionales de administración",
  "52": "Operacionales de ventas",
  "53": "No operacionales",
  "54": "Impuesto de renta y complementarios",
  "59": "Ganancias y pérdidas",
  "61": "Costo de ventas y de prestación de servicios",
  "62": "Compras",
  "71": "Materia prima",
  "72": "Mano de obra directa",
  "73": "Costos indirectos",
  "74": "Contratos de servicios",
  "1105": "Caja",
  "1110": "Bancos",
  "1120": "Cuentas de ahorro",
  "1125": "Fondos",
  "1305": "Clientes",
  "1330": "Anticipos y avances",
  "1355": "Anticipo de impuestos y contribuciones o saldos a favor",
  "1365": "Cuentas por cobrar a trabajadores",
  "1380": "Deudores varios",
  "1399": "Deterioro de cartera (cuenta correctora)",
  "1435": "Mercancías no fabricadas por la empresa",
  "1524": "Equipo de oficina",
  "1528": "Equipo de computación y comunicación",
  "1540": "Flota y equipo de transporte",
  "1592": "Depreciación acumulada (cuenta correctora)",
  "2105": "Bancos nacionales",
  "2205": "Proveedores nacionales",
  "2335": "Costos y gastos por pagar",
  "2365": "Retención en la fuente",
  "2367": "Impuesto a las ventas retenido",
  "2368": "Impuesto de industria y comercio retenido",
  "2370": "Retenciones y aportes de nómina",
  "2380": "Acreedores varios",
  "2404": "De renta y complementarios",
  "2408": "Impuesto sobre las ventas por pagar",
  "2412": "De industria y comercio",
  "2505": "Salarios por pagar",
  "2510": "Cesantías consolidadas",
  "2515": "Intereses sobre cesantías",
  "2520": "Prima de servicios",
  "2525": "Vacaciones consolidadas",
  "2610": "Para obligaciones laborales",
  "2805": "Anticipos y avances recibidos",
  "3105": "Capital suscrito y pagado",
  "3605": "Utilidad del ejercicio",
  "3610": "Pérdida del ejercicio",
  "3705": "Utilidades acumuladas",
  "3710": "Pérdidas acumuladas",
  "4135": "Comercio al por mayor y al por menor",
  "4155": "Actividades inmobiliarias, empresariales y de alquiler",
  "4175": "Devoluciones en ventas",
  "4210": "Financieros",
  "4250": "Recuperaciones",
  "4295": "Diversos",
  "5105": "Gastos de personal",
  "5110": "Honorarios",
  "5115": "Impuestos",
  "5120": "Arrendamientos",
  "5130": "Seguros",
  "5135": "Servicios",
  "5140": "Gastos legales",
  "5145": "Mantenimiento y reparaciones",
  "5150": "Adecuación e instalación",
  "5155": "Gastos de viaje",
  "5160": "Depreciaciones",
  "5165": "Amortizaciones",
  "5195": "Diversos",
  "5199": "Deterioro y provisiones",
  "5205": "Gastos de personal",
  "5235": "Servicios",
  "5305": "Financieros",
  "5315": "Gastos extraordinarios",
  "5405": "Impuesto de renta y complementarios",
  "6135": "Comercio al por mayor y al por menor",
  // Subcuentas de uso diario
  "110505": "Caja general",
  "110510": "Cajas menores",
  "111005": "Moneda nacional",
  "111010": "Moneda extranjera",
  "112005": "Bancos",
  "112010": "Corporaciones de ahorro y vivienda",
  "130505": "Nacionales",
  "130510": "Del exterior",
  "135515": "Retención en la fuente",
  "135517": "Impuesto a las ventas retenido",
  "135518": "Impuesto de industria y comercio retenido",
  "220505": "Nacionales",
  "220510": "Del exterior",
  "236505": "Salarios y pagos laborales",
  "236515": "Honorarios",
  "236525": "Servicios",
  "236530": "Arrendamientos",
  "236540": "Compras",
  "237005": "Aportes a entidades promotoras de salud (EPS)",
  "237006": "Aportes a administradoras de riesgos laborales (ARL)",
  "237010": "Aportes al ICBF, SENA y cajas de compensación",
  "238030": "Fondos de cesantías y pensiones",
  "250505": "Salarios por pagar",
  "360505": "Utilidad del ejercicio",
  "510506": "Sueldos",
  "510515": "Horas extras y recargos",
  "510527": "Auxilio de transporte",
  "510530": "Cesantías",
  "510533": "Intereses sobre cesantías",
  "510536": "Prima de servicios",
  "510539": "Vacaciones",
  "510568": "Aportes a administradoras de riesgos laborales (ARL)",
  "510569": "Aportes a entidades promotoras de salud (EPS)",
  "510570": "Aportes a fondos de pensiones y cesantías",
  "510572": "Aportes a cajas de compensación familiar",
  "510575": "Aportes al ICBF",
  "510578": "Aportes al SENA",
  "513525": "Acueducto y alcantarillado",
  "513530": "Energía eléctrica",
  "513535": "Teléfono",
  "530505": "Gastos bancarios",
  "530515": "Comisiones",
  "530520": "Intereses",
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
  // Nombres de todas las cuentas de la empresa, también las de grupo que no tienen movimiento propio
  const own = new Map(to.filter((r) => r.name).map((r) => [r.code, r.name]));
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
      const n = nodes.get(code) ?? { code, name: names[code] ?? own.get(code) ?? PUC_NAMES[code] ?? CLASSES[code] ?? code, level: levelOf(code), prevD: 0, prevC: 0, d: 0, c: 0 };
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
