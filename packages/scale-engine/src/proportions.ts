import { ScanBox } from "@arquiagent/scan-contract";
import { z } from "zod";
import { check } from "./errors.ts";
import { MAX_SIGMAS } from "./references.ts";

/** Between a maker's sheet and what a scan sees of the same thing: handles, feet, a pipe behind. */
const SHEET_ERROR_MM = 10;

/** An oven of 600 mm and one of 750 are 25 % apart: a scan that cannot tell them says nothing. */
const MAX_ALLOWED = 0.25;

const size = z.number().positive().max(100_000);
const ProductSize = z.object({ width_mm: size, depth_mm: size, height_mm: size });
export type ProductSize = z.infer<typeof ProductSize>;

export interface ProportionCheck {
  /** unknown: the scan is too blurry to say. */
  result: "fits" | "differs" | "unknown";
  /** true: width and depth are the other way round. */
  swapped: boolean;
  /** Of the two sides that match worst: how much their proportion is off, as a fraction. */
  difference: number;
  /** The most that the errors explain for those two. */
  allowed: number;
}

/** Is this box what the sheet says? Compares shapes, so it needs no scale. */
export function compareProportions(
  box: z.infer<typeof ScanBox>,
  product: ProductSize,
): ProportionCheck {
  const { width, depth, height, sigma } = check(ScanBox, box, "INVALID_GEOMETRY");
  const { width_mm, depth_mm, height_mm } = check(ProductSize, product, "INVALID_PRODUCT_SIZE");
  const scanned = [width, depth, height];

  const compare = (sizes: number[], swapped: boolean) => {
    const sides = sizes.map((mm, i) => {
      const units = scanned[i] as number;
      return { ratio: mm / units, error: Math.hypot(sigma / units, SHEET_ERROR_MM / mm) };
    });
    const pairs = sides
      .flatMap((a, i) => sides.slice(i + 1).map((b) => [a, b] as const))
      .map(([a, b]) => ({
        difference: Math.max(a.ratio / b.ratio, b.ratio / a.ratio) - 1,
        allowed: MAX_SIGMAS * Math.hypot(a.error, b.error),
      }))
      .sort((a, b) => b.difference / b.allowed - a.difference / a.allowed);
    const { difference, allowed } = pairs[0] as (typeof pairs)[number];
    const result =
      difference > allowed
        ? "differs"
        : pairs.some((pair) => pair.allowed > MAX_ALLOWED)
          ? "unknown"
          : "fits";
    return { result, swapped, difference, allowed } as const;
  };

  const [best] = [
    compare([width_mm, depth_mm, height_mm], false),
    compare([depth_mm, width_mm, height_mm], true),
  ].sort((a, b) => a.difference / a.allowed - b.difference / b.allowed);
  return best as ProportionCheck;
}
