// Formatos de cifras en pesos colombianos

const moneyFmt = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
const compactFmt = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  notation: "compact",
  maximumFractionDigits: 1,
});

export const money = (n: number) => moneyFmt.format(Math.round(n || 0));
export const compactMoney = (n: number) => compactFmt.format(n || 0);
export const percent = (n: number) => `${(n * 100).toLocaleString("es-CO", { maximumFractionDigits: 1 })} %`;
