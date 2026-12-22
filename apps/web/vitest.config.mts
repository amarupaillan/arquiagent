import { defineConfig } from "vitest/config";

// Solo pruebas unitarias. Las pruebas end-to-end (Playwright) viven en e2e/ y tienen su propio runner.
export default defineConfig({
  // Next deja el JSX como está; para probar un componente hay que convertirlo.
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    include: ["tests/**/*.test.ts"],
  },
});
