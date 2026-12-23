import type { studio as Native } from "./supabase.ts";

/** A browser has no safe store for the session, so there is no account here: only the example. */
export const studio: typeof Native = () => {
  throw new Error("only on a phone");
};
export type Studio = ReturnType<typeof Native>;
