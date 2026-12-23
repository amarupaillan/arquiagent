import { exampleBackend } from "../logic/example.ts";
import { BackendError } from "../logic/upload.ts";
import type { Account } from "./account.ts";

/** Only for looking at the screen: with `?cuenta` it asks to sign in, and only "levanta" gets in. */
export function openAccount(): Account | null {
  if (!new URLSearchParams(window.location.search).has("cuenta")) return null;
  let session = false;
  return {
    backend: exampleBackend({ wait: async () => {}, now: Date.now, hasSheet: () => false }),
    saveSize: async () => {
      if (!navigator.onLine) throw new BackendError("network");
    },
    hasSession: async () => session,
    async signIn(_, password) {
      if (!navigator.onLine) return "no_signal";
      session = password === "levanta";
      return session ? "in" : "wrong";
    },
  };
}
