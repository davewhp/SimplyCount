// Abre los ZIP que llegan al correo con la factura electrónica (XML + PDF), sin librerías: lee el
// directorio central del ZIP y descomprime cada archivo con DecompressionStream, que traen los
// navegadores actuales y Node.

export type ZipEntry = { name: string; data: Uint8Array };

const SIG_END = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;

async function inflateRaw(raw: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([new Uint8Array(raw)]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function unzip(bytes: Uint8Array): Promise<ZipEntry[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 22) throw new Error("El archivo no es un ZIP válido");

  // Fin del directorio central: está en los últimos 22 bytes más el comentario (hasta 65 535)
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === SIG_END) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error("El archivo no es un ZIP válido");
  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  if (count === 0xffff || p === 0xffffffff) throw new Error("El ZIP es demasiado grande");

  const out: ZipEntry[] = [];
  const decoder = new TextDecoder("utf-8");
  for (let k = 0; k < count; k++) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== SIG_CENTRAL) throw new Error("El ZIP está dañado");
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith("/")) continue; // carpeta
    if (flags & 0x1) throw new Error("El ZIP tiene clave; descomprímelo y sube los XML");
    if (local + 30 > bytes.length || view.getUint32(local, true) !== SIG_LOCAL) throw new Error("El ZIP está dañado");
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + compSize);
    if (raw.length < compSize) throw new Error("El ZIP está incompleto");

    let data: Uint8Array;
    if (method === 0) data = raw.slice();
    else if (method === 8) data = await inflateRaw(raw);
    else throw new Error("El ZIP usa una compresión que no leemos; descomprímelo y sube los XML");
    out.push({ name, data });
  }
  return out;
}
