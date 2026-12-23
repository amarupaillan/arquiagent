import { readConfig } from "./logic/config.ts";

/** Written out one by one: Expo replaces each name when it builds the app. */
export const config = readConfig({
  uploads: process.env.EXPO_PUBLIC_LEVANTA_UPLOADS,
  url: process.env.EXPO_PUBLIC_SUPABASE_URL,
  key: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
});
