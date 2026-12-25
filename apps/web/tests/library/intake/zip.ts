import { crc32, deflateRawSync } from "node:zlib";

export interface Packed {
  path: string;
  data: Buffer | string;
  /** Lo que miente el índice sobre su tamaño. */
  says?: number;
  flags?: number;
  method?: number;
  store?: boolean;
  /** El nombre tal como lo escribe un programa antiguo. */
  rawName?: Buffer;
}

/** Un ZIP hecho a mano, para poder hacerlo mal. */
export function zipOf(files: readonly Packed[], comment = ""): Blob {
  const bodies: Buffer[] = [];
  const index: Buffer[] = [];
  let at = 0;
  for (const { path, data, says, flags = 0x800, store = false, method, rawName } of files) {
    const plain = Buffer.from(data);
    const body = store ? plain : deflateRawSync(plain);
    const name = rawName ?? Buffer.from(path);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(flags, 6);
    head.writeUInt16LE(method ?? (store ? 0 : 8), 8);
    head.writeUInt32LE(crc32(plain), 14);
    head.writeUInt32LE(body.length, 18);
    head.writeUInt32LE(says ?? plain.length, 22);
    head.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    head.copy(central, 8, 6, 28);
    central.writeUInt32LE(at, 42);
    bodies.push(head, name, body);
    index.push(central, name);
    at += head.length + name.length + body.length;
  }
  const middle = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(middle.length, 12);
  end.writeUInt32LE(at, 16);
  end.writeUInt16LE(comment.length, 20);
  return new Blob([Buffer.concat([...bodies, middle, end, Buffer.from(comment)])]);
}
