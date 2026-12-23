import { z } from "zod";

export type ScaleErrorCode =
  /** A field is missing, NaN, negative or out of range. */
  | "INVALID_REFERENCE"
  /** Both ends of a reference are the same point. */
  | "ZERO_DISTANCE"
  /** So short, or so blurry, that it could measure nothing at all. */
  | "REFERENCE_TOO_UNCERTAIN"
  | "REPEATED_ID"
  | "TOO_MANY_REFERENCES"
  | "INVALID_GEOMETRY"
  | "INVALID_SCALE"
  /** What the model recognised is damaged, or belongs to another scan. */
  | "INVALID_RECOGNISED"
  /** The scale makes something impossible, such as a wall longer than 100 m. */
  | "INVALID_RESULT"
  | "INVALID_PRODUCT_SIZE"
  | "INVALID_DATE"
  | "INVALID_HISTORY"
  | "UNKNOWN_VERSION";

/** Bad input. The app chooses its words by `code`; `message` is for whoever debugs. */
export class ScaleError extends Error {
  readonly code: ScaleErrorCode;
  /** References involved, if any. */
  readonly ids: readonly string[];

  constructor(code: ScaleErrorCode, message: string, ids: readonly string[] = []) {
    super(`${code}: ${message}`);
    this.name = "ScaleError";
    this.code = code;
    this.ids = ids;
  }
}

export function check<T>(schema: z.ZodType<T>, value: unknown, code: ScaleErrorCode): T {
  const read = schema.safeParse(value);
  if (!read.success) throw new ScaleError(code, z.prettifyError(read.error));
  return read.data;
}
