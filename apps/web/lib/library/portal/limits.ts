/** Cuántos equipos trae cada vez. Se parte por pocos, para mirarlos antes de seguir. */
export const LIMITS = [5, 20, 60] as const;
export type RunLimit = (typeof LIMITS)[number];
