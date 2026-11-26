import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { parseXml, textAt, decodeXmlBytes } from "./xml";
import { classifyInvoice, guessCategory, nitDv, readEInvoice, sameId } from "./einvoice";
import { unzip } from "./unzip";
import { readInvoiceFiles } from "./files";

const PERSONA = "1045678901";

// Factura de una droguería a la persona (UBL 2.1 de la DIAN, recortada)
const FACTURA = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <!-- Comentario del proveedor tecnológico -->
  <cbc:UBLVersionID>UBL 2.1</cbc:UBLVersionID>
  <cbc:ID>FEDC4521</cbc:ID>
  <cbc:UUID schemeID="1" schemeName="CUFE-SHA384">a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6</cbc:UUID>
  <cbc:IssueDate>2026-11-14</cbc:IssueDate>
  <cbc:InvoiceTypeCode>01</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>COP</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyName><cbc:Name>Droguería Central</cbc:Name></cac:PartyName>
      <cac:PartyTaxScheme>
        <cbc:RegistrationName>DROGUERÍA CENTRAL &amp; CÍA S.A.S.</cbc:RegistrationName>
        <cbc:CompanyID schemeAgencyID="195" schemeID="7" schemeName="31">900123456</cbc:CompanyID>
      </cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PartyTaxScheme>
        <cbc:RegistrationName>Laura Gómez</cbc:RegistrationName>
        <cbc:CompanyID schemeName="13">1045678901</cbc:CompanyID>
      </cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:TaxTotal><cbc:TaxAmount currencyID="COP">30400.00</cbc:TaxAmount></cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="COP">160000.00</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="COP">160000.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="COP">190400.00</cbc:TaxInclusiveAmount>
    <cbc:AllowanceTotalAmount currencyID="COP">4000.00</cbc:AllowanceTotalAmount>
    <cbc:PayableAmount currencyID="COP">186400.00</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cac:Item><cbc:Description>Acetaminofén 500 mg x 100</cbc:Description></cac:Item>
  </cac:InvoiceLine>
  <cac:InvoiceLine>
    <cbc:ID>2</cbc:ID>
    <cac:Item><cbc:Description>Vitamina C</cbc:Description></cac:Item>
  </cac:InvoiceLine>
</Invoice>`;

// Factura que emite la persona, dentro del contenedor AttachedDocument que llega al correo
const EMITIDA = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns:cac="urn:cac" xmlns:cbc="urn:cbc">
  <cbc:ID>SETP990000002</cbc:ID>
  <cbc:UUID schemeName="CUFE-SHA384">ffff0000ffff0000ffff0000ffff0000</cbc:UUID>
  <cbc:IssueDate>2026-11-02</cbc:IssueDate>
  <cac:AccountingSupplierParty><cac:Party>
    <cac:PartyLegalEntity><cbc:RegistrationName>Laura Gómez</cbc:RegistrationName><cbc:CompanyID schemeID="2">1045678901</cbc:CompanyID></cac:PartyLegalEntity>
  </cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party>
    <cac:PartyTaxScheme><cbc:RegistrationName>Agencia Norte S.A.S.</cbc:RegistrationName><cbc:CompanyID>901234567</cbc:CompanyID></cac:PartyTaxScheme>
  </cac:Party></cac:AccountingCustomerParty>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount>2400000</cbc:LineExtensionAmount>
    <cbc:TaxInclusiveAmount>2400000</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount>2400000</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine><cac:Item><cbc:Description>Diseño de marca</cbc:Description></cac:Item></cac:InvoiceLine>
</Invoice>`;

const CONTENEDOR = `<?xml version="1.0" encoding="UTF-8"?>
<AttachedDocument xmlns="urn:oasis:names:specification:ubl:schema:xsd:AttachedDocument-2" xmlns:cac="urn:cac" xmlns:cbc="urn:cbc">
  <cbc:ID>SETP990000002</cbc:ID>
  <cac:Attachment>
    <cac:ExternalReference>
      <cbc:MimeCode>text/xml</cbc:MimeCode>
      <cbc:Description><![CDATA[${EMITIDA}]]></cbc:Description>
    </cac:ExternalReference>
  </cac:Attachment>
  <cac:ParentDocumentLineReference><cac:DocumentReference><cac:Attachment><cac:ExternalReference>
    <cbc:Description><![CDATA[<ApplicationResponse><cbc:ResponseCode>02</cbc:ResponseCode></ApplicationResponse>]]></cbc:Description>
  </cac:ExternalReference></cac:Attachment></cac:DocumentReference></cac:ParentDocumentLineReference>
</AttachedDocument>`;

const NOTA_CREDITO = `<CreditNote xmlns:cac="urn:cac" xmlns:cbc="urn:cbc">
  <cbc:ID>NC-12</cbc:ID><cbc:UUID>cude-0001-0002-0003</cbc:UUID><cbc:IssueDate>2026-11-20</cbc:IssueDate>
  <cac:AccountingSupplierParty><cac:Party><cac:PartyTaxScheme><cbc:RegistrationName>Droguería Central</cbc:RegistrationName><cbc:CompanyID>900123456</cbc:CompanyID></cac:PartyTaxScheme></cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party><cac:PartyTaxScheme><cbc:CompanyID>1.045.678.901</cbc:CompanyID></cac:PartyTaxScheme></cac:Party></cac:AccountingCustomerParty>
  <cac:LegalMonetaryTotal><cbc:LineExtensionAmount>10000</cbc:LineExtensionAmount><cbc:TaxInclusiveAmount>11900</cbc:TaxInclusiveAmount><cbc:PayableAmount>11900</cbc:PayableAmount></cac:LegalMonetaryTotal>
  <cac:CreditNoteLine><cac:Item><cbc:Description>Devolución</cbc:Description></cac:Item></cac:CreditNoteLine>
</CreditNote>`;

const NOTA_DEBITO = `<DebitNote xmlns:cac="urn:cac" xmlns:cbc="urn:cbc">
  <cbc:UUID>cude-debito-0001</cbc:UUID><cbc:IssueDate>2026-10-05</cbc:IssueDate>
  <cac:AccountingSupplierParty><cac:Party><cac:PartyTaxScheme><cbc:CompanyID>900123456</cbc:CompanyID></cac:PartyTaxScheme></cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party><cac:PartyTaxScheme><cbc:CompanyID>10456789016</cbc:CompanyID></cac:PartyTaxScheme></cac:Party></cac:AccountingCustomerParty>
  <cac:RequestedMonetaryTotal><cbc:LineExtensionAmount>5000</cbc:LineExtensionAmount><cbc:TaxInclusiveAmount>5950</cbc:TaxInclusiveAmount><cbc:PayableAmount>5950</cbc:PayableAmount></cac:RequestedMonetaryTotal>
</DebitNote>`;

// ZIP mínimo, como el que manda el proveedor: XML comprimido y PDF guardado sin comprimir
function makeZip(files: { name: string; data: Uint8Array; deflate: boolean }[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = new TextEncoder().encode(f.name);
    const body = f.deflate ? new Uint8Array(deflateRawSync(f.data)) : f.data;
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, f.deflate ? 8 : 0, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, f.data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const cen = new Uint8Array(46 + name.length);
    const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, f.deflate ? 8 : 0, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, f.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cen.set(name, 46);
    parts.push(local, body);
    central.push(cen);
    offset += local.length + body.length;
  }
  const centralSize = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((s, a) => s + a.length, 0));
  let p = 0;
  for (const a of all) {
    out.set(a, p);
    p += a.length;
  }
  return out;
}

const enc = (s: string) => new TextEncoder().encode(s);

test("el lector de XML entiende prefijos, entidades, comentarios y CDATA", () => {
  const root = parseXml(`<?xml version="1.0"?><a:r x="1 &amp; 2"><!-- no --><b:c>uno &lt; dos &#233;</b:c><d><![CDATA[<x>&amp;</x>]]></d><e/></a:r>`);
  assert.equal(root.name, "r");
  assert.equal(root.attrs.x, "1 & 2");
  assert.equal(textAt(root, "c"), "uno < dos é");
  assert.equal(textAt(root, "d"), "<x>&amp;</x>");
  assert.equal(root.children.length, 3);
  assert.throws(() => parseXml("<a></b>"));
  assert.throws(() => parseXml("<a>"));
  assert.equal(decodeXmlBytes(new Uint8Array([0x3c, 0x3f, 0x78, 0x6d, 0x6c, 0x20, 0x65, 0x6e, 0x63, 0x6f, 0x64, 0x69, 0x6e, 0x67, 0x3d, 0x22, 0x49, 0x53, 0x4f, 0x2d, 0x38, 0x38, 0x35, 0x39, 0x2d, 0x31, 0x22, 0x3f, 0x3e, 0x3c, 0x61, 0x3e, 0xe9, 0x3c, 0x2f, 0x61, 0x3e])), '<?xml encoding="ISO-8859-1"?><a>é</a>');
});

test("factura recibida: valores, CUFE, partes y descripción", () => {
  const r = readEInvoice(FACTURA);
  assert.ok(r.ok);
  if (!r.ok) return;
  const inv = r.invoice;
  assert.equal(inv.cufe, "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6");
  assert.equal(inv.docType, "factura");
  assert.equal(inv.number, "FEDC4521");
  assert.equal(inv.issueDate, "2026-11-14");
  assert.equal(inv.issuer.id, "900123456");
  assert.equal(inv.issuer.name, "DROGUERÍA CENTRAL & CÍA S.A.S.");
  assert.equal(inv.customer.id, "1045678901");
  assert.equal(inv.subtotal, 156000); // 160.000 − 4.000 de descuento
  assert.equal(inv.taxes, 30400);
  assert.equal(inv.total, 186400);
  assert.equal(inv.description, "Acetaminofén 500 mg x 100 · Vitamina C");
  assert.equal(classifyInvoice(inv, PERSONA), "compra");
  assert.equal(guessCategory(inv.issuer.name, inv.description), "salud");
});

test("el contenedor AttachedDocument trae la factura que emitió la persona", () => {
  const r = readEInvoice(CONTENEDOR);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.invoice.number, "SETP990000002");
  assert.equal(r.invoice.issuer.name, "Laura Gómez");
  assert.equal(r.invoice.subtotal, 2400000);
  assert.equal(r.invoice.total, 2400000);
  assert.equal(classifyInvoice(r.invoice, "1.045.678.901"), "ingreso");
  assert.equal(classifyInvoice(r.invoice, "79123456"), "revisar");
});

test("notas crédito y débito, documento con DV pegado y respuesta de la DIAN", () => {
  const nc = readEInvoice(NOTA_CREDITO);
  assert.ok(nc.ok && nc.invoice.docType === "nota_credito" && nc.invoice.total === 11900);
  assert.equal(nc.ok && classifyInvoice(nc.invoice, PERSONA), "compra");
  const nd = readEInvoice(NOTA_DEBITO);
  assert.ok(nd.ok && nd.invoice.docType === "nota_debito" && nd.invoice.total === 5950 && nd.invoice.subtotal === 5000);
  // 10456789016: la cédula con su dígito de verificación pegado
  assert.equal(nitDv("1045678901"), 6);
  assert.equal(nd.ok && classifyInvoice(nd.invoice, PERSONA), "compra");
  assert.ok(sameId("900.123.456-7", "900123456"));
  assert.ok(!sameId("10456789015", "1045678901"));
  const resp = readEInvoice("<ApplicationResponse><ID>1</ID></ApplicationResponse>");
  assert.ok(!resp.ok && resp.skip);
  const bad = readEInvoice("<html><body>hola</body></html>");
  assert.ok(!bad.ok && !bad.skip);
  assert.ok(!readEInvoice("no es xml <").ok);
});

test("categorías de compras", () => {
  assert.equal(guessCategory("SUPERTIENDAS Y DROGUERIAS OLIMPICA S.A.", null), "alimentacion");
  assert.equal(guessCategory("Colegio Los Almendros", "Pensión noviembre"), "educacion");
  assert.equal(guessCategory("Estación de Servicio Terpel", null), "transporte");
  assert.equal(guessCategory("Gases del Caribe S.A. E.S.P.", null), "servicios");
  assert.equal(guessCategory("Panadería La Espiga", null), "alimentacion");
  assert.equal(guessCategory("Comercial XYZ", "Tornillos"), "otros");
});

test("ZIP con el XML comprimido y el PDF, también dentro de otro ZIP", async () => {
  const pdf = enc("%PDF-1.4 falso");
  const zip = makeZip([
    { name: "ad09001234560002600000001.xml", data: enc(CONTENEDOR), deflate: true },
    { name: "carpeta/", data: new Uint8Array(), deflate: false },
    { name: "fv09001234560002600000001.pdf", data: pdf, deflate: false },
  ]);
  const entries = await unzip(zip);
  assert.deepEqual(
    entries.map((e) => e.name),
    ["ad09001234560002600000001.xml", "fv09001234560002600000001.pdf"],
  );
  assert.equal(new TextDecoder().decode(entries[0].data), CONTENEDOR);
  assert.deepEqual(entries[1].data, pdf);

  const outer = makeZip([
    { name: "facturas/uno.zip", data: zip, deflate: true },
    { name: "factura-droguria.xml", data: enc(FACTURA), deflate: true },
  ]);
  const report = await readInvoiceFiles([
    { name: "noviembre.zip", bytes: outer },
    { name: "repetida.xml", bytes: enc(FACTURA) },
    { name: "respuesta.xml", bytes: enc("<ApplicationResponse/>") },
    { name: "foto.jpg", bytes: enc("x") },
    { name: "dañado.zip", bytes: enc("no es un zip de verdad, solo texto") },
  ]);
  assert.equal(report.items.length, 2);
  assert.equal(report.repeated, 1);
  assert.deepEqual(
    report.problems.map((p) => p.file),
    ["foto.jpg", "dañado.zip"],
  );
  assert.ok(report.items.some((i) => i.file === "noviembre.zip › uno.zip › ad09001234560002600000001.xml"));
});
