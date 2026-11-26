// Facturas electrónicas de la DIAN (UBL 2.1): lee el XML que llega al correo, sea el contenedor
// AttachedDocument (que trae la factura adentro, en CDATA) o la factura, nota crédito o nota débito
// sola. Saca lo que necesita la cuenta personal: CUFE, fecha, quién la emite, a quién, y los valores.
import { child, childrenNamed, parseXml, textAt, type XmlElement } from "./xml";

export type DocType = "factura" | "nota_credito" | "nota_debito" | "documento_soporte";
export type InvoiceKind = "ingreso" | "compra" | "revisar";
export type Category =
  | "alimentacion"
  | "salud"
  | "educacion"
  | "vivienda"
  | "servicios"
  | "transporte"
  | "vestuario"
  | "tecnologia"
  | "entretenimiento"
  | "otros";

export type EParty = { id: string | null; name: string | null };
export type EInvoice = {
  cufe: string;
  docType: DocType;
  number: string | null;
  issueDate: string;
  issuer: EParty;
  customer: EParty;
  currency: string;
  subtotal: number; // sin impuestos, después de descuentos
  taxes: number; // IVA, impuesto al consumo y demás tributos
  total: number; // subtotal + impuestos
  description: string | null; // primeras líneas de la factura
};

export type ReadResult = { ok: true; invoice: EInvoice } | { ok: false; error: string; skip?: boolean };

const ROOTS: Record<string, { type: DocType; line: string; totals: string }> = {
  Invoice: { type: "factura", line: "InvoiceLine", totals: "LegalMonetaryTotal" },
  CreditNote: { type: "nota_credito", line: "CreditNoteLine", totals: "LegalMonetaryTotal" },
  DebitNote: { type: "nota_debito", line: "DebitNoteLine", totals: "RequestedMonetaryTotal" },
};

const round2 = (n: number) => Math.round(n * 100) / 100;

function num(el: XmlElement | null, name: string): number | null {
  const t = textAt(el, name);
  if (t === null) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

// Documento sin puntos ni dígito de verificación separado: «900.123.456-7» → «900123456»
export function normalizeId(v: string | null | undefined): string {
  return (v ?? "").split("-")[0].replace(/[^0-9A-Za-z]/g, "").toUpperCase();
}

function party(p: XmlElement | null): EParty {
  if (!p) return { id: null, name: null };
  const scheme = child(p, "PartyTaxScheme");
  const legal = child(p, "PartyLegalEntity");
  const rawId = textAt(scheme, "CompanyID") ?? textAt(legal, "CompanyID") ?? textAt(p, "PartyIdentification", "ID");
  const person = child(p, "Person");
  const personName = person ? clean([textAt(person, "FirstName"), textAt(person, "MiddleName"), textAt(person, "FamilyName")].filter(Boolean).join(" ")) : "";
  const name = textAt(scheme, "RegistrationName") ?? textAt(legal, "RegistrationName") ?? textAt(p, "PartyName", "Name") ?? (personName || null);
  const id = normalizeId(rawId);
  return { id: id || null, name: name ? clean(name) : null };
}

function fromDocument(doc: XmlElement): ReadResult {
  const root = ROOTS[doc.name];
  if (!root) {
    if (doc.name === "ApplicationResponse") return { ok: false, error: "Es la respuesta de validación de la DIAN, no la factura", skip: true };
    return { ok: false, error: "No es una factura electrónica" };
  }
  let docType = root.type;
  // Documento soporte en adquisiciones a no obligados a facturar: tipo 05
  if (doc.name === "Invoice" && textAt(doc, "InvoiceTypeCode") === "05") docType = "documento_soporte";

  const cufe = textAt(doc, "UUID");
  if (!cufe) return { ok: false, error: "La factura no trae CUFE" };
  const issueDate = textAt(doc, "IssueDate");
  if (!issueDate || !/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) return { ok: false, error: "La factura no trae la fecha" };

  const totals = child(doc, root.totals) ?? child(doc, "LegalMonetaryTotal");
  const taxSum = childrenNamed(doc, "TaxTotal").reduce((s, t) => s + (num(t, "TaxAmount") ?? 0), 0);
  const line = num(totals, "LineExtensionAmount") ?? num(totals, "TaxExclusiveAmount") ?? 0;
  const inclusive = num(totals, "TaxInclusiveAmount") ?? line + taxSum;
  const allowance = num(totals, "AllowanceTotalAmount") ?? 0;
  const charge = num(totals, "ChargeTotalAmount") ?? 0;
  const payable = num(totals, "PayableAmount");
  const subtotal = round2(Math.max(0, line - allowance + charge));
  const taxes = round2(Math.max(0, inclusive - line));
  let total = round2(subtotal + taxes);
  if (total === 0 && payable && payable > 0) total = round2(payable);

  const description = childrenNamed(doc, root.line)
    .slice(0, 5)
    .map((l) => textAt(l, "Item", "Description"))
    .filter((d): d is string => !!d)
    .map(clean)
    .join(" · ")
    .slice(0, 500);

  return {
    ok: true,
    invoice: {
      cufe: cufe.trim(),
      docType,
      number: textAt(doc, "ID"),
      issueDate,
      issuer: party(child(doc, "AccountingSupplierParty", "Party")),
      customer: party(child(doc, "AccountingCustomerParty", "Party")),
      currency: (textAt(doc, "DocumentCurrencyCode") ?? "COP").toUpperCase().slice(0, 3),
      subtotal,
      taxes,
      total,
      description: description || null,
    },
  };
}

// Lee el texto de un XML de factura electrónica
export function readEInvoice(xml: string): ReadResult {
  let root: XmlElement;
  try {
    root = parseXml(xml);
  } catch {
    return { ok: false, error: "No es un XML válido" };
  }
  if (root.name === "AttachedDocument") {
    // La factura viaja adentro, en cac:Attachment/cac:ExternalReference/cbc:Description
    const inner = textAt(root, "Attachment", "ExternalReference", "Description");
    if (!inner) return { ok: false, error: "El contenedor no trae la factura" };
    let doc: XmlElement;
    try {
      doc = parseXml(inner);
    } catch {
      return { ok: false, error: "La factura que viene en el contenedor no es un XML válido" };
    }
    return fromDocument(doc);
  }
  return fromDocument(root);
}

// Dígito de verificación del NIT (algoritmo de la DIAN, módulo 11)
export function nitDv(digits: string): number {
  const weights = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
  const d = digits.replace(/\D/g, "").split("").reverse();
  let sum = 0;
  for (let i = 0; i < d.length && i < weights.length; i++) sum += Number(d[i]) * weights[i];
  const r = sum % 11;
  return r > 1 ? 11 - r : r;
}

// ¿Es el mismo documento? Acepta puntos, guion y el dígito de verificación pegado al final.
export function sameId(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normalizeId(a).replace(/^0+/, "");
  const y = normalizeId(b).replace(/^0+/, "");
  if (!x || !y) return false;
  if (x === y) return true;
  const withDv = (long: string, short: string) =>
    /^\d+$/.test(long) && long.length === short.length + 1 && long.startsWith(short) && Number(long.slice(-1)) === nitDv(short);
  return withDv(x, y) || withDv(y, x);
}

// Las que emite la persona son ingreso; las que le emiten, compra; si no aparece su documento, por revisar
export function classifyInvoice(inv: Pick<EInvoice, "issuer" | "customer">, ownId: string): InvoiceKind {
  if (sameId(inv.issuer.id, ownId)) return "ingreso";
  if (sameId(inv.customer.id, ownId)) return "compra";
  return "revisar";
}

// Categoría de una compra según quién la vende y qué dice la factura. La persona la puede cambiar.
const CATEGORY_RULES: [Category, RegExp][] = [
  // Cadenas de mercado primero: algunas se llaman «supertiendas y droguerías»
  ["alimentacion", /\b(supertiendas|olimpica|exito|carulla|jumbo|cencosud|koba|tiendas d1|jeronimo martins|makro|pricesmart|surtimax|supermercado|supermerc|minimercado|autoservicio)\b/],
  ["salud", /\b(drogueria|droguerias|farmacia|farmacias|clinica|hospital|medico|medica|medicos|odontolog\w*|laboratorio|eps|salud|optica|cruz verde|pharma\w*|ips)\b/],
  ["educacion", /\b(colegio|universidad|escuela|instituto|educacion|educativa|academia|jardin infantil|libreria|matricula|pension escolar|curso|cursos)\b/],
  ["alimentacion", /\b(mercado|restaurante|panaderia|comidas?|alimentos?|fruver|carnes|cafe|pizza\w*|burger|rappi|fruteria|asadero|heladeria)\b/],
  ["transporte", /\b(gasolina|combustibles?|estacion de servicio|eds|terpel|primax|biomax|texaco|peajes?|parqueaderos?|taxis?|uber|didi|cabify|aerolinea|avianca|latam|wingo|transportes?|llantas|repuestos|taller)\b/],
  ["servicios", /\b(energia|acueducto|alcantarillado|gas natural|gases del|vanti|air-e|electricaribe|triple a|epm|codensa|enel|claro|movistar|tigo|etb|wom|internet|telecomunicaciones|celular|aseo)\b/],
  ["vivienda", /\b(arrendamientos?|inmobiliaria|propiedad horizontal|conjunto residencial|edificio|administracion|ferreteria|homecenter|constructora)\b/],
  ["vestuario", /\b(ropa|calzado|zapatos|zapateria|moda|textiles?|confecciones|vestuario|boutique|arturo calle|koaj|studio f)\b/],
  ["tecnologia", /\b(tecnologia|computadores?|celulares|electronica|alkosto|ktronix|apple|samsung|software)\b/],
  ["entretenimiento", /\b(cine|cinemas?|cinecolombia|teatro|netflix|spotify|disney|hbo|entretenimiento|gimnasio|bodytech|smart fit|hotel|hoteles|turismo|boleteria)\b/],
];

export function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function guessCategory(name: string | null, description: string | null): Category {
  const s = stripAccents(`${name ?? ""} ${description ?? ""}`);
  for (const [cat, re] of CATEGORY_RULES) if (re.test(s)) return cat;
  return "otros";
}
