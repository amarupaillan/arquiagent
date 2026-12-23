import { config } from "../config.ts";
import type { Backend } from "../logic/upload.ts";
import type { Scans } from "../logic/scans.ts";
import { studio } from "./supabase";

export interface Account {
  backend: Backend;
  /** Leaves the room with its size in ArquiAgent. */
  saveSize: Scans["saveSize"];
  hasSession(): Promise<boolean>;
  signIn(email: string, password: string): Promise<"in" | "wrong" | "no_signal">;
}

/**
 * Keeping photos of a client is for Amaru to decide, and it is still open (docs/handoff/levanta-v2.md).
 * Until it says `true`, nothing is uploaded whatever the settings say.
 */
const PHOTOS_APPROVED: boolean = false;

export function openAccount(): Account | null {
  if (!PHOTOS_APPROVED || !config.uploads) return null;
  const { putPhoto, saveSize, hasSession, signIn, ...scans } = studio(config.uploads);
  return { backend: { ...scans, putPhoto }, saveSize, hasSession, signIn };
}
