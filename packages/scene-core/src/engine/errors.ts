/** Ids are text from outside: shown quoted, on one line and short. */
export const show = (id: string): string =>
  // eslint-disable-next-line no-control-regex
  `«${id.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").slice(0, 80)}»`;

/** Anything that stops a model. The message is in Spanish and the person can read it. */
export class EngineError extends Error {
  /** Pieces at fault, when they are known. */
  readonly solids: readonly string[];

  constructor(message: string, solids: readonly string[] = []) {
    super(message);
    this.name = "EngineError";
    this.solids = solids;
  }
}

/** One solid that cannot be drawn as asked, but could be replaced with a plain box. */
export class UnsupportedSolid extends EngineError {}

/** The engine read the script and said no. */
export class ScriptRejected extends EngineError {}
