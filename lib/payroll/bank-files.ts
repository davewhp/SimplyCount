// Archivos planos para pagar la nómina por el banco.
// - Bancolombia, formato PAB ("Formato 2003"): registro de control tipo 1 y detalle tipo 6, 264 posiciones.
// - Archivo genérico CSV con todos los datos del pago, para bancos sin formato implementado.
// Texto en ASCII (sin tildes ni ñ) y saltos de línea CRLF, como lo esperan los portales bancarios.

export type DocType = "CC" | "CE" | "TI" | "PA" | "PEP" | "PPT" | "NIT";
export type AccountType = "ahorros" | "corriente";

export type PaymentLine = {
  docType: DocType;
  docNumber: string;
  name: string;
  bankCode: string | null; // código de compensación (CENIT/ACH) de 4 dígitos
  bankName: string | null;
  accountType: AccountType | null;
  accountNumber: string | null;
  amount: number; // en pesos
  email?: string | null;
  reference?: string;
};

export type ExcludedLine = { line: PaymentLine; reason: string };

export type PabHeader = {
  payerNit: string; // solo dígitos (con o sin dígito de verificación, según el convenio)
  payerAccount: string; // cuenta Bancolombia a debitar
  payerAccountType: AccountType;
  purpose: string; // descripción del propósito, 10 caracteres
  sequence: string; // secuencia del envío en el día, 2 caracteres (A1, A2…)
  application: "I" | "M" | "N" | ""; // inmediata, medio día, noche o la configurada en el banco
  transmissionDate: string; // AAAA-MM-DD
  applicationDate: string; // AAAA-MM-DD
};

// Texto sin tildes, en mayúsculas y solo con caracteres seguros
export function asciiText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ñ/gi, "N")
    .toUpperCase()
    .replace(/[^A-Z0-9 .,\-@_]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const digits = (value: string) => value.replace(/\D/g, "");

function num(value: string | number, length: number, field: string): string {
  const d = digits(String(value));
  if (d.length > length) throw new Error(`${field}: tiene más de ${length} dígitos`);
  return d.padStart(length, "0");
}

function alpha(value: string, length: number): string {
  return asciiText(value).slice(0, length).padEnd(length, " ");
}

// Valor con 15 enteros y 2 decimales, sin separadores
function money(pesos: number): string {
  const cents = Math.round(pesos * 100);
  if (cents < 0) throw new Error("Valor negativo");
  return String(cents).padStart(17, "0");
}

const ymd = (iso: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Error(`Fecha inválida: ${iso}`);
  return iso.replace(/-/g, "");
};

const PAB_DOC: Partial<Record<DocType, string>> = { CC: "1", CE: "2", NIT: "3", TI: "4", PA: "5" };

// Valida cada pago; lo que no se puede pagar por archivo queda por fuera con su motivo
export function splitPayable(
  lines: PaymentLine[],
  opts: { requireDocTypes?: DocType[] } = {},
): { included: PaymentLine[]; excluded: ExcludedLine[] } {
  const included: PaymentLine[] = [];
  const excluded: ExcludedLine[] = [];
  for (const line of lines) {
    const account = digits(line.accountNumber ?? "");
    let reason: string | null = null;
    if (!(line.amount > 0)) reason = "el neto a pagar es cero";
    else if (!account) reason = "no tiene cuenta bancaria registrada";
    else if (account.length > 17) reason = "el número de cuenta tiene más de 17 dígitos";
    else if (!line.bankCode) reason = "su banco no tiene código de compensación";
    else if (!line.accountType) reason = "falta el tipo de cuenta";
    else if (digits(line.docNumber).length === 0 || line.docNumber.length > 15) reason = "documento inválido";
    else if (opts.requireDocTypes && !opts.requireDocTypes.includes(line.docType)) {
      reason = `el formato no admite el tipo de documento ${line.docType}`;
    }
    if (reason) excluded.push({ line, reason });
    else included.push(line);
  }
  return { included, excluded };
}

export function generatePab(header: PabHeader, lines: PaymentLine[]) {
  if (!/^[A-Za-z0-9]{2}$/.test(header.sequence)) {
    throw new Error("La secuencia debe tener exactamente 2 letras o números (por ejemplo A1)");
  }
  const { included, excluded } = splitPayable(lines, { requireDocTypes: ["CC", "CE", "NIT", "TI", "PA"] });
  if (included.length === 0) throw new Error("No hay pagos válidos para el archivo");

  const total = included.reduce((s, l) => s + l.amount, 0);
  const control =
    "1" +
    num(header.payerNit, 15, "NIT pagador") +
    (header.application || " ") +
    " ".repeat(15) +
    "225" + // clase de transacción: pago de nómina
    alpha(header.purpose || "NOMINA", 10) +
    ymd(header.transmissionDate) +
    header.sequence.toUpperCase() +
    ymd(header.applicationDate) +
    num(included.length, 6, "Número de registros") +
    "0".repeat(17) + // sumatoria de débitos: no aplica
    money(total) +
    num(header.payerAccount, 11, "Cuenta a debitar") +
    (header.payerAccountType === "ahorros" ? "S" : "D") +
    " ".repeat(149);

  const details = included.map((l) => {
    const savings = l.accountType === "ahorros";
    return (
      "6" +
      alpha(digits(l.docNumber), 15) +
      alpha(l.name, 30) +
      num(l.bankCode ?? "", 9, "Código del banco") +
      alpha(digits(l.accountNumber ?? ""), 17) +
      "S" + // indicador lugar de pago: "S" para abonos a cuenta
      (savings ? "37" : "27") + // abono a cuenta de ahorros / corriente
      money(l.amount) +
      ymd(header.applicationDate) +
      alpha(l.reference ?? "NOMINA", 21) +
      (PAB_DOC[l.docType] ?? "1") +
      "00000" + // oficina de entrega: no aplica para abonos
      " ".repeat(15) + // fax
      alpha((l.email ?? "").toLowerCase(), 80) +
      " ".repeat(15) + // identificación de quien reclama: solo para cheques
      " ".repeat(27)
    );
  });

  const records = [control, ...details];
  for (const rec of records) {
    if (rec.length !== 264) throw new Error(`Registro con longitud ${rec.length}, se esperaban 264`);
  }
  return { content: records.join("\r\n") + "\r\n", included, excluded, total };
}

// Nombre de archivo como lo genera el conversor de Bancolombia: PAB + NIT + fecha y hora
export function pabFileName(nit: string, now: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `PAB${digits(nit)}${stamp}.txt`;
}

// Archivo genérico: separado por punto y coma, con BOM para que Excel lea bien las tildes
export function generateGenericCsv(lines: PaymentLine[]) {
  const { included, excluded } = splitPayable(lines);
  const header = [
    "Tipo de documento",
    "Numero de documento",
    "Nombre",
    "Codigo del banco",
    "Banco",
    "Tipo de cuenta",
    "Numero de cuenta",
    "Valor",
    "Referencia",
    "Correo",
  ];
  const clean = (v: string) => v.replace(/[;\r\n"]/g, " ").trim();
  const rows = included.map((l) =>
    [
      l.docType,
      digits(l.docNumber),
      clean(l.name),
      l.bankCode ?? "",
      clean(l.bankName ?? ""),
      l.accountType === "ahorros" ? "Ahorros" : "Corriente",
      digits(l.accountNumber ?? ""),
      String(Math.round(l.amount)),
      clean(l.reference ?? ""),
      clean(l.email ?? ""),
    ].join(";"),
  );
  const total = included.reduce((s, l) => s + l.amount, 0);
  return { content: "﻿" + [header.join(";"), ...rows].join("\r\n") + "\r\n", included, excluded, total };
}

// Dígito de verificación del NIT (algoritmo de la DIAN)
export function nitCheckDigit(nit: string): number {
  const weights = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
  const d = digits(nit).split("").reverse();
  const sum = d.reduce((s, ch, i) => s + Number(ch) * weights[i], 0);
  const mod = sum % 11;
  return mod > 1 ? 11 - mod : mod;
}
