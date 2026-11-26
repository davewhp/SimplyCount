// Lee los archivos que la persona arrastra (XML o ZIP, también ZIP dentro de ZIP) y devuelve las
// facturas que encontró, sin repetir CUFE, y lo que no se pudo leer.
import { readEInvoice, type EInvoice } from "./einvoice";
import { unzip } from "./unzip";
import { decodeXmlBytes } from "./xml";

export type InputFile = { name: string; bytes: Uint8Array };
export type ReadItem = { file: string; invoice: EInvoice };
export type ReadProblem = { file: string; error: string };
export type ReadReport = { items: ReadItem[]; problems: ReadProblem[]; repeated: number };

export const MAX_FILE_BYTES = 15 * 1024 * 1024;

const baseName = (path: string) => path.split(/[\\/]/).pop() || path;

export async function readInvoiceFiles(files: readonly InputFile[]): Promise<ReadReport> {
  const items: ReadItem[] = [];
  const problems: ReadProblem[] = [];
  const seen = new Set<string>();
  let repeated = 0;

  function readXml(label: string, bytes: Uint8Array) {
    const r = readEInvoice(decodeXmlBytes(bytes));
    if (r.ok) {
      if (seen.has(r.invoice.cufe)) {
        repeated++;
        return;
      }
      seen.add(r.invoice.cufe);
      items.push({ file: label, invoice: r.invoice });
    } else if (!r.skip) {
      problems.push({ file: label, error: r.error });
    }
  }

  async function readZip(label: string, bytes: Uint8Array, depth: number) {
    let entries;
    try {
      entries = await unzip(bytes);
    } catch (e) {
      problems.push({ file: label, error: e instanceof Error ? e.message : "No se pudo abrir el ZIP" });
      return;
    }
    const xmls = entries.filter((e) => e.name.toLowerCase().endsWith(".xml"));
    const zips = depth < 2 ? entries.filter((e) => e.name.toLowerCase().endsWith(".zip")) : [];
    if (xmls.length === 0 && zips.length === 0) {
      problems.push({ file: label, error: "El ZIP no trae archivos XML" });
      return;
    }
    for (const x of xmls) readXml(`${label} › ${baseName(x.name)}`, x.data);
    for (const z of zips) await readZip(`${label} › ${baseName(z.name)}`, z.data, depth + 1);
  }

  for (const f of files) {
    const lower = f.name.toLowerCase();
    if (f.bytes.length > MAX_FILE_BYTES) problems.push({ file: f.name, error: "El archivo pesa más de 15 MB" });
    else if (lower.endsWith(".zip")) await readZip(f.name, f.bytes, 1);
    else if (lower.endsWith(".xml")) readXml(f.name, f.bytes);
    else problems.push({ file: f.name, error: "Solo leemos archivos XML o ZIP" });
  }
  return { items, problems, repeated };
}
