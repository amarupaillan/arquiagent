import { config } from "../config.ts";
import type { Backend } from "../logic/upload.ts";
import { studio } from "./supabase";

export interface Account {
  backend: Backend;
  hasSession(): Promise<boolean>;
  signIn(email: string, password: string): Promise<"in" | "wrong" | "no_signal">;
}

type Scans = Omit<Backend, "putPhoto">;

/**
 * Creating the scan, asking for the 3D and knowing how it goes: they need the tables of part G, which
 * do not exist yet. Until this returns something, uploading stays off whatever the settings say.
 */
const scans = (): Scans | null => null;

export function openAccount(): Account | null {
  const rest = scans();
  if (!config.uploads || !rest) return null;
  const { putPhoto, hasSession, signIn } = studio(config.uploads);
  return { backend: { ...rest, putPhoto }, hasSession, signIn };
}
