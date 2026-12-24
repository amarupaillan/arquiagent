import { defineConfig } from "vitest/config";

/** Each test starts a real process: on a busy computer that takes more than the usual 5 seconds. */
export default defineConfig({ test: { testTimeout: 30_000 } });
