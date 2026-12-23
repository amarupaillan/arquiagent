import { readFileSync } from "node:fs";
import { ScaleReference, ScanGeometry } from "@arquiagent/scan-contract";
import { expect } from "vitest";
import { ScaleError, type ScaleErrorCode } from "../src/index.ts";

/** What the invented kitchen was divided by. The engine has to find it again. */
export const MM_PER_UNIT = 1250;

const file = new URL("../../scan-contract/fixtures/geometry-l-kitchen.json", import.meta.url);
export const kitchen = (): ScanGeometry =>
  ScanGeometry.parse(JSON.parse(readFileSync(file, "utf8")));

/** A reference `mm` long in the kitchen, whose real size is off by `off` (0.05: 5 % too long). */
export function reference(
  id: string,
  mm: number,
  {
    off = 0,
    error_mm = 5,
    ...rest
  }: Partial<ScaleReference> & { off?: number; error_mm?: number } = {},
): ScaleReference {
  // The error splits evenly between the real size and the scan: together they are `error_mm`.
  const half = error_mm * Math.SQRT1_2;
  return {
    id,
    kind: "known",
    label: `la medida ${id}`,
    a: { x: 0, y: 0, z: 0 },
    b: { x: mm / MM_PER_UNIT, y: 0, z: 0 },
    real_mm: mm * (1 + off),
    real_error_mm: half,
    scan_error: half / MM_PER_UNIT,
    status: "active",
    ...rest,
  };
}

/** The whole wall `m6`, 5,000 mm, from corner to corner. */
export const wall6 = (over: Partial<ScaleReference> = {}): ScaleReference => ({
  ...reference("w6", 5000, { error_mm: 3 }),
  kind: "laser",
  target: "m6",
  a: { x: 4, y: 0, z: 0 },
  b: { x: 0, y: 0, z: 0 },
  ...over,
});

export function expectCode(run: () => unknown, code: ScaleErrorCode, ids?: string[]) {
  let caught: unknown;
  try {
    run();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ScaleError);
  expect((caught as ScaleError).code).toBe(code);
  if (ids) expect((caught as ScaleError).ids).toEqual(ids);
}
