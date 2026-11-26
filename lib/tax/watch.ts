// Lectura de las fuentes que vigila la tarea diaria (canales RSS o páginas web). Funciones puras:
// reciben el texto descargado y devuelven las novedades que mencionan las palabras vigiladas.
// Nada de esto cambia un valor: solo crea avisos para que un administrador los revise.

export type WatchItem = { title: string; url: string | null; detail: string | null };

// Entidades frecuentes en páginas en español («Retenci&oacute;n»); las numéricas se leen todas
const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", uuml: "ü",
  Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", Uuml: "Ü",
  iquest: "¿", iexcl: "¡", laquo: "«", raquo: "»", ndash: "–", mdash: "—", hellip: "…",
  ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", ordm: "º", ordf: "ª", deg: "°", euro: "€",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e.startsWith("#")) {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return NAMED[e] ?? NAMED[e.toLowerCase()] ?? m;
  });
}

export function stripTags(html: string): string {
  const noCdata = html.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  const noCode = noCdata.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ");
  return decodeEntities(noCode.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

// Sin tildes y en minúsculas, para comparar «retención» con «RETENCION»
export function normalize(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Palabra o frase completa: «UVT» no coincide con «UVTS» ni con «auvt»
export function mentions(text: string, keywords: readonly string[]): boolean {
  const t = normalize(text);
  return keywords.some((k) => {
    const n = normalize(k.trim());
    return n.length > 0 && new RegExp(`(^|[^a-z0-9])${escapeRe(n)}($|[^a-z0-9])`).test(t);
  });
}

const httpUrl = (s: string) => (/^https?:\/\//i.test(s) ? s : null);

// RSS 2.0 (<item>) o Atom (<entry>)
export function parseFeed(xml: string): WatchItem[] {
  const out: WatchItem[] = [];
  const blocks = [...xml.matchAll(/<item\b[\s\S]*?<\/item>/gi), ...xml.matchAll(/<entry\b[\s\S]*?<\/entry>/gi)];
  for (const m of blocks) {
    const block = m[0];
    const tag = (name: string) => {
      const r = block.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)<\\/${name}>`, "i"));
      return r ? stripTags(r[1]) : "";
    };
    const title = tag("title");
    if (!title) continue;
    const href = block.match(/<link\b[^>]*href\s*=\s*["']([^"']+)["']/i)?.[1];
    const link = httpUrl(decodeEntities(href ?? tag("link")).trim());
    const detail = (tag("description") || tag("summary")).slice(0, 280);
    out.push({ title: title.slice(0, 300), url: link, detail: detail || null });
  }
  return out;
}

// Página web: los enlaces (con su texto) suelen ser la lista de normas nuevas
export function parsePage(html: string, baseUrl: string): WatchItem[] {
  const out: WatchItem[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const title = stripTags(m[2]);
    if (title.length < 12) continue;
    let url: string | null = null;
    try {
      url = httpUrl(new URL(decodeEntities(m[1]), baseUrl).toString());
    } catch {
      url = null;
    }
    out.push({ title: title.slice(0, 300), url, detail: null });
  }
  return out;
}

// Novedades cuyo título menciona alguna palabra vigilada, sin repetir, hasta `max`
export function pickNews(items: readonly WatchItem[], keywords: readonly string[], max = 5): WatchItem[] {
  const seen = new Set<string>();
  const out: WatchItem[] = [];
  for (const it of items) {
    const key = it.url ?? normalize(it.title);
    if (seen.has(key) || !mentions(it.title, keywords)) continue;
    seen.add(key);
    out.push(it);
    if (out.length >= max) break;
  }
  return out;
}
