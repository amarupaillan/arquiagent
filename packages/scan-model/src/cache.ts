import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ScanGeometry } from "@arquiagent/scan-contract";
import { z } from "zod";
import { Answer } from "./answer.ts";
import { PROMPT_VERSION, SCHEMA, SYSTEM } from "./prompt.ts";

/** What the AI said about a scan, and the scale that it was told. */
export const Remembered = z.strictObject({
  answer: Answer,
  mm_per_unit: z.number().positive(),
  /** false: it was cut before it finished correcting. The next time it goes on from here. */
  done: z.boolean(),
  /** What was already used of the limits of this scan. */
  rounds: z.number().int().min(1),
  tokens: z.number().int().min(0),
});
export type Remembered = z.infer<typeof Remembered>;

/** Where answers are kept. What comes back is checked again before it is used. */
export interface AnswerCache {
  get(key: string): Promise<unknown>;
  set(key: string, value: Remembered): Promise<void>;
}

/**
 * Same shape, same photos, same question: same key. The scale is not in it, so a better size never
 * asks again. The geometry has to come as it was scanned, not multiplied beforehand.
 */
export function cacheKey(
  geometry: ScanGeometry,
  photos: readonly { readonly id: string; readonly bytes: Uint8Array }[],
  model: string,
): string {
  const { corners, walls, ceiling, openings, boxes, photos: shots } = geometry;
  const images = photos.map(({ id, bytes }) => [id, sha256(bytes)]);
  return sha256(
    JSON.stringify([
      PROMPT_VERSION,
      SYSTEM,
      SCHEMA,
      model,
      { corners, walls, ceiling, openings, boxes, shots },
      images,
    ]),
  );
}

const sha256 = (data: string | Uint8Array): string =>
  createHash("sha256").update(data).digest("hex");

/** One file per scan. A damaged one counts as missing. */
export function fileCache(folder: string): AnswerCache {
  const path = (key: string) => {
    if (!/^[0-9a-f]{64}$/.test(key)) throw new Error("La clave de la caché no es válida.");
    return join(folder, `${key}.json`);
  };
  return {
    async get(key) {
      let text: string;
      try {
        text = await readFile(path(key), "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
        throw error;
      }
      try {
        return JSON.parse(text) as unknown;
      } catch {
        return undefined;
      }
    },
    async set(key, value) {
      const target = path(key);
      await mkdir(folder, { recursive: true });
      const draft = `${target}.${randomUUID()}.tmp`;
      await writeFile(draft, JSON.stringify(value), { mode: 0o600 });
      await rename(draft, target);
    },
  };
}
