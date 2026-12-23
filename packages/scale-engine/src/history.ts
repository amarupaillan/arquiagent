import type { ScaleReference } from "@arquiagent/scan-contract";
import { z } from "zod";
import { check, ScaleError } from "./errors.ts";
import { coherent, type Scale, scaleShape, type ScaleState, solveScale } from "./scale.ts";

const Ids = z.array(z.string());

const VersionSchema = z
  .strictObject({
    ...scaleShape,
    /** From 1, without gaps. */
    number: z.number().int().positive(),
    created_at: z.iso.datetime(),
    change: z.discriminatedUnion("kind", [
      /** Ids of the references that came in, went out or have other data. */
      z.strictObject({ kind: z.literal("references"), added: Ids, removed: Ids, edited: Ids }),
      z.strictObject({ kind: z.literal("restored"), from: z.number().int().positive() }),
    ]),
  })
  .refine(coherent, "references do not back this scale");

/** Again from its references, in the same order. The margin is only for the arithmetic of each phone. */
function backed({ mm_per_unit, rel_error, provisional, references }: Scale): boolean {
  let state: ScaleState;
  try {
    state = solveScale(references);
  } catch {
    return false;
  }
  if (state.status !== "ok") return false;
  const { scale } = state;
  const close = (a: number, b: number) => Math.abs(a / b - 1) <= 1e-9;
  return (
    close(mm_per_unit, scale.mm_per_unit) &&
    close(rel_error, scale.rel_error) &&
    provisional === scale.provisional &&
    references.every(({ id }, i) => id === scale.references[i]?.id)
  );
}

const HistorySchema = z
  .array(VersionSchema)
  .refine((all) => all.every(({ number }, i) => number === i + 1), "numbers with gaps")
  .refine(
    (all) => all.every(({ change, number }) => change.kind !== "restored" || change.from < number),
    "restored from a later version",
  )
  .refine((all) => all.every(backed), "a scale that its references do not give")
  .refine(
    (all) =>
      all.every((version) => {
        const source = version.change.kind === "restored" && all[version.change.from - 1];
        return !source || fingerprint(pickScale(version)) === fingerprint(pickScale(source));
      }),
    "restored something else",
  );

type DeepReadonly<T> = T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> } : T;

export type ScaleVersion = DeepReadonly<z.infer<typeof VersionSchema>>;
/** Oldest first; the last one is in use. Starts as `[]` and is saved with `JSON.stringify`. */
export type ScaleHistory = readonly ScaleVersion[];

function freeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

type NewVersion = Omit<z.input<typeof VersionSchema>, "number" | "created_at">;

function append(history: ScaleHistory, version: NewVersion, created_at: string): ScaleHistory {
  check(z.iso.datetime(), created_at, "INVALID_DATE");
  const next = { ...version, number: history.length + 1, created_at };
  // Through the schema: it makes a copy, so freezing it does not freeze what the app holds.
  return Object.freeze([...history, freeze(check(VersionSchema, next, "INVALID_HISTORY"))]);
}

/** Both sides come out of the schema, which leaves the keys in one order: same data, same text. */
const fingerprint = (value: unknown): string => JSON.stringify(value);

/**
 * Works the scale out again with these references: all of them, not only the new one. A different
 * result adds a version. The same one, a contradiction or no references leave the history as it was.
 */
export function updateScale(
  history: ScaleHistory,
  references: readonly ScaleReference[],
  created_at: string,
): { history: ScaleHistory; state: ScaleState } {
  const last = history.at(-1);
  const state = solveScale(references, last ? pickScale(last) : null);
  if (state.status !== "ok") return { history, state };

  const before = new Map(last?.references.map((one) => [one.id, fingerprint(one)]));
  const after = new Map(state.scale.references.map((one) => [one.id, fingerprint(one)]));
  const ids = [...after.keys()];
  const change = {
    kind: "references" as const,
    added: ids.filter((id) => !before.has(id)),
    removed: [...before.keys()].filter((id) => !after.has(id)),
    edited: ids.filter((id) => before.has(id) && before.get(id) !== after.get(id)),
  };
  const changed = change.added.length + change.removed.length + change.edited.length > 0;
  return {
    history: changed ? append(history, { ...state.scale, change }, created_at) : history,
    state,
  };
}

/** Back to an earlier version, as a new one. Go on from its `references`. */
export function restoreVersion(
  history: ScaleHistory,
  number: number,
  created_at: string,
): ScaleHistory {
  const version = history.find((one) => one.number === number);
  if (!version) throw new ScaleError("UNKNOWN_VERSION", String(number));
  return append(
    history,
    { ...pickScale(version), change: { kind: "restored", from: number } },
    created_at,
  );
}

/** Reads what `JSON.stringify(history)` wrote. */
export function readHistory(json: string): ScaleHistory {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new ScaleError("INVALID_HISTORY", "not JSON");
  }
  return freeze(check(HistorySchema, value, "INVALID_HISTORY"));
}

const pickScale = ({ mm_per_unit, rel_error, provisional, references }: ScaleVersion) => ({
  mm_per_unit,
  rel_error,
  provisional,
  references: [...references] as ScaleReference[],
});
