/** The phone's safe store takes small values: a session is saved in parts. */
export const PART = 1_800;

export interface Safe {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

/** Storage for the session, with the shape `supabase-js` asks for. */
export function inParts(safe: Safe) {
  const count = async (key: string) => Number((await safe.get(`${key}.n`)) ?? 0);
  const removeItem = async (key: string) => {
    const parts = await count(key);
    // The count first: if the app closes halfway, what is left is not taken for a session.
    await safe.remove(`${key}.n`);
    for (let i = 0; i < parts; i++) await safe.remove(`${key}.${i}`);
  };
  return {
    removeItem,
    async getItem(key: string): Promise<string | null> {
      const parts = await count(key);
      if (parts === 0) return null;
      const all = await Promise.all([...Array(parts).keys()].map((i) => safe.get(`${key}.${i}`)));
      return all.every((part) => part !== null) ? all.join("") : null;
    },
    async setItem(key: string, value: string): Promise<void> {
      await removeItem(key);
      // ASCII, so that a character is a byte.
      const text = escapeUnicode(value);
      const parts = Math.max(1, Math.ceil(text.length / PART));
      for (let i = 0; i < parts; i++) {
        await safe.set(`${key}.${i}`, text.slice(i * PART, (i + 1) * PART));
      }
      await safe.set(`${key}.n`, String(parts));
    },
  };
}

/** The session is JSON, where `\u00f1` and `ñ` are the same. */
const escapeUnicode = (json: string): string =>
  json.replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
