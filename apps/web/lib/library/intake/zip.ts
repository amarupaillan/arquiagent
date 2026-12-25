/**
 * Lee un ZIP en el navegador, sin cargarlo entero: salta de archivo en archivo con `Blob.slice`. Los
 * nombres que trae solo sirven de pista; nunca son una ruta donde se escriba algo.
 */
export interface ZipEntry {
  path: string;
  /** Lo que dice pesar abierto. */
  size: number;
  /** Abre el archivo. Falla con `ZipError` si está dañado, o si pesa más de lo permitido. */
  open(max: number): Promise<Blob>;
}

export class ZipError extends Error {
  readonly why: "damaged" | "locked" | "too_big" | "too_many" | "unsupported";
  constructor(why: ZipError["why"]) {
    super(why);
    this.name = "ZipError";
    this.why = why;
  }
}

export const MAX_ENTRIES = 3000;
const MAX_INDEX = 16 * 1024 * 1024;
const END = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
/** El cierre mide 22, y puede llevar un comentario de hasta 65.535. */
const END_BYTES = 22;
const TAIL = END_BYTES + 0xffff;
/** Con este valor el dato verdadero está en otra parte: un ZIP de más de 4 GB. */
const ELSEWHERE = 0xffffffff;

const viewOf = async (blob: Blob, from: number, to: number): Promise<DataView> =>
  new DataView(await blob.slice(from, to).arrayBuffer());

/** Lo que el Mac y Windows agregan solos. */
const JUNK = /(?:^|\/)(?:__MACOSX\/|\.|Thumbs\.db$|desktop\.ini$)/i;

export async function readZip(blob: Blob): Promise<ZipEntry[]> {
  const start = Math.max(0, blob.size - TAIL);
  const tail = await viewOf(blob, start, blob.size);
  let at = tail.byteLength - END_BYTES;
  while (at >= 0 && tail.getUint32(at, true) !== END) at -= 1;
  if (at < 0) throw new ZipError("damaged");
  const count = tail.getUint16(at + 10, true);
  const length = tail.getUint32(at + 12, true);
  const from = tail.getUint32(at + 16, true);
  if (count === 0xffff || from === ELSEWHERE) throw new ZipError("unsupported");
  if (count > MAX_ENTRIES || length > MAX_INDEX) throw new ZipError("too_many");
  if (from + length > start + at) throw new ZipError("damaged");

  const index = await viewOf(blob, from, from + length);
  const entries: ZipEntry[] = [];
  for (let i = 0, p = 0; i < count; i += 1) {
    if (p + 46 > index.byteLength || index.getUint32(p, true) !== CENTRAL) {
      throw new ZipError("damaged");
    }
    const flags = index.getUint16(p + 8, true);
    const method = index.getUint16(p + 10, true);
    const packed = index.getUint32(p + 20, true);
    const size = index.getUint32(p + 24, true);
    const nameBytes = index.getUint16(p + 28, true);
    const next = p + 46 + nameBytes + index.getUint16(p + 30, true) + index.getUint16(p + 32, true);
    if (next > index.byteLength) throw new ZipError("damaged");
    const local = index.getUint32(p + 42, true);
    const path = nameOf(new Uint8Array(index.buffer, p + 46, nameBytes));
    p = next;
    if (path.endsWith("/") || JUNK.test(path)) continue;
    const locked = (flags & 1) === 1;
    entries.push({
      path,
      size,
      open: (max) => openEntry({ locked, method, packed, size, local }, max),
    });
  }
  return entries;

  async function openEntry(
    entry: { locked: boolean; method: number; packed: number; size: number; local: number },
    max: number,
  ): Promise<Blob> {
    if (entry.locked) throw new ZipError("locked");
    if (entry.size === ELSEWHERE || entry.local === ELSEWHERE) throw new ZipError("unsupported");
    if (entry.method !== 0 && entry.method !== 8) throw new ZipError("unsupported");
    if (entry.size > max) throw new ZipError("too_big");
    const head = await viewOf(blob, entry.local, entry.local + 30);
    if (head.byteLength < 30 || head.getUint32(0, true) !== LOCAL) throw new ZipError("damaged");
    const data = entry.local + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    const packed = blob.slice(data, data + entry.packed);
    if (packed.size !== entry.packed) throw new ZipError("damaged");
    const opened = entry.method === 0 ? packed : await inflate(packed, entry.size);
    if (opened.size !== entry.size) throw new ZipError("damaged");
    return opened;
  }
}

/** Se detiene apenas sale más de lo que dijo pesar: así una bomba no alcanza a crecer. */
async function inflate(packed: Blob, size: number): Promise<Blob> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  try {
    const reader = packed.stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > size) {
        await reader.cancel().catch(() => undefined);
        break;
      }
      parts.push(value);
    }
  } catch {
    throw new ZipError("damaged");
  }
  if (total > size) throw new ZipError("damaged");
  return new Blob(parts);
}

/** En UTF-8 si se puede; los programas antiguos de Windows escriben las tildes de otra forma. */
function nameOf(bytes: Uint8Array): string {
  let name: string;
  try {
    name = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    name = new TextDecoder("windows-1252").decode(bytes);
  }
  return name.replaceAll("\\", "/");
}
