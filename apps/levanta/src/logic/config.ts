export interface Config {
  /** Uploading photos is off until Amaru approves keeping them. Nothing in the app turns it on. */
  uploads: false | { url: string; key: string };
}

/** Only `on` turns it on, and only with an address and a key that may be public. */
export function readConfig(env: { uploads?: string; url?: string; key?: string }): Config {
  const { uploads, url, key } = env;
  if (uploads !== "on" || !url || !key) return { uploads: false };
  if (!/^https:\/\/[^\s/]+\/?$/.test(url) || !isPublic(key)) return { uploads: false };
  return { uploads: { url, key } };
}

/**
 * Whatever is in the app can be read by anybody who has it. Supabase's publishable keys start with
 * `sb_publishable_`; anything else, such as `sb_secret_` or an old `service_role`, is refused.
 */
const isPublic = (key: string): boolean => /^sb_publishable_[\w-]+$/.test(key);
