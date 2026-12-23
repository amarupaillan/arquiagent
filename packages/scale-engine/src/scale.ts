import { givesScale, ScaleReference } from "@arquiagent/scan-contract";
import { z } from "zod";
import { ScaleError } from "./errors.ts";
import {
  byCertainty,
  MAX_REL_ERROR,
  MAX_SIGMAS,
  readReferences,
  sameEnds,
  weigh,
  type Weighed,
} from "./references.ts";

/**
 * How much better the rest has to get along without one than without the other to blame it. It is
 * a difference of squared deviations, so this is the same bar of `MAX_SIGMAS` as a contradiction.
 */
const SURE_MARGIN = MAX_SIGMAS ** 2;

/** The most that `SurveyResultV2.escala.referencias` takes. */
const MAX_REFERENCES = 50;

export const scaleShape = {
  mm_per_unit: z.number().positive(),
  /** One standard deviation, as a fraction: 0.006 is 3 cm in 5 m. */
  rel_error: z.number().positive().max(MAX_REL_ERROR),
  /** true: only usual sizes back it. */
  provisional: z.boolean(),
  /** The ones it was made from. The first weighs the most: it is the one to name. */
  references: z.array(ScaleReference).min(1).max(MAX_REFERENCES),
};

/** Usual sizes and real ones never back the same scale, and the ceiling backs none. */
export const coherent = (scale: { provisional: boolean; references: ScaleReference[] }): boolean =>
  scale.references.every(({ kind }) =>
    scale.provisional ? kind === "typical" : givesScale(kind),
  ) && new Set(scale.references.map(({ id }) => id)).size === scale.references.length;

export const Scale = z.object(scaleShape).refine(coherent, "references do not back this scale");
export type Scale = z.infer<typeof Scale>;

/** Two references that cannot both be right. */
export interface Conflict {
  ids: [string, string];
  /** The scale that each one gives, in the same order. */
  mm_per_unit: [number, number];
  /** How much larger one is than the other: 0.05 is 5 %. */
  difference: number;
  /** The most that their errors explain. */
  allowed: number;
  /** The one of the two worth measuring again. */
  measure_again: string;
  /** false: nothing tells which one is wrong, `measure_again` is only the less certain. Ask for either. */
  sure: boolean;
}

export interface CeilingCheck {
  id: string;
  result: "confirms" | "disagrees";
  /** The ceiling's height with the scale in use, and what it should be. */
  measured_mm: number;
  expected_mm: number;
}

export type ScaleState =
  | { status: "ok"; scale: Scale; ceiling: CeilingCheck[] }
  /** `scale` is the one from before, untouched. The strongest conflict goes first. */
  | { status: "conflict"; scale: Scale | null; conflicts: Conflict[] }
  /** No active reference gives a size. */
  | { status: "none"; scale: null };

type Estimate = Pick<Weighed, "mm_per_unit" | "rel_error">;

/** How far apart two scales are, and how far their errors let them be. */
function compare(a: Estimate, b: Estimate): { difference: number; allowed: number } {
  const [low, high] = [a.mm_per_unit, b.mm_per_unit].sort((x, y) => x - y) as [number, number];
  return {
    difference: high / low - 1,
    allowed: MAX_SIGMAS * Math.hypot(a.rel_error, b.rel_error),
  };
}

/** One per pair of points, the most certain. `all` goes from the most to the least certain. */
const independent = (all: readonly Weighed[]): Weighed[] =>
  all.filter((one, i) => !all.slice(0, i).some((before) => sameEnds(before, one)));

/** Average weighted by the inverse of the variance. They have to be independent. */
function average(all: readonly Weighed[]): Estimate {
  const weight = (one: Weighed) => one.rel_error ** -2;
  const total = all.reduce((sum, one) => sum + weight(one), 0);
  return {
    mm_per_unit: all.reduce((sum, one) => sum + weight(one) * one.mm_per_unit, 0) / total,
    rel_error: total ** -0.5,
  };
}

/** How badly these get along. */
function tension(all: readonly Weighed[]): number {
  const { mm_per_unit } = average(all);
  return all.reduce(
    (sum, one) => sum + ((one.mm_per_unit / mm_per_unit - 1) / one.rel_error) ** 2,
    0,
  );
}

/** `all` goes from the most to the least certain. */
function findConflicts(all: readonly Weighed[]): Conflict[] {
  return all
    .flatMap((a, i) => all.slice(i + 1).map((b) => ({ a, b, ...compare(a, b) })))
    .filter(({ difference, allowed }) => difference > allowed)
    .sort((x, y) => y.difference / y.allowed - x.difference / x.allowed)
    .map(({ a, b, difference, allowed }) => {
      // Only other pairs of points can say which one is wrong.
      const others = independent(all.filter((one) => !sameEnds(one, a) && !sameEnds(one, b)));
      const [withA, withB] = [tension([a, ...others]), tension([b, ...others])];
      return {
        ids: [a.reference.id, b.reference.id],
        mm_per_unit: [a.mm_per_unit, b.mm_per_unit],
        difference,
        allowed,
        // The one the others disagree with. If they do not say, the least certain: `b`.
        measure_again: (withB < withA ? a : b).reference.id,
        sure: Math.abs(withA - withB) >= SURE_MARGIN,
      };
    });
}

/**
 * From the references to one scale. Only the active ones count. Real ones always leave usual sizes
 * out, and the ceiling only confirms. `previous` is what stays when they contradict each other.
 */
export function solveScale(
  references: readonly ScaleReference[],
  previous: Scale | null = null,
): ScaleState {
  const active = readReferences(references).filter(({ status }) => status === "active");
  const real = active.filter(({ kind }) => givesScale(kind));
  const provisional = real.length === 0;
  const used = (provisional ? active.filter(({ kind }) => kind === "typical") : real)
    .map(weigh)
    .sort(byCertainty);
  if (used.length === 0) return { status: "none", scale: null };
  if (used.length > MAX_REFERENCES) {
    throw new ScaleError("TOO_MANY_REFERENCES", `${used.length}, at most ${MAX_REFERENCES}`);
  }
  const blurry = used.filter(({ rel_error }) => rel_error > MAX_REL_ERROR);
  if (blurry.length > 0) {
    const ids = blurry.map(({ reference }) => reference.id);
    throw new ScaleError("REFERENCE_TOO_UNCERTAIN", ids.join(", "), ids);
  }

  const conflicts = findConflicts(used);
  if (conflicts.length > 0) return { status: "conflict", scale: previous, conflicts };

  const scale = {
    ...average(independent(used)),
    provisional,
    references: used.map((one) => one.reference),
  };
  const ceiling = active
    .filter(({ kind }) => kind === "ceiling")
    .map((reference): CeilingCheck => {
      const seen = weigh(reference);
      const { difference, allowed } = compare(seen, scale);
      return {
        id: reference.id,
        result: difference > allowed ? "disagrees" : "confirms",
        measured_mm: (reference.real_mm / seen.mm_per_unit) * scale.mm_per_unit,
        expected_mm: reference.real_mm,
      };
    });
  return { status: "ok", scale, ceiling };
}
