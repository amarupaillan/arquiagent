import { defineConfig } from "vitest/config";

/** The tests build whole models with the engine: on a busy computer they need more than the usual 5 seconds. */
export default defineConfig({ test: { testTimeout: 30_000 } });
