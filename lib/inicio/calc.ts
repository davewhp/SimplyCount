// Inicio a tu medida: cuentas y textos de los tableros (sin consultas, para poder probarlos).

const MON = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86400000);
}

// «12 % más que al 27 de octubre»: contra el mes anterior hasta el mismo día, para no comparar medio mes con uno entero
export function comparacion(actual: number, antes: number, dia: number, mes: string): { text: string; dir: -1 | 0 | 1 } | null {
  if (!(antes > 0)) return null;
  const pct = Math.round(((actual - antes) / antes) * 100);
  if (pct === 0) return { text: `Igual que al ${dia} de ${mes}`, dir: 0 };
  return { text: `${Math.abs(pct).toLocaleString("es-CO")} % ${pct > 0 ? "más" : "menos"} que al ${dia} de ${mes}`, dir: pct > 0 ? 1 : -1 };
}

// Cuándo vence algo, contado desde hoy
export function venceTexto(due: string, today: string): { text: string; late: boolean } {
  const d = diasEntre(today, due);
  if (d < 0) return { text: d === -1 ? "Venció ayer" : `Venció hace ${-d} días`, late: true };
  if (d === 0) return { text: "Vence hoy", late: false };
  if (d === 1) return { text: "Vence mañana", late: false };
  if (d <= 14) return { text: `Vence en ${d} días`, late: false };
  return { text: `Vence el ${Number(due.slice(8, 10))} ${MON[Number(due.slice(5, 7)) - 1]}`, late: false };
}

// En qué se va la plata: los gastos de administración (51) y de ventas (52) van juntos por concepto
export function grupoGasto(code: string, name: string): { key: string; label: string } {
  if (code.startsWith("6")) return { key: "6", label: "Costo de lo vendido" };
  if (code.startsWith("7")) return { key: "7", label: "Costos de producción" };
  if (code.startsWith("54")) return { key: "54", label: "Impuesto de renta" };
  if (code === "5305") return { key: code, label: "Gastos financieros" };
  if (code.startsWith("51") || code.startsWith("52")) return { key: `5x${code.slice(2, 4)}`, label: name };
  return { key: code, label: name };
}

export function agruparGastos(rows: { code: string; name: string; amount: number }[], top = 6): { label: string; amount: number }[] {
  const groups = new Map<string, { label: string; amount: number }>();
  for (const r of rows) {
    const g = grupoGasto(r.code, r.name);
    const cur = groups.get(g.key);
    if (cur) cur.amount += Number(r.amount);
    else groups.set(g.key, { label: g.label, amount: Number(r.amount) });
  }
  const list = [...groups.values()].filter((g) => g.amount > 0).sort((a, b) => b.amount - a.amount);
  if (list.length <= top + 1) return list;
  return [...list.slice(0, top), { label: "Otros", amount: sum(list.slice(top).map((g) => g.amount)) }];
}
