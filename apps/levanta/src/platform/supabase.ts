import { createClient, isAuthRetryableFetchError } from "@supabase/supabase-js";
import * as SecureStore from "expo-secure-store";
import { randomUUID } from "expo-crypto";
import { photoStore } from "../logic/bucket.ts";
import { scansOf } from "../logic/scans.ts";
import { inParts } from "../logic/secret-parts.ts";

/** The account of the studio. Only exists when uploading is turned on. */
export function studio({ url, key }: { url: string; key: string }) {
  const client = createClient(url, key, {
    auth: {
      storage: inParts({
        get: SecureStore.getItemAsync,
        set: (name, value) =>
          SecureStore.setItemAsync(name, value, {
            keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
          }),
        remove: SecureStore.deleteItemAsync,
      }),
      storageKey: "levanta.session",
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
  return {
    ...photoStore(client),
    ...scansOf(client, randomUUID),
    hasSession: async () => (await client.auth.getSession()).data.session !== null,
    async signIn(email: string, password: string): Promise<"in" | "wrong" | "no_signal"> {
      const { error } = await client.auth.signInWithPassword({ email, password });
      return !error ? "in" : isAuthRetryableFetchError(error) ? "no_signal" : "wrong";
    },
  };
}
export type Studio = ReturnType<typeof studio>;
