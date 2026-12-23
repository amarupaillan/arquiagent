import { defineConfig } from "vitest/config";

/** The tests build whole rooms with the engine: on a busy computer that takes a while. */
export default defineConfig({ test: { testTimeout: 60_000 } });
