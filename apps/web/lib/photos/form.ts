import { SceneDoc } from "@arquiagent/scene-core";

import { PhotoSent } from "./types.ts";

/** El servidor corta en 10 MB lo que recibe. */
export const PHOTO_MAX_BYTES = 9_000_000;
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export type PhotoForm =
  | { ok: true; image: Uint8Array; scene: SceneDoc; facts: PhotoSent }
  | { ok: false; status: 400 | 413; message: string };

export async function readPhotoForm(form: FormData): Promise<PhotoForm> {
  const bad = {
    ok: false,
    status: 400,
    message: "Esa foto no llegó bien. Sáquela de nuevo.",
  } as const;
  const photo = form.get("photo");
  if (!(photo instanceof Blob)) return bad;
  if (photo.size > PHOTO_MAX_BYTES) {
    return {
      ok: false,
      status: 413,
      message: "La foto pesa demasiado para guardarla. Descárguela.",
    };
  }
  const image = new Uint8Array(await photo.arrayBuffer());
  if (!PNG.every((byte, i) => image[i] === byte)) return bad;
  const scene = SceneDoc.safeParse(json(form.get("scene")));
  const facts = PhotoSent.safeParse(json(form.get("facts")));
  return scene.success && facts.success
    ? { ok: true, image, scene: scene.data, facts: facts.data }
    : bad;
}

function json(value: FormDataEntryValue | null): unknown {
  // Una maqueta con todas sus terminaciones pesa unos pocos kB.
  if (typeof value !== "string" || value.length > 500_000) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
