// Lector de XML pequeño y sin dependencias, suficiente para las facturas electrónicas de la DIAN
// (UBL 2.1). Arma un árbol de elementos con el nombre local (sin el prefijo cbc:, cac:…), los
// atributos y el texto, incluido el CDATA donde el contenedor AttachedDocument trae la factura.
// Corre igual en el navegador y en las pruebas (Node), que no tiene DOMParser.

export type XmlElement = { name: string; attrs: Record<string, string>; children: XmlElement[]; text: string };

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function decodeXmlEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return NAMED[e] ?? m;
  });
}

const localName = (qname: string) => {
  const i = qname.indexOf(":");
  return i >= 0 ? qname.slice(i + 1) : qname;
};

export function parseXml(source: string): XmlElement {
  const s = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
  const doc: XmlElement = { name: "#document", attrs: {}, children: [], text: "" };
  const stack: XmlElement[] = [doc];
  const top = () => stack[stack.length - 1];
  const n = s.length;
  let i = 0;

  while (i < n) {
    const lt = s.indexOf("<", i);
    if (lt < 0) {
      if (stack.length > 1) top().text += decodeXmlEntities(s.slice(i));
      break;
    }
    if (lt > i && stack.length > 1) top().text += decodeXmlEntities(s.slice(i, lt));

    if (s.startsWith("<!--", lt)) {
      const end = s.indexOf("-->", lt + 4);
      if (end < 0) throw new Error("Comentario sin cerrar");
      i = end + 3;
      continue;
    }
    if (s.startsWith("<![CDATA[", lt)) {
      const end = s.indexOf("]]>", lt + 9);
      if (end < 0) throw new Error("CDATA sin cerrar");
      if (stack.length > 1) top().text += s.slice(lt + 9, end);
      i = end + 3;
      continue;
    }
    if (s.startsWith("<?", lt)) {
      const end = s.indexOf("?>", lt + 2);
      if (end < 0) throw new Error("Instrucción sin cerrar");
      i = end + 2;
      continue;
    }
    if (s.startsWith("<!", lt)) {
      const end = s.indexOf(">", lt + 2);
      if (end < 0) throw new Error("Declaración sin cerrar");
      i = end + 1;
      continue;
    }
    if (s[lt + 1] === "/") {
      const end = s.indexOf(">", lt + 2);
      if (end < 0) throw new Error("Etiqueta sin cerrar");
      const name = localName(s.slice(lt + 2, end).trim());
      let k = stack.length - 1;
      while (k > 0 && stack[k].name !== name) k--;
      if (k === 0) throw new Error(`Cierre inesperado de ${name}`);
      stack.length = k;
      i = end + 1;
      continue;
    }

    // Etiqueta de apertura: busca el «>» que la cierra sin contar los que van entre comillas
    let j = lt + 1;
    let quote = "";
    while (j < n) {
      const c = s[j];
      if (quote) {
        if (c === quote) quote = "";
      } else if (c === '"' || c === "'") {
        quote = c;
      } else if (c === ">") {
        break;
      }
      j++;
    }
    if (j >= n) throw new Error("Etiqueta sin cerrar");
    let inner = s.slice(lt + 1, j);
    const selfClosing = inner.endsWith("/");
    if (selfClosing) inner = inner.slice(0, -1);
    const m = /^[^\s/>]+/.exec(inner);
    if (!m) throw new Error("Etiqueta sin nombre");
    const el: XmlElement = { name: localName(m[0]), attrs: {}, children: [], text: "" };
    const attrRe = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    const rest = inner.slice(m[0].length);
    let a: RegExpExecArray | null;
    while ((a = attrRe.exec(rest))) el.attrs[localName(a[1])] = decodeXmlEntities(a[2] ?? a[3] ?? "");
    top().children.push(el);
    if (!selfClosing) stack.push(el);
    i = j + 1;
  }

  if (stack.length > 1) throw new Error(`Falta cerrar ${top().name}`);
  const root = doc.children[0];
  if (!root) throw new Error("El archivo no tiene contenido XML");
  return root;
}

// Primer hijo con ese nombre, siguiendo la ruta: child(factura, "LegalMonetaryTotal", "PayableAmount")
export function child(el: XmlElement | null | undefined, ...path: string[]): XmlElement | null {
  let cur: XmlElement | null = el ?? null;
  for (const name of path) {
    if (!cur) return null;
    cur = cur.children.find((c) => c.name === name) ?? null;
  }
  return cur;
}

export function childrenNamed(el: XmlElement | null | undefined, name: string): XmlElement[] {
  return el ? el.children.filter((c) => c.name === name) : [];
}

// Texto del elemento de la ruta, sin espacios a los lados; null si no hay
export function textAt(el: XmlElement | null | undefined, ...path: string[]): string | null {
  const t = child(el, ...path)?.text.trim();
  return t ? t : null;
}

// Decodifica los bytes según la codificación que declara el XML (casi siempre UTF-8)
export function decodeXmlBytes(bytes: Uint8Array): string {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 200));
  const enc = /encoding\s*=\s*["']([A-Za-z0-9_-]+)["']/.exec(head)?.[1]?.toLowerCase();
  if (enc && enc !== "utf-8" && enc !== "utf8") {
    try {
      return new TextDecoder(enc).decode(bytes);
    } catch {
      // Codificación desconocida: se intenta como UTF-8
    }
  }
  return new TextDecoder("utf-8").decode(bytes);
}
