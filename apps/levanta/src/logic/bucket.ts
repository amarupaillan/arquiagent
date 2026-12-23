import type { SupabaseClient } from "@supabase/supabase-js";
import { type Backend, BackendError } from "./upload.ts";

export const BUCKET = "levanta";

interface StorageFailure {
  message: string;
  status?: number;
  statusCode?: string;
}

/**
 * Puts photos in the private bucket with the person's session. It does not overwrite: the same path
 * always has the same photo, so "it is already there" means that an earlier try did arrive.
 */
export function photoStore(
  client: Pick<SupabaseClient, "storage" | "auth">,
): Pick<Backend, "putPhoto"> {
  return {
    async putPhoto(path, jpeg) {
      const { data } = await client.auth.getSession();
      if (!data.session) throw new BackendError("session");
      const { error } = await client.storage
        .from(BUCKET)
        .upload(path, jpeg, { contentType: "image/jpeg", upsert: false });
      if (error && !alreadyThere(error)) throw readFailure(error);
    },
  };
}

export function readFailure(error: StorageFailure): BackendError {
  const code = Number(error.statusCode ?? error.status ?? 0);
  if (code === 401 || /jwt/i.test(error.message)) return new BackendError("session", error.message);
  // No answer, too many at once, or the other side is down.
  if (code === 0 || code === 408 || code === 429 || code >= 500) {
    return new BackendError("network", error.message);
  }
  return new BackendError("refused", error.message);
}

export const alreadyThere = (error: StorageFailure): boolean =>
  Number(error.statusCode ?? error.status) === 409 ||
  error.message === "The resource already exists";
