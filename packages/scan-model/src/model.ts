import { randomUUID } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  ANTHROPIC_PRICES,
  estimateUsd,
  type CallMeta,
  type MeteredAi,
} from "@arquiagent/ai-adapter";
import { ScanGeometry } from "@arquiagent/scan-contract";
import { EMPTY_ANSWER } from "./answer.ts";
import { build, checkShell, type Engine } from "./build.ts";
import { type AnswerCache, cacheKey, Remembered } from "./cache.ts";
import { resolve } from "./resolve.ts";
import { toRoom } from "./room.ts";
import { wallHeight } from "./solids.ts";
import { namesOf, type Scale, type SurveyPart, toSurvey } from "./survey.ts";
import { shorten } from "./text.ts";
import { type AiUse, buildFaults, MODEL, type Shot, understand } from "./understand.ts";

export const MAX_PHOTOS = 12;
/** Limits of one request, with room to spare: 5 MB per image, 32 MB in all, in base64. */
const MAX_PHOTO_BYTES = 3_500_000;
const MAX_PHOTOS_BYTES = 20_000_000;

/** `SurveyResultV2` takes 50 of 500 letters, and other parts add theirs. */
const MAX_AVISOS = 30;
const MAX_AVISO = 300;

export interface ScanInput {
  /** As it was scanned, without multiplying it: the scale goes apart. */
  readonly geometry: unknown;
  readonly scale: Scale;
  /** The bytes of the key photos, by the id they have in the geometry. */
  readonly photos: readonly { readonly id: string; readonly bytes: Uint8Array }[];
  readonly outDir: string;
}

export interface ScanOptions {
  readonly ai: MeteredAi;
  readonly meta: Omit<CallMeta, "purpose">;
  readonly cache: AnswerCache;
  readonly engine?: Engine;
  readonly maxTokens?: number;
}

export interface ScanModel extends SurveyPart {
  readonly glbPath: string;
  readonly previewPath: string;
  /** What each box is, with its article: "el horno". Only the boxes that are one whole thing. */
  readonly names: Readonly<Record<string, string>>;
  /** Spanish, for the person. */
  readonly avisos: readonly string[];
  readonly ai: AiUse & {
    /** true: the answer was already there and nothing was asked. */
    readonly cached: boolean;
    readonly stopped: string | null;
    /** What it costs at API price, whatever the way it was paid. */
    readonly usd_api: number;
  };
}

type Memory = {
  remembered: Remembered | null;
  ai: Omit<ScanModel["ai"], "usd_api">;
};

/** Two requests for the same scan at once wait for the same answer. */
const asking = new Map<string, Promise<Memory>>();

/** The key photos that arrived, and the ones of them that are looked at. */
function choose(geometry: ScanGeometry, photos: ScanInput["photos"]) {
  const keys = geometry.photos.filter((p) => p.key);
  const chosen = keys.flatMap((photo) => {
    const bytes = photos.find((p) => p.id === photo.id)?.bytes;
    return bytes ? [{ photo, id: photo.id, bytes }] : [];
  });
  return { keys, chosen, looked: chosen.slice(0, MAX_PHOTOS) };
}

/** Where `modelFromScan` looks for the answer of this scan. It asks nothing. */
export function keyOf({ geometry, photos }: Pick<ScanInput, "geometry" | "photos">): string {
  const scan = ScanGeometry.parse(geometry);
  return cacheKey(scan, choose(scan, photos).looked, MODEL);
}

export async function modelFromScan(input: ScanInput, options: ScanOptions): Promise<ScanModel> {
  const geometry = ScanGeometry.parse(input.geometry);
  const { scale } = input;
  if (!(scale.relative_error >= 0 && Number.isFinite(scale.relative_error))) {
    throw new Error("El error de la escala no es válido.");
  }
  const room = toRoom(geometry, scale.mm_per_unit);
  const engine = options.engine ?? {};
  const avisos: string[] = [];

  const { keys, chosen, looked } = choose(geometry, input.photos);
  if (chosen.length < keys.length) {
    avisos.push(`Faltan ${keys.length - chosen.length} fotos clave y no se miraron.`);
  }
  if (chosen.length > MAX_PHOTOS) {
    avisos.push(`Se miraron ${MAX_PHOTOS} de las ${chosen.length} fotos clave.`);
  }
  if (looked.length === 0) throw new Error("No llegó ninguna foto clave del escaneo.");
  if (looked.reduce((sum, { bytes }) => sum + bytes.byteLength, 0) > MAX_PHOTOS_BYTES) {
    throw new Error("Las fotos clave pesan demasiado juntas. Hay que achicarlas.");
  }

  const key = cacheKey(geometry, looked, MODEL);
  let waiting = asking.get(key);
  if (!waiting) {
    waiting = remember().finally(() => asking.delete(key));
    asking.set(key, waiting);
  }
  const { remembered, ai } = await waiting;

  async function remember(): Promise<Memory> {
    const kept = Remembered.safeParse(await options.cache.get(key));
    const from = kept.success ? kept.data : null;
    if (from?.done) {
      const none = { calls: 0, inputTokens: 0, outputTokens: 0, stopped: null };
      return { remembered: from, ai: { ...none, cached: true } };
    }
    // What was cut goes on at the scale it had: a special piece is written in its millimetres.
    const mm_per_unit = from?.mm_per_unit ?? scale.mm_per_unit;
    const told = toRoom(geometry, mm_per_unit);
    // A room that cannot be built is not worth asking about.
    await checkShell(told, engine);
    const shots = looked.map(({ photo, bytes }): Shot => ({
      photo: told.photos.find((p) => p.id === photo.id) ?? photo,
      image: imageOf(photo.id, bytes),
    }));
    const { state, use, stopped } = await understand(told, shots, {
      ...options,
      engine,
      from: from && { answer: from.answer, done: false, rounds: from.rounds, tokens: from.tokens },
      keep: (state) => options.cache.set(key, { ...state, mm_per_unit }),
    });
    return {
      remembered: state && { ...state, mm_per_unit },
      ai: { ...use, cached: false, stopped },
    };
  }

  const k = remembered ? scale.mm_per_unit / remembered.mm_per_unit : 1;
  const resolved = resolve(remembered?.answer ?? EMPTY_ANSWER, room, k);
  const built = await build(room, resolved, { ...engine, preview: true, k });

  if (room.ceiling === null) {
    avisos.push(
      `No se vio el cielo: los muros se dibujaron de ${Math.round(wallHeight(room))} mm, supuestos.`,
    );
  }
  if (!remembered) {
    avisos.push("La IA no respondió: los bultos quedaron como volúmenes simples, sin nombre.");
  } else if (!remembered.done) {
    const why =
      ai.stopped === "TOKEN_LIMIT"
        ? "llegó al tope de tokens de este escaneo"
        : "al armarlo de nuevo sigue desde ahí";
    avisos.push(
      `La IA se cortó antes de terminar de corregir: ${why}. Lo que falta quedó como volumen simple.`,
    );
  }
  for (const id of built.simplified.keys()) {
    if (id.startsWith("muro/")) avisos.push(`El muro ${id.slice(5)} quedó sin sus vanos en el 3D.`);
  }
  if (remembered) {
    const faults = [...resolved.faults, ...buildFaults(resolved.equipment, built.simplified)];
    avisos.push(...faults.map((f) => f.message));
  }

  await mkdir(input.outDir, { recursive: true });
  const [glbPath, previewPath] = [
    join(input.outDir, "model.glb"),
    join(input.outDir, "preview.png"),
  ];
  await save(glbPath, built.glb);
  await save(previewPath, built.preview ?? new Uint8Array());
  const price = ANTHROPIC_PRICES[MODEL];
  return {
    ...toSurvey(room, resolved, scale),
    names: namesOf(resolved),
    glbPath,
    previewPath,
    avisos: summed(avisos),
    ai: { ...ai, usd_api: price ? estimateUsd(price, ai) : 0 },
  };
}

/** The first ones, which are about the whole room, and how many more there are. */
function summed(avisos: readonly string[]): string[] {
  const short = avisos.map((text) =>
    text.length > MAX_AVISO ? `${shorten(text, MAX_AVISO)}…` : text,
  );
  if (short.length <= MAX_AVISOS) return short;
  const shown = short.slice(0, MAX_AVISOS - 1);
  return [...shown, `Hay ${short.length - shown.length} avisos más sobre bultos o instalaciones.`];
}

async function save(path: string, bytes: Uint8Array): Promise<void> {
  const draft = `${path}.${randomUUID()}.tmp`;
  await writeFile(draft, bytes);
  await rename(draft, path);
}

function imageOf(id: string, bytes: Uint8Array): Shot["image"] {
  if (bytes.byteLength > MAX_PHOTO_BYTES) throw new Error(`La foto ${id} pesa demasiado.`);
  const starts = (...head: number[]) => head.every((byte, i) => bytes[i] === byte);
  const mediaType = starts(0xff, 0xd8, 0xff)
    ? "image/jpeg"
    : starts(0x89, 0x50, 0x4e, 0x47)
      ? "image/png"
      : null;
  if (!mediaType) throw new Error(`La foto ${id} no es JPEG ni PNG.`);
  return { mediaType, base64: Buffer.from(bytes).toString("base64") };
}
