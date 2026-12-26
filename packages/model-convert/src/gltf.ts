import { type Gltf, writeGlb } from "@arquiagent/scene-core/glb";

import { Refused } from "./glb.ts";

interface Stored {
  uri?: string;
  byteLength?: number;
  bufferView?: number;
  mimeType?: string;
}
type View = { buffer: number; byteOffset?: number; byteLength: number };

const DATA = /^data:([^;,]*)[^,]*;base64,/;

/**
 * A glTF is a GLB with its data written inside as text. What it keeps in other files does not come
 * with it, and that is said apart: the file is not broken.
 */
export function packGltf(bytes: Uint8Array): Uint8Array {
  const json = JSON.parse(new TextDecoder().decode(bytes)) as Gltf;
  const chunks: Buffer[] = [];
  let size = 0;
  /** Where it starts. Everything starts at a multiple of four. */
  const add = (data: Buffer): number => {
    const at = size;
    const padded = Math.ceil(data.byteLength / 4) * 4;
    chunks.push(data, Buffer.alloc(padded - data.byteLength));
    size += padded;
    return at;
  };
  const inside = ({ uri = "" }: Stored): { data: Buffer; type: string } => {
    const head = DATA.exec(uri);
    if (!head) throw new Refused("apart");
    return { data: Buffer.from(uri.slice(head[0].length), "base64"), type: head[1] ?? "" };
  };

  const starts = ((json.buffers ?? []) as Stored[]).map((buffer) => add(inside(buffer).data));
  const views = ((json.bufferViews ?? []) as unknown as View[]).map((view) => {
    const start = starts[view.buffer];
    if (start === undefined) throw new Refused("damaged");
    return { ...view, buffer: 0, byteOffset: start + (view.byteOffset ?? 0) };
  });
  const images = ((json as { images?: Stored[] }).images ?? []).map((image) => {
    if (image.uri === undefined) return image;
    const { data, type } = inside(image);
    const rest = { ...image };
    delete rest.uri;
    views.push({ buffer: 0, byteOffset: add(data), byteLength: data.byteLength });
    return { ...rest, mimeType: image.mimeType ?? type, bufferView: views.length - 1 };
  });
  if (size === 0) throw new Refused("empty");
  return writeGlb({
    json: {
      ...json,
      buffers: [{ byteLength: size }],
      bufferViews: views,
      ...(images.length > 0 ? { images } : {}),
    } as unknown as Gltf,
    bin: new Uint8Array(Buffer.concat(chunks)),
  });
}
