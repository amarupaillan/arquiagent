import { defineConfig } from "vitest/config";

// Solo pruebas unitarias. Las pruebas end-to-end (Playwright) viven en e2e/ y tienen su propio runner.
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
  },
});
