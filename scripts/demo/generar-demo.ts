/*
 * Datos de demostración para mostrar SimplyCount a clientes.
 *
 * Genera un archivo SQL que llena DOS empresas completas para un usuario que ya existe:
 * configuración inicial, saldos iniciales, terceros, productos, facturas (pagadas, abonadas,
 * vencidas, de contado, anulada y en borrador), cobros (con anticipos y uno anulado), cartera por
 * edades, deterioro de cartera (dos cierres) y una factura castigada (con su recuperación en la
 * primera empresa), tesorería, compras y costo de ventas, nómina de seis meses con su pago y PILA, pagos de
 * retenciones e IVA, asientos (uno reversado y borradores), conciliación bancaria e invitaciones.
 * Las fechas son relativas al día en que se genera: los paneles siempre se ven al día. Todo se
 * registra con las mismas funciones que usa la app, así que los saldos cuadran como en la vida real.
 *
 * Uso:
 *   1) En Supabase: Authentication › Users › Add user › Create new user
 *      (correo y clave del usuario de demostración, con "Auto Confirm User" marcado).
 *   2) npm run demo -- demo@tuempresa.co
 *   3) npx supabase@latest db query --remote -f scripts/demo/salida/demo.sql
 *      (o pega el archivo en el SQL Editor del panel de Supabase y ejecútalo).
 *
 * Volver a ejecutarlo borra y recrea las empresas de demostración de ese usuario. Por seguridad
 * se detiene si el usuario tiene empresas que no son de demostración.
 *
 * Opciones: --hoy=AAAA-MM-DD genera la demo como si hoy fuera esa fecha; --detalle muestra los
 * saldos de tesorería (inicial, mínimo y final) de cada cuenta.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  NO_RETENTIONS,
  addDays,
  calculateInvoice,
  suggestRetentions,
  type InvoiceCalc,
  type InvoiceLineInput,
  type RetentionChoice,
} from "../../lib/ventas/calc";
import { calculatePayroll, emptyNovelties, type Novelties } from "../../lib/payroll/calc";
import { paramsFor } from "../../lib/payroll/params";
import { nitCheckDigit } from "../../lib/payroll/bank-files";

// ---------------------------------------------------------------------------------------------
// Argumentos y fechas
const args = process.argv.slice(2);
const email = args.find((a) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a));
const hoyArg = args.find((a) => /^--hoy=\d{4}-\d{2}-\d{2}$/.test(a))?.slice(6);
const detail = args.includes("--detalle");
if (!email) {
  console.error("Uso: npm run demo -- correo-del-usuario-demo@dominio.com");
  process.exit(1);
}
// Hoy en Bogotá (UTC-5), salvo que se indique otra fecha para pruebas
const today = hoyArg ?? new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const shift = (y: number, m: number, k: number): [number, number] => {
  const t = y * 12 + (m - 1) + k;
  return [Math.floor(t / 12), (t % 12) + 1];
};
const diffDays = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000); // b − a
const minD = (a: string, b: string) => (a < b ? a : b);
const maxD = (a: string, b: string) => (a > b ? a : b);
const SMMLV = paramsFor(today).smmlv; // quien gana el mínimo queda al día con el año de la demo
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const [ty, tm, td] = today.split("-").map(Number);
const yesterday = addDays(today, -1);
type Month = { y: number; m: number; start: string; end: string; last: string; current: boolean };
// Seis meses completos y el mes en curso (hasta hoy)
const months: Month[] = [];
for (let k = -6; k <= 0; k++) {
  const [y, m] = shift(ty, tm, k);
  const last = iso(y, m, daysIn(y, m));
  months.push({ y, m, start: iso(y, m, 1), end: k === 0 ? today : last, last, current: k === 0 });
}
const [cy, cm] = shift(ty, tm, -7);
const cutoff = iso(cy, cm, daysIn(cy, cm));
const dayOf = (mo: Month, day: number) => iso(mo.y, mo.m, Math.min(day, daysIn(mo.y, mo.m)));
const monthName = (mo: { y: number; m: number }) => `${MONTHS[mo.m - 1]} de ${mo.y}`;

// Aleatorio con semilla fija: la demo sale igual cada vez (solo cambian las fechas)
let seed = 20261121;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const between = (a: number, b: number) => Math.round(a + rnd() * (b - a));
const roundTo = (n: number, step: number) => Math.round(n / step) * step;
function weighted<T>(items: [T, number][]): T {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let x = rnd() * total;
  for (const [it, w] of items) {
    x -= w;
    if (x <= 0) return it;
  }
  return items[items.length - 1][0];
}

// ---------------------------------------------------------------------------------------------
// Escritura del SQL
const out: string[] = [];
const sql = (s: string) => out.push(s);
const note = (s: string) => out.push(`\n-- ${s}`);
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const d = (s: string) => `date ${q(s)}`;
const id = (k: string) => `pg_temp.idx(${q(k)})`;
const j = (v: unknown) => `pg_temp.j(${q(JSON.stringify(v))})`;
const acc = (c: string, code: string) => `pg_temp.acc(${q(c)}, ${q(code)})`;
const tacc = (k: string) => `pg_temp.tacc(${q(k)})`;
const concept = (code: string) => `(select id from public.movement_concepts where code = ${q(code)} and company_id is null)`;
const line = (account: string, debit: string | number, credit: string | number) =>
  `jsonb_build_object('account_id', ${account}, 'debit', ${debit}, 'credit', ${credit})`;

// ---------------------------------------------------------------------------------------------
// Modelo de las empresas
type Kind = "producto" | "servicio";
type Vat = "19" | "5" | "exento" | "excluido";
type Withholding = "compras" | "servicios" | "honorarios" | "ninguna";
type Tercero = {
  key: string;
  name: string;
  natural?: boolean;
  doc: string;
  customer?: boolean;
  supplier?: boolean;
  vatResponsible?: boolean;
  resp?: string[];
  withholds?: boolean;
  email: string;
  phone: string;
  address: string;
  city: string;
  term: number;
  ica?: number; // tarifa de ReteICA por mil que practica este cliente
  weight?: number; // qué tanto compra
  cash?: number; // probabilidad de compra de contado
  slow?: boolean; // paga tarde
  groupPays?: boolean; // paga varias facturas en un solo cobro al mes
};
type Product = {
  key: string;
  kind: Kind;
  name: string;
  code: string;
  unit: string;
  price: number;
  vat: Vat;
  withholding: Withholding;
  income: string;
  qty: [number, number];
  weight: number;
};
type Employee = {
  key: string;
  first: string;
  last: string;
  doc: string;
  position: string;
  hire: string;
  salary: number;
  transport: boolean;
  arl: number;
  eps: string;
  pension: string;
  severance: string;
  ccf: string;
  bank: string;
  accType: "ahorros" | "corriente";
  account: string;
  email: string;
  commissions?: [number, number];
  overtime?: boolean;
};
type Treasury = { key: string; kind: "caja" | "banco" | "ahorros" | "billetera"; bank?: string; name: string; last4?: string; balance: number };
type Expense = { day: number; concept: string; tr: string; desc: string; range: [number, number] };
type Company = {
  key: string;
  name: string;
  nit: string;
  prefix: string;
  firstNumber: number;
  treasury: Treasury[];
  bank: string; // cuenta principal: cobros, nómina y conciliación
  savings?: string; // cuenta de ahorros: recibe los rendimientos (y el cobro que se registró ahí por error)
  cashBox: string;
  otherBalances: { code: string; amount: number }[];
  terceros: Tercero[];
  products: Product[];
  employees: Employee[];
  perMonth: number[]; // facturas por mes (seis meses completos y el actual)
  revenue: [number, number]; // ventas del mes sin IVA: la meta del primer mes y la del último (el negocio crece)
  expenses: Expense[];
  purchases?: { rate: number; costRate: number; suppliers: string[] }; // compras y costo de ventas (comercio)
  openingInvoices: { client: string; daysBefore: number; lines: [string, number][] }[];
  advanceClient?: string;
  openAdvance?: { client: string; amount: number; daysAgo: number; ref: string }; // anticipo que queda como saldo a favor
  voidedReceipt?: boolean; // un cobro registrado en la cuenta equivocada y anulado
  // Cartera de difícil cobro: la factura más antigua del cliente se castiga (con un abono antes y,
  // si se indica, una recuperación este mes); sus otras facturas vencidas llevan deterioro individual
  writeOff?: { client: string; reason: string; support: string; abonoPct?: number; individualPct?: number; recovery?: { amount: number; ref: string } };
  walkIn?: string; // cliente de la venta de contado de hoy
  invite: { email: string; role: "accountant" | "viewer" };
};

const c1: Company = {
  key: "c1",
  name: "Comercializadora Caribe SAS",
  nit: "999000101",
  prefix: "FE",
  firstNumber: 1001,
  treasury: [
    { key: "caja", kind: "caja", name: "Caja general", balance: 3_000_000 },
    { key: "banco", kind: "banco", bank: "Bancolombia", name: "Bancolombia corriente", last4: "4521", balance: 85_000_000 },
    { key: "ahorros", kind: "ahorros", bank: "Davivienda", name: "Davivienda ahorros", last4: "7788", balance: 40_000_000 },
    { key: "nequi", kind: "billetera", bank: "Nequi", name: "Nequi empresa", last4: "3012", balance: 1_200_000 },
  ],
  bank: "banco",
  savings: "ahorros",
  cashBox: "caja",
  otherBalances: [
    { code: "1435", amount: 96_000_000 },
    { code: "1520", amount: 38_000_000 },
    { code: "1592", amount: 9_500_000 },
    { code: "2205", amount: 18_000_000 },
  ],
  terceros: [
    { key: "palmar", name: "Constructora Palmar SAS", doc: "900456781", resp: ["O-13"], email: "compras@palmar.example", phone: "605 300 1101", address: "Cra. 54 # 72-80", city: "Barranquilla", term: 60, weight: 4 },
    { key: "marazul", name: "Distribuciones Mar Azul SAS", doc: "901223344", email: "cartera@marazul.example", phone: "605 300 1102", address: "Calle 30 # 8-15", city: "Soledad", term: 30, weight: 4 },
    { key: "brisas", name: "Hotel Brisas del Río SAS", doc: "900778899", email: "pagos@brisasdelrio.example", phone: "605 300 1103", address: "Vía al Mar km 3", city: "Puerto Colombia", term: 30, weight: 3, groupPays: true },
    { key: "puerto", name: "Ferretería El Puerto SAS", doc: "901245876", email: "contabilidad@elpuerto.example", phone: "605 300 1104", address: "Calle 17 # 20-35", city: "Soledad", term: 30, weight: 3 },
    { key: "sonrisa", name: "Clínica Dental Sonrisa SAS", doc: "900334455", email: "admin@sonrisa.example", phone: "605 300 1105", address: "Calle 84 # 50-21", city: "Barranquilla", term: 15, weight: 2, cash: 0.3 },
    { key: "almendros", name: "Colegio Los Almendros SAS", doc: "900667788", vatResponsible: false, email: "tesoreria@almendros.example", phone: "605 300 1106", address: "Cra. 46 # 90-12", city: "Barranquilla", term: 30, weight: 2 },
    { key: "sabor", name: "Restaurante Sabor Costeño SAS", doc: "901556677", resp: ["O-47"], withholds: false, email: "gerencia@saborcosteno.example", phone: "605 300 1107", address: "Calle 72 # 43-10", city: "Barranquilla", term: 15, weight: 2, slow: true },
    { key: "ruiz", name: "María Fernanda Ruiz", natural: true, doc: "1045678901", vatResponsible: false, resp: ["R-99-PN"], withholds: false, email: "mfruiz@correo.example", phone: "300 000 1108", address: "Calle 98 # 52-14", city: "Barranquilla", term: 0, weight: 1, cash: 1 },
    { key: "toner", name: "Importadora Andina de Tóner SAS", doc: "900889900", customer: false, supplier: true, email: "ventas@andinatoner.example", phone: "601 300 1109", address: "Av. Américas # 68-40", city: "Bogotá", term: 30 },
    { key: "papeles", name: "Papeles del Norte SAS", doc: "900112233", customer: false, supplier: true, email: "facturacion@papelesdelnorte.example", phone: "605 300 1110", address: "Vía 40 # 75-200", city: "Barranquilla", term: 30 },
    { key: "ribera", name: "Transportes Ribera SAS", doc: "901334455", customer: false, supplier: true, email: "operaciones@ribera.example", phone: "605 300 1111", address: "Calle 6 # 4-22", city: "Malambo", term: 15 },
  ],
  products: [
    { key: "pap", kind: "producto", name: "Resma papel carta 75 g", code: "PAP-001", unit: "Resma", price: 18_500, vat: "19", withholding: "compras", income: "4135", qty: [80, 400], weight: 5 },
    { key: "ton", kind: "producto", name: "Tóner láser negro (1.600 hojas)", code: "TON-014", unit: "Unidad", price: 245_000, vat: "19", withholding: "compras", income: "4135", qty: [6, 30], weight: 4 },
    { key: "caf", kind: "producto", name: "Café molido 500 g", code: "CAF-002", unit: "Unidad", price: 21_900, vat: "5", withholding: "compras", income: "4135", qty: [24, 120], weight: 3 },
    { key: "det", kind: "producto", name: "Detergente industrial 20 L", code: "ASE-007", unit: "Galón", price: 96_000, vat: "19", withholding: "compras", income: "4135", qty: [4, 30], weight: 3 },
    { key: "bol", kind: "producto", name: "Bolsas de basura × 100", code: "ASE-012", unit: "Paquete", price: 28_500, vat: "19", withholding: "compras", income: "4135", qty: [20, 120], weight: 3 },
    { key: "sil", kind: "producto", name: "Silla ergonómica de oficina", code: "MOB-003", unit: "Unidad", price: 689_000, vat: "19", withholding: "compras", income: "4135", qty: [4, 24], weight: 3 },
    { key: "esc", kind: "producto", name: "Escritorio en L", code: "MOB-008", unit: "Unidad", price: 1_250_000, vat: "19", withholding: "compras", income: "4135", qty: [2, 10], weight: 2 },
    { key: "man", kind: "servicio", name: "Mantenimiento de impresoras", code: "SER-010", unit: "Servicio", price: 150_000, vat: "19", withholding: "servicios", income: "4155", qty: [2, 8], weight: 2 },
  ],
  employees: [
    { key: "e1", first: "Andrés Felipe", last: "Mendoza Ríos", doc: "72145678", position: "Gerente general", hire: "2021-02-01", salary: 5_200_000, transport: false, arl: 1, eps: "Sura EPS", pension: "Porvenir", severance: "Porvenir", ccf: "Comfamiliar Atlántico", bank: "Bancolombia", accType: "ahorros", account: "40512345678", email: "amendoza@caribe.example" },
    { key: "e2", first: "Laura Patricia", last: "Gómez Silva", doc: "1043567890", position: "Auxiliar contable", hire: "2023-03-15", salary: 2_300_000, transport: true, arl: 1, eps: "Nueva EPS", pension: "Protección", severance: "Protección", ccf: "Comfamiliar Atlántico", bank: "Davivienda", accType: "ahorros", account: "008770123456", email: "lgomez@caribe.example" },
    { key: "e3", first: "Jhon Fredy", last: "Pérez Ortiz", doc: "1140876543", position: "Asesor comercial", hire: "2022-08-01", salary: SMMLV, transport: true, arl: 1, eps: "Sanitas", pension: "Colfondos", severance: "Colfondos", ccf: "Comfamiliar Atlántico", bank: "Bancolombia", accType: "ahorros", account: "40598765432", email: "jperez@caribe.example", commissions: [700_000, 1_900_000] },
    { key: "e4", first: "Carlos Andrés", last: "Rojas Peña", doc: "1048223344", position: "Bodeguero", hire: "2024-01-10", salary: SMMLV, transport: true, arl: 2, eps: "Sura EPS", pension: "Porvenir", severance: "Porvenir", ccf: "Comfamiliar Atlántico", bank: "Banco de Bogotá", accType: "ahorros", account: "123456789", email: "crojas@caribe.example", overtime: true },
    { key: "e5", first: "Yeimy Carolina", last: "Castro Díaz", doc: "1042998877", position: "Auxiliar administrativa", hire: "2025-05-02", salary: 1_950_000, transport: true, arl: 1, eps: "Nueva EPS", pension: "Protección", severance: "Protección", ccf: "Comfamiliar Atlántico", bank: "Bancolombia", accType: "ahorros", account: "40511223344", email: "ycastro@caribe.example" },
  ],
  perMonth: [11, 12, 11, 12, 12, 13, 0],
  revenue: [92_000_000, 138_000_000],
  expenses: [
    { day: 5, concept: "PAG_SERV", tr: "banco", desc: "Servicios públicos (energía, acueducto e internet)", range: [1_050_000, 1_420_000] },
    { day: 12, concept: "PAG_SERV", tr: "banco", desc: "Servicio de vigilancia y monitoreo", range: [1_850_000, 1_850_000] },
    { day: 15, concept: "GTO_DIV", tr: "caja", desc: "Elementos de aseo y cafetería", range: [180_000, 320_000] },
    { day: 22, concept: "PAG_SERV", tr: "banco", desc: "Fletes y acarreos · Transportes Ribera SAS", range: [680_000, 1_150_000] },
    { day: 25, concept: "GTO_DIV", tr: "caja", desc: "Útiles, papelería y fotocopias", range: [90_000, 180_000] },
    { day: 28, concept: "GTO_FIN", tr: "banco", desc: "Comisiones y gastos bancarios", range: [38_000, 64_000] },
    { day: 28, concept: "ING_FIN", tr: "ahorros", desc: "Rendimientos financieros de la cuenta de ahorros", range: [92_000, 148_000] },
  ],
  purchases: { rate: 0.58, costRate: 0.6, suppliers: ["toner", "papeles"] },
  openingInvoices: [
    { client: "marazul", daysBefore: 18, lines: [["sil", 6], ["pap", 120]] },
    { client: "sabor", daysBefore: 40, lines: [["caf", 60], ["det", 12], ["bol", 40]] },
  ],
  advanceClient: "almendros",
  voidedReceipt: true,
  writeOff: {
    client: "sabor",
    reason: "Cliente en liquidación o insolvencia",
    support: "Auto de apertura de liquidación judicial de la Superintendencia de Sociedades y tres cartas de cobro sin respuesta.",
    abonoPct: 0.2,
    individualPct: 50,
    recovery: { amount: 2_000_000, ref: "Pago del liquidador" },
  },
  invite: { email: "contadora@caribe.example", role: "accountant" },
};

const c2: Company = {
  key: "c2",
  name: "Andina Servicios Digitales SAS",
  nit: "999000202",
  prefix: "SD",
  firstNumber: 301,
  treasury: [
    { key: "caja", kind: "caja", name: "Caja menor", balance: 1_500_000 },
    { key: "banco", kind: "banco", bank: "Banco de Bogotá", name: "Banco de Bogotá corriente", last4: "9035", balance: 52_000_000 },
  ],
  bank: "banco",
  cashBox: "caja",
  otherBalances: [
    { code: "1520", amount: 28_000_000 },
    { code: "1592", amount: 4_200_000 },
    { code: "2380", amount: 2_400_000 },
  ],
  terceros: [
    { key: "altamar", name: "Grupo Empresarial Altamar SAS", doc: "900998877", resp: ["O-13"], email: "proveedores@altamar.example", phone: "601 300 2101", address: "Calle 93 # 11-28", city: "Bogotá", term: 60, ica: 9.66, weight: 4 },
    { key: "farmavida", name: "Cadena de Farmacias Vida SAS", doc: "901445566", resp: ["O-23"], email: "cuentasporpagar@farmavida.example", phone: "604 300 2102", address: "Cra. 43A # 1-50", city: "Medellín", term: 45, weight: 3 },
    { key: "logistica", name: "Logística Integral del Caribe SAS", doc: "901667788", email: "pagos@logisticacaribe.example", phone: "605 300 2103", address: "Zona Franca, bodega 12", city: "Barranquilla", term: 30, weight: 3 },
    { key: "universidad", name: "Fundación Universitaria del Norte", doc: "890112233", email: "compras@funorte.example", phone: "605 300 2104", address: "Km 5 vía a Puerto Colombia", city: "Barranquilla", term: 45, weight: 2 },
    { key: "clinica", name: "Clínica Santa Lucía SAS", doc: "900223344", email: "sistemas@santalucia.example", phone: "602 300 2105", address: "Av. 6N # 23-61", city: "Cali", term: 30, weight: 2, groupPays: true },
    { key: "monteverde", name: "Inversiones Monteverde SAS", doc: "901889911", email: "gerencia@monteverde.example", phone: "602 300 2106", address: "Calle 5 # 38-14", city: "Cali", term: 30, weight: 1, slow: true },
    { key: "nube", name: "Nube Andina SAS", doc: "901778899", customer: false, supplier: true, email: "facturas@nubeandina.example", phone: "601 300 2107", address: "Cra. 7 # 71-21", city: "Bogotá", term: 30 },
    { key: "cowork", name: "Coworking Distrito Creativo SAS", doc: "901990011", customer: false, supplier: true, email: "admin@distritocreativo.example", phone: "604 300 2108", address: "Calle 10 # 40-20", city: "Medellín", term: 15 },
  ],
  products: [
    { key: "con", kind: "servicio", name: "Consultoría en transformación digital (hora)", code: "CON-01", unit: "Hora", price: 180_000, vat: "19", withholding: "honorarios", income: "4155", qty: [24, 70], weight: 4 },
    { key: "des", kind: "servicio", name: "Desarrollo de software a la medida (hora)", code: "DES-02", unit: "Hora", price: 140_000, vat: "19", withholding: "servicios", income: "4155", qty: [50, 150], weight: 4 },
    { key: "sop", kind: "servicio", name: "Soporte y mantenimiento de software (mes)", code: "SOP-03", unit: "Mes", price: 2_400_000, vat: "19", withholding: "servicios", income: "4155", qty: [1, 1], weight: 3 },
    { key: "cap", kind: "servicio", name: "Capacitación empresarial (taller)", code: "CAP-04", unit: "Taller", price: 3_200_000, vat: "19", withholding: "servicios", income: "4155", qty: [1, 2], weight: 1 },
    { key: "nub", kind: "servicio", name: "Administración de nube (mes)", code: "NUB-05", unit: "Mes", price: 850_000, vat: "19", withholding: "servicios", income: "4155", qty: [1, 1], weight: 2 },
  ],
  employees: [
    { key: "e1", first: "Natalia Andrea", last: "Restrepo Vélez", doc: "1037654321", position: "Directora de proyectos", hire: "2022-01-10", salary: 9_800_000, transport: false, arl: 1, eps: "Sura EPS", pension: "Protección", severance: "Protección", ccf: "Comfama", bank: "Bancolombia", accType: "ahorros", account: "10234567890", email: "nrestrepo@andina.example" },
    { key: "e2", first: "Santiago", last: "Arango Mesa", doc: "1017223344", position: "Desarrollador senior", hire: "2023-02-01", salary: 7_200_000, transport: false, arl: 1, eps: "Sanitas", pension: "Porvenir", severance: "Porvenir", ccf: "Comfama", bank: "BBVA Colombia", accType: "ahorros", account: "0013000123456", email: "sarango@andina.example" },
    { key: "e3", first: "Daniela", last: "Ospina Cárdenas", doc: "1036998877", position: "Desarrolladora junior", hire: "2025-03-03", salary: 3_100_000, transport: true, arl: 1, eps: "Nueva EPS", pension: "Colfondos", severance: "Colfondos", ccf: "Comfama", bank: "Bancolombia", accType: "ahorros", account: "10299887766", email: "dospina@andina.example" },
    { key: "e4", first: "Julián David", last: "Torres Gil", doc: "1001887766", position: "Analista de soporte", hire: "2024-09-16", salary: 2_400_000, transport: true, arl: 1, eps: "Sura EPS", pension: "Porvenir", severance: "Porvenir", ccf: "Comfama", bank: "Davivienda", accType: "ahorros", account: "005500998877", email: "jtorres@andina.example", overtime: true },
  ],
  perMonth: [5, 6, 5, 6, 6, 6, 0],
  revenue: [46_000_000, 68_000_000],
  expenses: [
    { day: 3, concept: "PAG_SERV", tr: "banco", desc: "Coworking y servicios de oficina · Distrito Creativo SAS", range: [3_200_000, 3_200_000] },
    { day: 8, concept: "PAG_SERV", tr: "banco", desc: "Servicios de nube y licencias · Nube Andina SAS", range: [1_450_000, 2_150_000] },
    { day: 14, concept: "PAG_SERV", tr: "banco", desc: "Telefonía móvil e internet", range: [260_000, 320_000] },
    { day: 20, concept: "GTO_DIV", tr: "caja", desc: "Cafetería y elementos de oficina", range: [80_000, 160_000] },
    { day: 28, concept: "GTO_FIN", tr: "banco", desc: "Comisiones y gastos bancarios", range: [28_000, 46_000] },
  ],
  openingInvoices: [{ client: "monteverde", daysBefore: 25, lines: [["con", 30], ["nub", 1]] }],
  writeOff: {
    client: "monteverde",
    reason: "Cobro jurídico sin resultado",
    support: "Concepto del abogado externo: el deudor no tiene bienes embargables; se agotó el cobro prejurídico y jurídico.",
  },
  walkIn: "logistica",
  openAdvance: { client: "universidad", amount: 6_000_000, daysAgo: 9, ref: "Anticipo diplomado de diciembre" },
  invite: { email: "gerencia@andina.example", role: "viewer" },
};

// En el mes en curso, facturas en proporción a los días corridos
for (const c of [c1, c2]) {
  const typical = c.perMonth[5];
  c.perMonth[6] = Math.max(2, Math.round((typical * td) / daysIn(ty, tm)));
}

// ---------------------------------------------------------------------------------------------
// Facturas
type Inv = {
  key: string;
  number: string;
  client: Tercero;
  issue: string;
  due: string;
  term: number;
  form: "credito" | "contado";
  lines: InvoiceLineInput[];
  lineKeys: string[];
  items: [Product, number][];
  choice: RetentionChoice;
  calc: InvoiceCalc;
  opening?: boolean;
  draft?: boolean;
  voidOn?: string;
  fate: "paid" | "open" | "partial" | "cash" | "draft" | "void";
  payDate?: string;
  cashTr?: string;
  cashMethod?: string;
};

function buildInvoice(c: Company, number: string, client: Tercero, issue: string, items: [Product, number][], opts: { opening?: boolean; form?: "credito" | "contado" } = {}): Inv {
  const lines: InvoiceLineInput[] = items.map(([p, qty]) => ({
    productId: null,
    description: p.name,
    kind: p.kind,
    withholding: p.withholding,
    incomeAccount: p.income,
    quantity: qty,
    unitPrice: p.price,
    discountPct: p.price >= 600_000 && qty >= 6 ? 5 : 0,
    vat: p.vat,
  }));
  const uvt = paramsFor(issue).uvt;
  const base = calculateInvoice(lines, NO_RETENTIONS, uvt);
  const tax = { withholdsIncome: client.withholds !== false, responsibilities: client.resp ?? [] };
  const choice: RetentionChoice = { ...suggestRetentions(tax, base.bases, base.vat, uvt, client.ica ?? 0) };
  if (client.ica) choice.ica = true;
  const calc = calculateInvoice(lines, choice, uvt);
  const form = opts.form ?? (client.term === 0 ? "contado" : "credito");
  const term = form === "contado" ? 0 : client.term;
  return {
    key: `${c.key}.fv.${number}`,
    number,
    client,
    issue,
    due: addDays(issue, term),
    term,
    form,
    lines,
    lineKeys: items.map(([p]) => `${c.key}.p.${p.key}`),
    items,
    choice,
    calc,
    opening: opts.opening,
    fate: form === "contado" ? "cash" : "open",
  };
}

function pickItems(c: Company, client: Tercero): [Product, number][] {
  const n = c.key === "c1" ? weighted<number>([[1, 2], [2, 4], [3, 3], [4, 1]]) : weighted<number>([[1, 5], [2, 3]]);
  const chosen: Product[] = [];
  while (chosen.length < n) {
    const p = weighted(c.products.map((pp) => [pp, pp.weight] as [Product, number]));
    if (!chosen.includes(p)) chosen.push(p);
  }
  // Las personas naturales compran poco
  const scale = client.natural ? 0.15 : 1;
  return chosen.map((p) => [p, Math.max(1, Math.round(between(p.qty[0], p.qty[1]) * scale))]);
}

// Fechas del castigo y de los dos cálculos de deterioro (cierres de los dos últimos meses completos)
const impairmentRuns = () => [months[4].last, months[5].last];
const writeOffDate = (c: Company) => (c.key === "c1" ? addDays(months[5].last, -1) : dayOf(months[5], 20));

function planInvoices(c: Company): Inv[] {
  const invs: Inv[] = [];
  const byKey = new Map(c.terceros.map((t) => [t.key, t]));
  const productByKey = new Map(c.products.map((p) => [p.key, p]));
  // Facturas anteriores al corte (ya están en los saldos iniciales)
  let opening = c.firstNumber - 1 - c.openingInvoices.length * 7;
  for (const o of c.openingInvoices) {
    const client = byKey.get(o.client)!;
    const inv = buildInvoice(c, `${c.prefix} ${opening}`, client, addDays(cutoff, -o.daysBefore), o.lines.map(([k, qty]) => [productByKey.get(k)!, qty]), { opening: true, form: "credito" });
    invs.push(inv);
    opening += 7;
  }
  const customers = c.terceros.filter((t) => t.customer !== false);
  const walkIn = customers.find((t) => t.key === c.walkIn) ?? customers.find((t) => t.term === 0) ?? customers[0];
  let number = c.firstNumber;
  months.forEach((mo, i) => {
    const n = c.perMonth[i];
    const lastDay = mo.current ? td : daysIn(mo.y, mo.m);
    const days = Array.from({ length: n }, () => between(1, lastDay)).sort((a, b) => a - b);
    const month: Inv[] = [];
    let voided = false;
    for (const day of days) {
      let client = weighted(customers.map((t) => [t, t.weight ?? 1] as [Tercero, number]));
      // Al cliente que se va a castigar no se le vende a crédito en los últimos meses (ya estaba en problemas)
      if (c.writeOff && client.key === c.writeOff.client && dayOf(mo, day) > addDays(writeOffDate(c), -45)) {
        const rest = customers.filter((t) => t.key !== client.key);
        client = weighted(rest.map((t) => [t, t.weight ?? 1] as [Tercero, number]));
      }
      const contado = client.term === 0 || (client.cash ?? 0) > rnd();
      const inv = buildInvoice(c, `${c.prefix} ${number++}`, client, dayOf(mo, day), pickItems(c, client), { form: contado ? "contado" : "credito" });
      month.push(inv);
      // Hace unos tres meses una factura salió con un error: se anuló ese mismo día y se emitió de nuevo
      if (i === months.length - 4 && !voided && !contado) {
        voided = true;
        inv.fate = "void";
        month.push(buildInvoice(c, `${c.prefix} ${number++}`, client, inv.issue, inv.items, { form: "credito" }));
      }
    }
    // Siempre hay una venta de contado hoy (así el panel no pide registrar los movimientos del día)
    if (mo.current) month.push(buildInvoice(c, `${c.prefix} ${number++}`, walkIn, today, pickItems(c, walkIn).slice(0, 2), { form: "contado" }));
    // Las ventas del mes se ajustan a una meta que crece mes a mes, con algo de variación
    const [first, last] = c.revenue;
    const goal = (first + ((last - first) * i) / (months.length - 1)) * (0.93 + rnd() * 0.14) * (mo.current ? td / daysIn(mo.y, mo.m) : 1);
    const actual = month.reduce((s, inv) => s + (inv.fate === "void" ? 0 : inv.calc.base), 0);
    const f = actual > 0 ? goal / actual : 1;
    for (const inv of month) {
      const items = inv.items.map(([p, qty]): [Product, number] => [p, p.qty[0] === p.qty[1] ? qty : Math.max(1, Math.round(qty * f))]);
      const scaled = buildInvoice(c, inv.number, inv.client, inv.issue, items, { form: inv.form });
      if (inv.fate === "void") {
        scaled.fate = "void";
        scaled.voidOn = inv.issue;
      }
      invs.push(scaled);
    }
  });
  return invs;
}

// Qué pasa con cada factura: cartera por edades con todos los tramos, abonos, anticipo, anulada y borrador
function assignFates(c: Company, invs: Inv[]) {
  const regular = invs.filter((i) => !i.opening);
  // De contado: las personas pagan en efectivo o por la billetera digital; las empresas con tarjeta (al banco)
  const wallet = c.treasury.find((t) => t.kind === "billetera")?.key;
  let alt = 0;
  for (const inv of invs) {
    if (inv.form !== "contado") continue;
    inv.fate = "cash";
    if (inv.client.natural) {
      const useWallet = !!wallet && alt++ % 2 === 1;
      inv.cashTr = useWallet ? wallet! : c.cashBox;
      inv.cashMethod = useWallet ? "transferencia" : "efectivo";
    } else {
      inv.cashTr = c.bank;
      inv.cashMethod = "tarjeta";
    }
  }
  // Una en borrador (este mes); la anulada se decide al planear las facturas
  if (c.key === "c1") {
    const draft = [...regular].reverse().find((i) => i.form === "credito" && i.fate === "open" && i.issue < today);
    if (draft) draft.fate = "draft";
  }
  const credit = regular.filter((i) => i.form === "credito" && i.fate === "open");
  const age = (i: Inv) => diffDays(i.due, today); // días vencida
  const take = (list: Inv[], n: number, fate: Inv["fate"]) => list.slice(0, n).forEach((i) => (i.fate = fate));
  const keep = new Set<Inv>();
  const pickBucket = (min: number, max: number, n: number, prefer?: (i: Inv) => boolean) => {
    const pool = credit.filter((i) => !keep.has(i) && age(i) >= min && age(i) <= max);
    pool.sort((a, b) => Number(!!prefer?.(b)) - Number(!!prefer?.(a)));
    const chosen = pool.slice(0, n);
    chosen.forEach((i) => keep.add(i));
    return chosen;
  };
  const slow = (i: Inv) => !!i.client.slow;
  const over90 = pickBucket(91, 400, 2, slow);
  // Y dos de otros clientes en distintos tramos, para que el deterioro por edades tenga de todo
  const other = (i: Inv) => !slow(i);
  over90.push(...pickBucket(91, 180, 1, other), ...pickBucket(181, 400, 1, other));
  const b61 = pickBucket(61, 90, 1, slow);
  const b31 = pickBucket(31, 60, 2);
  const b1 = pickBucket(1, 30, 3);
  take(over90, over90.length, "open");
  take(b61, 1, "open");
  if (b31.length) b31[0].fate = "open";
  if (b31.length > 1) b31[1].fate = "partial";
  take(b1, 3, "open");
  for (const inv of credit) {
    if (keep.has(inv)) continue;
    if (inv.due >= today) continue; // por vencer
    // Pagada: cerca del vencimiento (los morosos, más tarde), nunca después de ayer
    const lag = inv.client.slow ? between(12, 35) : between(-12, 9);
    const pay = minD(maxD(addDays(inv.due, lag), addDays(inv.issue, 3)), yesterday);
    if (pay <= inv.issue) continue;
    inv.fate = "paid";
    inv.payDate = pay;
  }
  // Facturas anteriores al corte: la primera se cobra en el primer mes; las de clientes morosos quedan vencidas
  for (const inv of invs.filter((i) => i.opening)) {
    if (inv.client.slow) inv.fate = "open";
    else {
      inv.fate = "paid";
      inv.payDate = dayOf(months[0], 9);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Encabezado: usuario, protección, limpieza y funciones auxiliares
const allNits = [c1.nit, c2.nit].map(q).join(", ");
sql(`-- SimplyCount · datos de demostración para ${email}
-- Generado el ${today}. Fecha de corte: ${cutoff}. Empresas: ${c1.name} y ${c2.name}.
-- Volver a ejecutarlo borra y recrea las empresas de demostración de este usuario.
-- Todo va en un solo bloque: si algo falla, no queda nada a medias.
do $demo$
begin

create temp table demo_ids (k text primary key, id uuid not null) on commit drop;

create or replace function pg_temp.idx(p text) returns uuid language plpgsql as $f$
declare v uuid;
begin
  select id into v from demo_ids where k = p;
  if v is null then raise exception 'Falta el identificador %', p; end if;
  return v;
end $f$;

create or replace function pg_temp.put(p text, v uuid) returns uuid language sql as $f$
  insert into demo_ids (k, id) values (p, v) returning id
$f$;

create or replace function pg_temp.acc(p_company text, p_code text) returns uuid language plpgsql as $f$
declare v uuid;
begin
  select a.id into v from public.accounts a where a.company_id = pg_temp.idx(p_company) and a.code = p_code;
  if v is null then raise exception 'La empresa % no tiene la cuenta %', p_company, p_code; end if;
  return v;
end $f$;

create or replace function pg_temp.tacc(p text) returns uuid language sql as $f$
  select account_id from public.treasury_accounts where id = pg_temp.idx(p)
$f$;

-- Cambia "@clave" por el identificador real dentro de un JSON
create or replace function pg_temp.j(p text) returns jsonb language plpgsql as $f$
declare r record; s text := p;
begin
  for r in select k, id from demo_ids where position(('"@' || k || '"') in p) > 0 loop
    s := replace(s, '"@' || r.k || '"', '"' || r.id::text || '"');
  end loop;
  if position('"@' in s) > 0 then raise exception 'Identificador sin resolver en %', left(s, 160); end if;
  return s::jsonb;
end $f$;

if not exists (select 1 from auth.users where lower(email) = lower(${q(email)})) then
  raise exception 'No existe el usuario ${email.replace(/'/g, "''").replace(/%/g, "%%")}. Créalo primero en Supabase: Authentication > Users > Add user (marca "Auto Confirm User").';
end if;
insert into demo_ids select 'user', id from auth.users where lower(email) = lower(${q(email)});

-- Protección: solo se borran empresas de demostración de este usuario
if exists (select 1 from public.companies where created_by = pg_temp.idx('user') and nit not in (${allNits})) then
  raise exception 'Este usuario tiene empresas que no son de demostración. Usa un usuario exclusivo para demos.';
end if;
if exists (select 1 from public.companies where nit in (${allNits}) and created_by <> pg_temp.idx('user')) then
  raise exception 'Las empresas de demostración ya existen con otro usuario. Bórralas desde ese usuario o cambia los NIT del script.';
end if;

-- Limpieza de la demo anterior (en este orden por las llaves que lo exigen)
create temp table demo_old on commit drop as
  select id from public.companies where created_by = pg_temp.idx('user') and nit in (${allNits});
delete from public.impairment_lines where company_id in (select id from demo_old);
delete from public.impairment_runs where company_id in (select id from demo_old);
delete from public.receivable_writeoffs where company_id in (select id from demo_old);
delete from public.receipt_applications where receipt_id in (select id from public.receipts where company_id in (select id from demo_old));
delete from public.receipts where company_id in (select id from demo_old);
delete from public.sales_invoice_lines where invoice_id in (select id from public.sales_invoices where company_id in (select id from demo_old));
delete from public.sales_invoices where company_id in (select id from demo_old);
delete from public.payroll_items where company_id in (select id from demo_old);
delete from public.payroll_runs where company_id in (select id from demo_old);
delete from public.companies where id in (select id from demo_old);

-- Cupo para dos empresas (como si hubiera pagado la empresa adicional)
insert into public.user_company_quota (user_id, extra_slots) values (pg_temp.idx('user'), 1)
on conflict (user_id) do update set extra_slots = greatest(public.user_company_quota.extra_slots, 1);

-- Desde aquí todo se hace como el usuario de demostración, con las mismas funciones que usa la app
perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.idx('user'), 'role', 'authenticated', 'aal', 'aal1', 'email', ${q(email)})::text, true);`);

// ---------------------------------------------------------------------------------------------
// Una empresa completa
function emitCompany(c: Company) {
  const C = c.key;
  const tr = (k: string) => `${C}.tr.${k}`;
  // Flujo de cada cuenta de tesorería: con él se fija el saldo inicial para que ninguna quede en rojo en ningún momento
  const startOut = out.length;
  const flows: { tr: string; date: string; amount: number }[] = [];
  const flow = (trKey: string, date: string, amount: number) => flows.push({ tr: trKey, date, amount });
  const opening = (k: string) => `__SALDO_${C}_${k}__`;
  note(`=== ${c.name} ===`);
  sql(`perform pg_temp.put(${q(C)}, public.create_company(${q(c.name)}, ${q(c.nit)}));`);
  const accounts = c.treasury
    .map((t) => {
      const parts = [`'kind', ${q(t.kind)}`, `'name', ${q(t.name)}`, `'balance', ${opening(t.key)}`];
      if (t.bank) parts.push(`'bank_id', (select id from public.banks where name = ${q(t.bank)})`);
      if (t.last4) parts.push(`'last4', ${q(t.last4)}`);
      return `  jsonb_build_object(${parts.join(", ")})`;
    })
    .join(",\n");
  note("Configuración inicial: plan de cuentas, cuentas de tesorería y sus saldos a la fecha de corte");
  sql(`perform public.complete_company_setup(${id(C)}, ${d(cutoff)}, jsonb_build_array(\n${accounts}\n));`);
  for (const t of c.treasury) {
    sql(`perform pg_temp.put(${q(tr(t.key))}, (select id from public.treasury_accounts where company_id = ${id(C)} and name = ${q(t.name)}));`);
  }

  note("Terceros");
  for (const t of c.terceros) {
    const natural = !!t.natural;
    const dv = natural ? "null" : String(nitCheckDigit(t.doc));
    const resp = `array[${(t.resp ?? []).map(q).join(", ")}]::text[]`;
    sql(`with t as (insert into public.terceros (company_id, person_kind, doc_type, doc_number, check_digit, name, is_customer, is_supplier, vat_responsible, responsibilities, withholds_income, email, phone, address, city, payment_term_days)
  values (${id(C)}, ${q(natural ? "natural" : "juridica")}, ${q(natural ? "CC" : "NIT")}, ${q(t.doc)}, ${dv}, ${q(t.name)}, ${t.customer !== false}, ${!!t.supplier}, ${t.vatResponsible !== false}, ${resp}, ${t.withholds !== false}, ${q(t.email)}, ${q(t.phone)}, ${q(t.address)}, ${q(t.city)}, ${t.term}) returning id)
insert into demo_ids select ${q(`${C}.t.${t.key}`)}, id from t;`);
  }

  note("Productos y servicios");
  for (const p of c.products) {
    sql(`with p as (insert into public.products (company_id, kind, name, code, unit, price, vat, withholding, income_account)
  values (${id(C)}, ${q(p.kind)}, ${q(p.name)}, ${q(p.code)}, ${q(p.unit)}, ${p.price}, ${q(p.vat)}, ${q(p.withholding)}, ${q(p.income)}) returning id)
insert into demo_ids select ${q(`${C}.p.${p.key}`)}, id from p;`);
  }

  // Facturas planeadas
  const invs = planInvoices(c);
  assignFates(c, invs);
  const saveInvoice = (inv: Inv) => {
    const header = {
      tercero_id: `@${C}.t.${inv.client.key}`,
      number: inv.number,
      issue_date: inv.issue,
      due_date: inv.due,
      payment_form: inv.form,
      term_days: inv.term,
      is_opening: !!inv.opening,
      notes: inv.opening ? "Factura anterior a la fecha de corte" : "",
      ret_goods: inv.calc.ret.goods,
      ret_services: inv.calc.ret.services,
      ret_fees: inv.calc.ret.fees,
      ret_vat: inv.calc.ret.vat,
      ret_ica: inv.calc.ret.ica,
      ica_rate: inv.choice.ica ? inv.choice.icaRate : 0,
    };
    const lines = inv.calc.lines.map((l, k) => ({
      product_id: `@${inv.lineKeys[k]}`,
      description: l.description,
      kind: l.kind,
      withholding: l.withholding,
      income_account: l.incomeAccount,
      quantity: l.quantity,
      unit_price: l.unitPrice,
      discount_pct: l.discountPct,
      vat: l.vat,
    }));
    sql(`perform pg_temp.put(${q(inv.key)}, public.save_sales_invoice(${id(C)}, null, ${j(header)}, ${j(lines)}));`);
  };

  // Facturas anteriores al corte y su saldo inicial en clientes, con los demás saldos de apertura
  note("Facturas anteriores a la fecha de corte y saldos iniciales de otras cuentas");
  sql(`perform public.ensure_account(${id(C)}, '130505', 'Clientes nacionales', 'debit');`);
  for (const inv of invs.filter((i) => i.opening)) {
    saveInvoice(inv);
    sql(`perform public.post_sales_invoice(${id(inv.key)});`);
  }
  const others = c.otherBalances.map((b) => `  jsonb_build_object('account_id', ${acc(C, b.code)}, 'amount', ${b.amount})`);
  if (invs.some((i) => i.opening)) {
    others.unshift(`  jsonb_build_object('account_id', ${acc(C, "130505")}, 'amount', (select sum(net_total) from public.sales_invoices where company_id = ${id(C)} and is_opening))`);
  }
  sql(`perform public.register_other_opening_balances(${id(C)}, jsonb_build_array(\n${others.join(",\n")}\n));`);

  note("Empleados y configuración de nómina");
  for (const e of c.employees) {
    sql(`with e as (insert into public.employees (company_id, first_name, last_name, doc_type, doc_number, email, position, hire_date, contract_type, salary, transport_aid, arl_class, eps, pension_fund, severance_fund, ccf, bank_id, account_type, account_number)
  values (${id(C)}, ${q(e.first)}, ${q(e.last)}, 'CC', ${q(e.doc)}, ${q(e.email)}, ${q(e.position)}, ${d(e.hire)}, 'indefinido', ${e.salary}, ${e.transport}, ${e.arl}, ${q(e.eps)}, ${q(e.pension)}, ${q(e.severance)}, ${q(e.ccf)}, (select id from public.banks where name = ${q(e.bank)}), ${q(e.accType)}, ${q(e.account)}) returning id)
insert into demo_ids select ${q(`${C}.e.${e.key}`)}, id from e;`);
  }
  const payerLast4 = c.treasury.find((t) => t.key === c.bank)?.last4 ?? "0000";
  sql(`insert into public.payroll_settings (company_id, periodicity, exonerated, payer_treasury_id, payer_account_number, payer_account_type)
values (${id(C)}, 'mensual', true, ${id(tr(c.bank))}, ${q(`2010000${payerLast4}`)}, 'corriente');`);

  // Ventas del periodo
  note("Facturas de venta (contabilizadas, de contado, anulada y en borrador)");
  const regular = invs.filter((i) => !i.opening).sort((a, b) => (a.issue < b.issue ? -1 : 1));
  for (const inv of regular) {
    saveInvoice(inv);
    if (inv.fate === "draft") continue;
    if (inv.form === "contado") {
      sql(`perform public.post_sales_invoice(${id(inv.key)}, ${id(tr(inv.cashTr!))}, ${q(inv.cashMethod!)});`);
      flow(inv.cashTr!, inv.issue, inv.calc.net);
    } else {
      sql(`perform public.post_sales_invoice(${id(inv.key)});`);
    }
    if (inv.fate === "void") sql(`perform public.void_sales_invoice(${id(inv.key)}, ${d(inv.voidOn!)}, false);`);
  }

  // Cobros: agrupados por cliente y fecha (algunos clientes pagan varias facturas juntas)
  note("Cobros (incluye un abono y un anticipo que luego se usa)");
  type Receipt = { date: string; client: Tercero; invs: Inv[] };
  const groups = new Map<string, Receipt>();
  for (const inv of invs.filter((i) => i.fate === "paid")) {
    const k = inv.client.groupPays ? `${inv.client.key}|${inv.payDate!.slice(0, 7)}` : `${inv.client.key}|${inv.payDate}`;
    const g = groups.get(k) ?? { date: inv.payDate!, client: inv.client, invs: [] };
    g.date = maxD(g.date, inv.payDate!);
    g.invs.push(inv);
    groups.set(k, g);
  }
  const receipts = [...groups.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  // Anticipo: un cliente paga de más y en su siguiente cobro usa ese saldo a favor
  const ADVANCE = 750_000;
  const advIdx = c.advanceClient ? receipts.findIndex((r) => r.client.key === c.advanceClient && r.date >= months[2].start) : -1;
  const useIdx = advIdx >= 0 ? receipts.findIndex((r, k) => k > advIdx && r.client.key === c.advanceClient && r.invs.reduce((s, i) => s + i.calc.net, 0) > ADVANCE * 2) : -1;
  // Un cobro que se registró en la cuenta equivocada, se anuló y se registró de nuevo
  const voidIdx = c.voidedReceipt && c.savings ? receipts.findIndex((r, k) => k > 15 && k !== advIdx && k !== useIdx && r.invs.length === 1) : -1;
  receipts.forEach((r, k) => {
    const ids = r.invs.map((i) => id(i.key)).join(", ");
    const balance = `(select sum(net_total - paid) from public.sales_invoices where id in (${ids}))`;
    const apps = `(select jsonb_agg(jsonb_build_object('invoice_id', id, 'amount', net_total - paid)) from public.sales_invoices where id in (${ids}))`;
    const extra = k === advIdx ? ` + ${ADVANCE}` : k === useIdx ? ` - ${ADVANCE}` : "";
    const used = k === useIdx ? ADVANCE : 0;
    const reference = q(`TRF ${between(10_000_000, 99_999_999)}`);
    if (k === voidIdx) {
      sql(`perform pg_temp.put(${q(`${C}.rc.anulado`)}, public.register_receipt(${id(C)}, ${id(`${C}.t.${r.client.key}`)}, ${d(r.date)}, ${id(tr(c.savings!))}, ${balance}, 'transferencia', ${reference}, 0, 0, 0, 0, ${apps}));`);
      sql(`perform public.void_receipt(${id(`${C}.rc.anulado`)}, ${d(r.date)});`);
    }
    sql(`perform public.register_receipt(${id(C)}, ${id(`${C}.t.${r.client.key}`)}, ${d(r.date)}, ${id(tr(c.bank))}, ${balance}${extra}, 'transferencia', ${reference}, 0, 0, 0, ${used}, ${apps});`);
    flow(c.bank, r.date, r.invs.reduce((s, i) => s + i.calc.net, 0) + (k === advIdx ? ADVANCE : 0) - used);
  });
  for (const inv of invs.filter((i) => i.fate === "partial")) {
    const amount = roundTo(inv.calc.net * 0.4, 1000);
    const date = minD(addDays(inv.due, 5), yesterday);
    sql(`perform public.register_receipt(${id(C)}, ${id(`${C}.t.${inv.client.key}`)}, ${d(date)}, ${id(tr(c.bank))}, ${amount}, 'transferencia', ${q(`Abono a ${inv.number}`)}, 0, 0, 0, 0, ${j([{ invoice_id: `@${inv.key}`, amount }])});`);
    flow(c.bank, date, amount);
  }

  if (c.openAdvance) {
    const a = c.openAdvance;
    sql(`perform public.register_receipt(${id(C)}, ${id(`${C}.t.${a.client}`)}, ${d(addDays(today, -a.daysAgo))}, ${id(tr(c.bank))}, ${a.amount}, 'transferencia', ${q(a.ref)}, 0, 0, 0, 0, '[]'::jsonb);`);
    flow(c.bank, addDays(today, -a.daysAgo), a.amount);
  }

  // Deterioro al cierre de los dos últimos meses y castigo de la factura más antigua del cliente moroso
  if (c.writeOff) {
    const W = c.writeOff;
    note("Cartera de difícil cobro: abono, deterioro al cierre de mes, castigo y recuperación");
    const target = invs
      .filter((i) => i.client.key === W.client && i.fate === "open" && i.form === "credito")
      .sort((a, b) => (a.due < b.due ? -1 : 1))[0];
    if (!target) throw new Error(`${c.name}: el cliente ${W.client} no tiene facturas abiertas para castigar`);
    const [run1, run2] = impairmentRuns();
    const castigo = writeOffDate(c);
    if (diffDays(target.due, castigo) <= 90) throw new Error(`${c.name}: ${target.number} no lleva más de 90 días vencida al castigarla`);
    if (W.abonoPct) {
      const amount = roundTo(target.calc.net * W.abonoPct, 1000);
      const date = dayOf(months[1], 12);
      sql(`perform public.register_receipt(${id(C)}, ${id(`${C}.t.${W.client}`)}, ${d(date)}, ${id(tr(c.bank))}, ${amount}, 'transferencia', ${q(`Abono a ${target.number}`)}, 0, 0, 0, 0, ${j([{ invoice_id: `@${target.key}`, amount }])});`);
      flow(c.bank, date, amount);
    }
    const rates = j([0, 5, 10, 15]);
    sql(`perform public.run_impairment(${id(C)}, ${d(run1)}, ${rates}, '{}'::jsonb);`);
    sql(`perform public.write_off_invoices(array[${id(target.key)}], ${d(castigo)}, ${q(W.reason)}, ${q(W.support)});`);
    // Las demás facturas vencidas de ese cliente: deterioro individual (se espera recuperar solo una parte)
    const others = W.individualPct
      ? invs.filter((i) => i !== target && i.client.key === W.client && (i.fate === "open" || i.fate === "partial") && diffDays(i.due, run2) > 90)
      : [];
    const overrides = others.length ? j(Object.fromEntries(others.map((i) => [`@${i.key}`, W.individualPct]))) : "'{}'::jsonb";
    sql(`perform public.run_impairment(${id(C)}, ${d(run2)}, ${rates}, ${overrides});`);
    if (W.recovery) {
      const date = minD(dayOf(months[6], 12), yesterday);
      sql(`perform public.register_receipt(${id(C)}, ${id(`${C}.t.${W.client}`)}, ${d(date)}, ${id(tr(c.bank))}, ${W.recovery.amount}, 'transferencia', ${q(W.recovery.ref)}, 0, 0, 0, 0, ${j([{ invoice_id: `@${target.key}`, amount: W.recovery.amount }])});`);
      flow(c.bank, date, W.recovery.amount);
    }
    if (detail) console.log(`  ${c.name}: castiga ${target.number} el ${castigo}; deterioro individual de ${W.individualPct ?? 0} % en ${others.map((i) => i.number).join(", ") || "ninguna"}`);
  }

  // Tesorería: gastos y otros ingresos de cada mes
  note("Movimientos de tesorería (servicios, gastos, rendimientos)");
  months.forEach((mo) => {
    for (const e of c.expenses) {
      const date = dayOf(mo, e.day);
      if (date > today) continue;
      const amount = roundTo(between(e.range[0], e.range[1]), 1000);
      sql(`perform public.register_cash_movement(${id(C)}, ${id(tr(e.tr))}, ${concept(e.concept)}, ${d(date)}, ${amount}, ${q(e.desc)});`);
      flow(e.tr, date, e.concept.startsWith("ING") ? amount : -amount);
    }
  });
  const snacks = roundTo(between(38_000, 95_000), 1000);
  sql(`perform public.register_cash_movement(${id(C)}, ${id(tr(c.cashBox))}, ${concept("GTO_DIV")}, ${d(today)}, ${snacks}, 'Cafetería y refrigerios de la reunión de hoy');`);
  flow(c.cashBox, today, -snacks);

  // Compras a crédito, pago a proveedores y costo de ventas (empresa comercial)
  const retentionByMonth = new Map<string, number>(); // retenciones practicadas en compras, por mes
  const purchaseVatByMonth = new Map<string, number>();
  if (c.purchases) {
    note("Compras de mercancía, pagos a proveedores y costo de ventas");
    const P = c.purchases;
    const goodsBase = (mo: Month) =>
      regular
        .filter((i) => i.fate !== "void" && i.fate !== "draft" && i.issue >= mo.start && i.issue <= mo.end)
        .reduce((s, i) => s + i.calc.lines.filter((l) => l.kind === "producto").reduce((t, l) => t + l.base, 0), 0);
    // El saldo de proveedores de apertura se paga en el primer mes
    const opening2205 = c.otherBalances.find((b) => b.code === "2205")?.amount ?? 0;
    if (opening2205 > 0) {
      sql(`perform public.register_cash_movement(${id(C)}, ${id(tr(c.bank))}, ${concept("PAG_PROV")}, ${d(dayOf(months[0], 8))}, ${opening2205}, 'Pago a proveedores · saldo a la fecha de corte');`);
      flow(c.bank, dayOf(months[0], 8), -opening2205);
    }
    let previous: { supplier: Tercero; net: number; ref: string } | null = null;
    months.forEach((mo, i) => {
      const supplier = c.terceros.find((t) => t.key === P.suppliers[i % P.suppliers.length])!;
      // Pago de la compra del mes anterior
      if (previous && dayOf(mo, 18) <= today) {
        sql(`perform public.register_cash_movement(${id(C)}, ${id(tr(c.bank))}, ${concept("PAG_PROV")}, ${d(dayOf(mo, 18))}, ${previous.net}, ${q(`Pago a ${previous.supplier.name} · ${previous.ref}`)});`);
        flow(c.bank, dayOf(mo, 18), -previous.net);
      }
      const date = dayOf(mo, 20);
      // Costo de ventas: al cierre de cada mes completo y, en el mes en curso, hasta hoy
      const costOfSales = () => {
        const cost = roundTo(goodsBase(mo) * P.costRate, 1000);
        if (cost <= 0) return;
        const what = mo.current ? `Costo de ventas de ${monthName(mo)} (hasta el ${td})` : `Costo de ventas de ${monthName(mo)}`;
        sql(`perform public.create_journal_entry(${id(C)}, ${d(mo.current ? today : mo.last)}, ${q(what)}, jsonb_build_array(
  ${line(acc(C, "6135"), cost, 0)},
  ${line(acc(C, "1435"), 0, cost)}), true);`);
      };
      if (date > today) {
        previous = null;
        costOfSales();
        return;
      }
      const base = roundTo(goodsBase(mo) * P.rate, 10_000) || 8_000_000;
      const vat = Math.round(base * 0.19);
      const ret = Math.round(base * 0.025);
      const net = base + vat - ret;
      const ref = `FC ${between(10_000, 99_999)}`;
      retentionByMonth.set(mo.start, ret);
      purchaseVatByMonth.set(mo.start, vat);
      // Un asiento con error que se reversa (muestra la anulación de asientos)
      if (i === 3) {
        sql(`perform pg_temp.put(${q(`${C}.je.error`)}, public.create_journal_entry(${id(C)}, ${d(date)}, ${q(`Compra de mercancía · ${supplier.name} (${ref})`)}, jsonb_build_array(
  ${line(acc(C, "1435"), base * 10, 0)},
  ${line(acc(C, "2205"), 0, base * 10)}), true));`);
        sql(`perform public.reverse_journal_entry(${id(`${C}.je.error`)}, ${d(date)}, 'Valor digitado con un cero de más; se registra de nuevo');`);
      }
      sql(`perform public.create_journal_entry(${id(C)}, ${d(date)}, ${q(`Compra de mercancía · ${supplier.name} (${ref})`)}, jsonb_build_array(
  ${line(acc(C, "1435"), base, 0)},
  ${line(acc(C, "2408"), vat, 0)},
  ${line(acc(C, "2365"), 0, ret)},
  ${line(acc(C, "2205"), 0, net)}), true);`);
      previous = { supplier, net, ref };
      costOfSales();
    });
  }

  // Nómina: seis meses contabilizados y pagados; el mes en curso en borrador
  note("Nómina: liquidaciones mensuales, pago, PILA y retención en la fuente");
  months.forEach((mo, i) => {
    const start = mo.start;
    const end = mo.last;
    let net = 0;
    let pila = 0;
    let withheld = 0;
    const items = c.employees.map((e) => {
      const nov: Novelties = emptyNovelties(30);
      if (e.commissions) nov.commissions = roundTo(between(e.commissions[0], e.commissions[1]), 10_000);
      if (e.overtime && i % 2 === 1) nov.hours = { HED: between(4, 10) };
      const r = calculatePayroll({ salary: e.salary, integral: false, transportAid: e.transport, arlClass: e.arl }, nov, end, { exonerated: true });
      net += r.netPay;
      pila += r.healthEmployee + r.healthEmployer + r.pensionEmployee + r.fsp + r.pensionEmployer + r.arl + r.ccf + r.icbf + r.sena;
      withheld += r.withholding;
      return {
        employee_id: `@${C}.e.${e.key}`,
        days: r.days,
        hours: nov.hours,
        commissions: nov.commissions,
        salary_bonus: nov.salaryBonus,
        non_salary_pay: nov.nonSalaryPay,
        other_deductions: nov.otherDeductions,
        withholding_override: nov.withholdingOverride,
        basic_pay: r.basicPay,
        transport_aid: r.transportAid,
        overtime_pay: r.overtimePay,
        overtime_detail: r.overtimeDetail,
        total_earned: r.totalEarned,
        ibc: r.ibc,
        health_employee: r.healthEmployee,
        pension_employee: r.pensionEmployee,
        fsp: r.fsp,
        withholding: r.withholding,
        total_deductions: r.totalDeductions,
        net_pay: r.netPay,
        health_employer: r.healthEmployer,
        pension_employer: r.pensionEmployer,
        arl: r.arl,
        ccf: r.ccf,
        icbf: r.icbf,
        sena: r.sena,
        employer_total: r.employerTotal,
        severance: r.severance,
        severance_interest: r.severanceInterest,
        service_bonus: r.serviceBonus,
        vacation: r.vacation,
        provisions_total: r.provisionsTotal,
        total_cost: r.totalCost,
        warnings: r.warnings,
      };
    });
    const run = `${C}.run.${start.slice(0, 7)}`;
    sql(`perform pg_temp.put(${q(run)}, public.save_payroll_run(${id(C)}, null, ${d(start)}, ${d(end)}, ${d(end)}, 'mensual', true, ${j(items)}));`);
    if (mo.current) return; // la del mes en curso queda en borrador
    sql(`perform public.post_payroll_run(${id(run)});`);
    sql(`perform public.pay_payroll_run(${id(run)}, ${id(tr(c.bank))}, ${d(end)});`);
    flow(c.bank, end, -net);
    // El día 10 del mes siguiente: PILA y retención en la fuente (nómina y compras)
    const [ny, nm] = shift(mo.y, mo.m, 1);
    const payDay = iso(ny, nm, 10);
    if (payDay > today) return;
    const items_ = `public.payroll_items where run_id = ${id(run)}`;
    sql(`perform public.create_journal_entry(${id(C)}, ${d(payDay)}, ${q(`Pago planilla PILA de ${monthName(mo)}`)}, (select jsonb_build_array(
  ${line(acc(C, "237005"), "sum(health_employee + health_employer)", 0)},
  ${line(acc(C, "238030"), "sum(pension_employee + fsp + pension_employer)", 0)},
  ${line(acc(C, "237006"), "sum(arl)", 0)},
  ${line(acc(C, "237010"), "sum(ccf + icbf + sena)", 0)},
  ${line(tacc(tr(c.bank)), 0, "sum(health_employee + health_employer + pension_employee + fsp + pension_employer + arl + ccf + icbf + sena)")}) from ${items_}), true);`);
    flow(c.bank, payDay, -pila);
    const purchaseRet = retentionByMonth.get(mo.start) ?? 0;
    if (withheld + purchaseRet > 0) flow(c.bank, payDay, -(withheld + purchaseRet));
    sql(`perform public.create_journal_entry(${id(C)}, ${d(payDay)}, ${q(`Pago de retención en la fuente de ${monthName(mo)} (formulario 350)`)}, (
  select jsonb_build_array(${line(tacc(tr(c.bank)), 0, `w + ${purchaseRet}`)})
    || case when w > 0 then jsonb_build_array(${line(acc(C, "236505"), "w", 0)}) else '[]'::jsonb end
    || case when ${purchaseRet} > 0 then jsonb_build_array(${line(acc(C, "2365"), purchaseRet, 0)}) else '[]'::jsonb end
  from (select coalesce(sum(withholding), 0) as w from ${items_}) x), true)
where (select coalesce(sum(withholding), 0) from ${items_}) + ${purchaseRet} > 0;`);
  });

  // IVA cuatrimestral: se paga el día 14 del mes siguiente al cierre de cada periodo completo
  note("Pago de IVA (periodos cuatrimestrales completos después de la fecha de corte)");
  for (let k = -12; k <= 0; k++) {
    const [py, pm] = shift(ty, tm, k);
    if (![1, 5, 9].includes(pm)) continue;
    const pStart = iso(py, pm, 1);
    const [ey, em] = shift(py, pm, 3);
    const pEnd = iso(ey, em, daysIn(ey, em));
    const [ly, lm] = shift(ey, em, 1);
    const payDay = iso(ly, lm, 14);
    if (pStart <= cutoff || payDay > today) continue;
    const descontable = [...purchaseVatByMonth.entries()].filter(([m]) => m >= pStart && m <= pEnd).reduce((s, [, v]) => s + v, 0);
    const taxed = regular.filter((i) => i.fate !== "void" && i.fate !== "draft" && i.issue >= pStart && i.issue <= pEnd);
    flow(c.bank, payDay, -(taxed.reduce((s, i) => s + i.calc.vat - i.calc.ret.vat, 0) - descontable));
    const period = `${MONTHS[pm - 1]} a ${MONTHS[em - 1]} de ${ey}`;
    // Las castigadas también: el IVA se causó al facturar y el castigo no lo cambia
    const sales = `public.sales_invoices where company_id = ${id(C)} and status in ('posted', 'written_off') and not is_opening and issue_date between ${d(pStart)} and ${d(pEnd)}`;
    sql(`perform public.create_journal_entry(${id(C)}, ${d(payDay)}, ${q(`Pago de IVA de ${period} (formulario 300)`)}, (
  select jsonb_build_array(${line(acc(C, "2408"), `g - ${descontable}`, 0)}, ${line(tacc(tr(c.bank)), 0, `g - ${descontable} - r`)})
    || case when r > 0 then jsonb_build_array(${line(acc(C, "135517"), 0, "r")}) else '[]'::jsonb end
  from (select coalesce(sum(vat), 0) as g, coalesce(sum(ret_vat), 0) as r from ${sales}) x), true);`);
  }

  // Asientos en borrador (pendientes de revisar) en el mes en curso
  if (c.key === "c1") {
    note("Asientos en borrador");
    const draftDate = minD(dayOf(months[6], 3), today);
    sql(`perform public.create_journal_entry(${id(C)}, ${d(draftDate)}, 'Causación del mantenimiento del montacargas (falta la factura del proveedor)', jsonb_build_array(
  ${line(acc(C, "5135"), 950_000, 0)},
  ${line(acc(C, "2380"), 0, 950_000)}), false);`);
    sql(`perform public.create_journal_entry(${id(C)}, ${d(today)}, 'Compra de dotación para el personal de bodega (por revisar)', jsonb_build_array(
  ${line(acc(C, "5195"), 640_000, 0)},
  ${line(acc(C, "2380"), 0, 640_000)}), false);`);
  }

  // Conciliación: cada mes completo conciliado contra el extracto; el mes en curso queda pendiente
  note("Conciliación bancaria de los meses completos");
  for (const mo of months.filter((m) => !m.current)) {
    sql(`perform public.mark_reconciled(${id(C)}, array(
  select jl.id from public.journal_lines jl join public.journal_entries je on je.id = jl.entry_id
   where jl.company_id = ${id(C)} and jl.account_id = ${tacc(tr(c.bank))} and je.status = 'posted'
     and je.entry_date between ${d(mo.start)} and ${d(mo.last)}), ${d(mo.last)});`);
  }

  note("Usuarios: una invitación pendiente");
  sql(`perform public.invite_member(${id(C)}, ${q(c.invite.email)}, ${q(c.invite.role)});`);

  // Saldos iniciales: los previstos, o más si hace falta para que ninguna cuenta quede en rojo
  for (const t of c.treasury) {
    const byDate = new Map<string, number>();
    for (const f of flows) if (f.tr === t.key) byDate.set(f.date, (byDate.get(f.date) ?? 0) + f.amount);
    let run = 0;
    let low = 0;
    for (const day of [...byDate.keys()].sort()) {
      run += byDate.get(day)!;
      low = Math.min(low, run);
    }
    const step = t.kind === "caja" ? 100_000 : 1_000_000;
    const cushion = t.kind === "caja" ? 300_000 : Math.max(3_000_000, t.balance * 0.1);
    const balance = Math.max(t.balance, Math.ceil((cushion - low) / step) * step);
    for (let k = startOut; k < out.length; k++) out[k] = out[k].replaceAll(opening(t.key), String(balance));
    if (detail) console.log(`  ${c.name} · ${t.name}: inicial ${balance}, mínimo ${balance + low}, final ${balance + run}`);
  }

  return invs;
}

const plan1 = emitCompany(c1);
const plan2 = emitCompany(c2);

note("Fechas de registro: todo se crea en un instante, así que cada documento toma una hora de su propia fecha (hora de Bogotá)");
sql(`create temp table demo_co (id uuid primary key, t0 timestamptz not null) on commit drop;
insert into demo_co values
  (pg_temp.idx('c1'), timestamp ${q(`${cutoff} 08:00`)} at time zone 'America/Bogota'),
  (pg_temp.idx('c2'), timestamp ${q(`${cutoff} 10:30`)} at time zone 'America/Bogota');

-- Hora local de un día; si todavía no ha llegado (registros de hoy), justo antes de ahora y en el mismo orden
create or replace function pg_temp.ts(p_day date, p_minutes numeric) returns timestamptz language sql stable as $f$
  select case when t > now() then now() - (2000 - p_minutes) * interval '1 millisecond' else t end
    from (select ((p_day + time '00:00') + p_minutes * interval '1 minute') at time zone 'America/Bogota' as t) x
$f$;

update public.companies x set created_at = d.t0 from demo_co d where x.id = d.id;
update public.memberships x set created_at = d.t0 from demo_co d where x.company_id = d.id;
${[["treasury_accounts", 3], ["terceros", 10], ["products", 40], ["employees", 60]]
  .map(
    ([t, m]) => `update public.${t} x set created_at = d.t0 + (${m} + o.n) * interval '1 minute'
  from demo_co d, (select id, row_number() over (partition by company_id order by cmin::text::bigint, id) n from public.${t} where company_id in (select id from demo_co)) o
 where x.company_id = d.id and x.id = o.id;`,
  )
  .join("\n")}
update public.sales_invoices x
   set created_at = o.t,
       posted_at = case when x.posted_at is not null then least(o.t + interval '3 minutes', now()) end,
       voided_at = case when x.voided_at is not null then least(o.t + interval '10 minutes', now()) end
  from (select i.id,
               case when i.is_opening
                    then d.t0 + (80 + row_number() over (partition by i.company_id, i.is_opening order by i.issue_date, length(i.number), i.number)) * interval '1 minute'
                    else pg_temp.ts(i.issue_date, 450 + 17 * row_number() over (partition by i.company_id, i.issue_date order by length(i.number), i.number)) end as t
          from public.sales_invoices i join demo_co d on d.id = i.company_id) o
 where x.id = o.id;
update public.receipts x
   set created_at = o.t,
       voided_at = case when x.voided_at is not null then least(o.t + interval '5 minutes', now()) end
  from (select r.id, pg_temp.ts(r.receipt_date, 600 + 9 * row_number() over (partition by r.company_id, r.receipt_date order by r.number)) as t
          from public.receipts r where r.company_id in (select id from demo_co)) o
 where x.id = o.id;
update public.receivable_writeoffs x set created_at = pg_temp.ts(x.writeoff_date, 960)
  from demo_co d where x.company_id = d.id;
update public.impairment_runs x set created_at = pg_temp.ts(x.run_date, 1080)
  from demo_co d where x.company_id = d.id;
update public.payroll_runs x set created_at = pg_temp.ts(least(x.period_end - 2, ${d(today)}), 900)
  from demo_co d where x.company_id = d.id;
update public.journal_entries x set created_at = greatest(pg_temp.ts(x.entry_date, 420 + 4 * o.n), d.t0 + (100 + o.n) * interval '1 minute')
  from demo_co d, (select id, row_number() over (partition by company_id, entry_date order by cmin::text::bigint, id) n from public.journal_entries where company_id in (select id from demo_co)) o
 where x.company_id = d.id and x.id = o.id;`);

sql(`end
$demo$;`);

note("Resumen de lo creado");
sql(`select c.name as empresa,
       (select count(*) from public.sales_invoices i where i.company_id = c.id) as facturas,
       (select count(*) from public.receipts r where r.company_id = c.id) as cobros,
       (select count(*) from public.journal_entries e where e.company_id = c.id) as asientos,
       (select count(*) from public.payroll_runs p where p.company_id = c.id) as nominas,
       (select count(*) from public.receivable_writeoffs w where w.company_id = c.id) as castigos,
       (select count(*) from public.impairment_runs r where r.company_id = c.id) as deterioros,
       (select count(*) from public.terceros t where t.company_id = c.id) as terceros
  from public.companies c
 where c.created_by = (select id from auth.users where lower(email) = lower(${q(email)})) and c.nit in (${allNits})
 order by c.name;`);

// ---------------------------------------------------------------------------------------------
if (out.some((s) => s.includes("__SALDO_"))) throw new Error("Quedó un saldo inicial sin calcular");
const dir = join(process.cwd(), "scripts", "demo", "salida");
mkdirSync(dir, { recursive: true });
const file = join(dir, "demo.sql");
writeFileSync(file, out.join("\n") + "\n");
const count = (p: Inv[], f: Inv["fate"]) => p.filter((i) => i.fate === f).length;
console.log(`Listo: ${file}`);
for (const [c, p] of [[c1, plan1], [c2, plan2]] as const) {
  console.log(
    `  ${c.name}: ${p.length} facturas (${count(p, "paid")} pagadas, ${count(p, "open")} por cobrar, ${count(p, "partial")} con abono, ${count(p, "cash")} de contado, ${count(p, "void")} anulada, ${count(p, "draft")} en borrador)`,
  );
}
console.log(`\nAhora cárgalo en Supabase (fecha de corte ${cutoff}, datos hasta ${today}):`);
console.log(`  npx supabase@latest db query --remote -f scripts/demo/salida/demo.sql`);
console.log(`o pega el archivo en el SQL Editor del panel de Supabase y ejecútalo.`);
console.log(`Luego entra a la app con ${email} y su clave.`);
