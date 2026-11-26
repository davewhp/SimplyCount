import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeEntities, mentions, parseFeed, parsePage, pickNews } from "./watch";

const KEYWORDS = ["UVT", "Unidad de Valor Tributario", "salario mínimo", "retención en la fuente", "reforma tributaria"];

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>INCP</title><description></description>
<item><title>Procedimiento para que una ESAL sea del Régimen Tributario Especial</title><link>https://incp.org.co/a</link></item>
<item><title><![CDATA[DIAN propone fijar la Unidad de Valor Tributario de 2027 en $55.673]]></title>
  <link>https://incp.org.co/uvt-2027</link>
  <description><![CDATA[<p>La DIAN public&oacute; un proyecto&#8230;</p>]]></description></item>
<item><title>Base para liquidar sanciones por incumplimiento de ex&#243;gena municipal</title><link>https://incp.org.co/b</link></item>
<item><title>Gobierno fija el SALARIO MINIMO de 2027</title><link>https://incp.org.co/smmlv</link></item>
<item><title></title><link>https://incp.org.co/vacia</link></item>
</channel></rss>`;

test("lee un canal RSS y se queda con lo que menciona las palabras vigiladas", () => {
  const items = parseFeed(RSS);
  assert.equal(items.length, 4);
  assert.equal(items[1].title, "DIAN propone fijar la Unidad de Valor Tributario de 2027 en $55.673");
  assert.equal(items[1].url, "https://incp.org.co/uvt-2027");
  assert.equal(items[2].title, "Base para liquidar sanciones por incumplimiento de exógena municipal");
  const news = pickNews(items, KEYWORDS);
  assert.deepEqual(
    news.map((n) => n.url),
    ["https://incp.org.co/uvt-2027", "https://incp.org.co/smmlv"],
  );
});

test("Atom: el enlace va en href", () => {
  const atom = `<feed><entry><title>Reforma tributaria: texto aprobado</title><link href="https://ejemplo.gov.co/r"/><summary>x</summary></entry></feed>`;
  assert.deepEqual(parseFeed(atom), [{ title: "Reforma tributaria: texto aprobado", url: "https://ejemplo.gov.co/r", detail: "x" }]);
});

test("palabras completas, sin importar tildes ni mayúsculas", () => {
  assert.equal(mentions("Nueva UVT para 2027", ["UVT"]), true);
  assert.equal(mentions("Cambios en la RETENCION EN LA FUENTE", ["retención en la fuente"]), true);
  assert.equal(mentions("Las UVTS del año", ["UVT"]), false);
  assert.equal(pickNews(parsePage(`<a href="/x">Cambios en la retenci&oacute;n en la fuente</a>`, "https://a.gov.co/"), KEYWORDS).length, 1);
  assert.equal(mentions("Estatuto Tributario de Bogotá", KEYWORDS), false);
});

test("página web: enlaces con texto, direcciones completas y sin repetir", () => {
  const html = `<ul>
    <li><a href="/normatividad/Resolucion-000250.pdf">Resolución 000250 de 2026: valor de la UVT para 2027</a></li>
    <li><a href="https://otra.gov.co/x">Inicio</a></li>
    <li><a href='/normatividad/Resolucion-000250.pdf'>Resolución 000250 de 2026: valor de la UVT para 2027</a></li>
    <li><a href="javascript:void(0)">Decreto de retención en la fuente (ver detalle)</a></li>
  </ul>`;
  const news = pickNews(parsePage(html, "https://www.dian.gov.co/normatividad/Paginas/x.aspx"), KEYWORDS);
  assert.deepEqual(news, [
    { title: "Resolución 000250 de 2026: valor de la UVT para 2027", url: "https://www.dian.gov.co/normatividad/Resolucion-000250.pdf", detail: null },
    { title: "Decreto de retención en la fuente (ver detalle)", url: null, detail: null },
  ]);
});

test("entidades HTML", () => {
  assert.equal(decodeEntities("Retenci&oacute;n &amp; IVA &#8211; 2027 &#x24; &Ntilde; &zzz;"), "Retención & IVA – 2027 $ Ñ &zzz;");
});
