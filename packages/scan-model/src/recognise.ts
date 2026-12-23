import { isOf, RecognisedRoom, ScanGeometry } from "@arquiagent/scan-contract";
import type { Remembered } from "./cache.ts";
import { modelFromScan, type ScanInput, type ScanOptions } from "./model.ts";
import { MODEL } from "./understand.ts";

/** Usual heights and a usual long wall, in the order in which they are looked for. Only a guess. */
const USUAL_MM = { ceiling: 2400, door: 2000, wall: 4000 };

/**
 * How many millimetres a scan unit may be, before anybody has measured anything. The model reads
 * sizes better than bare numbers. It never leaves here as a real size: `RecognisedRoom` says which
 * number was used, and `scale-engine` takes it back out.
 */
export function guessScale({ ceiling, openings, corners }: ScanGeometry): number {
  if (ceiling) return USUAL_MM.ceiling / ceiling.height;
  const door = openings.find(({ hint }) => hint === "door");
  if (door) return USUAL_MM.door / door.height;
  const walls = corners.map((a, i) => {
    const b = corners[(i + 1) % corners.length] ?? a;
    return Math.hypot(b.x - a.x, b.y - a.y);
  });
  return USUAL_MM.wall / Math.max(...walls);
}

/** What goes to `levanta.scan_model`. */
export interface Recognised {
  readonly cache_key: string;
  readonly model: string;
  readonly built: { readonly remembered: Remembered; readonly room: RecognisedRoom };
}

/**
 * Looks at the photos of a scan that has no size yet. null: the AI was cut, so there is nothing
 * worth keeping: the table keeps the first answer for a key, and half of one would stay for ever.
 */
export async function recognise(
  input: Omit<ScanInput, "scale">,
  options: Omit<ScanOptions, "cache">,
): Promise<{ recognised: Recognised | null; stopped: string | null }> {
  const geometry = ScanGeometry.parse(input.geometry);
  const mm_per_unit = guessScale(geometry);
  const kept: { key: string; value: Remembered }[] = [];
  const { vanos, equipos, instalaciones, names, avisos, ai } = await modelFromScan(
    { ...input, geometry, scale: { mm_per_unit, relative_error: 0, referencia: null } },
    {
      ...options,
      cache: {
        get: async () => undefined,
        set: async (key, value) => void kept.push({ key, value }),
      },
    },
  );
  // Asking again would stop at the same limit: what there is, is what there will be.
  const last = kept.at(-1);
  const final = last && (last.value.done || ai.stopped === "TOKEN_LIMIT");
  if (!last || !final) return { recognised: null, stopped: ai.stopped };
  const room = RecognisedRoom.parse({
    version: 1,
    mm_per_unit,
    vanos,
    equipos,
    instalaciones,
    names,
    // The ones with a size talk about millimetres of the guess: they would be false for a person.
    avisos: avisos.filter((text) => !/\d mm\b/.test(text)),
  });
  if (!isOf(room, geometry)) throw new Error("Lo reconocido no calza con el escaneo.");
  return {
    recognised: { cache_key: last.key, model: MODEL, built: { remembered: last.value, room } },
    stopped: ai.stopped,
  };
}
