import { defineConfig } from "vitest/config";

// Solo pruebas unitarias. Las pruebas end-to-end (Playwright) viven en e2e/ y tienen su propio runner.
export default defineConfig({
  // tsconfig deja el JSX tal cual para Next: aquí hay que convertirlo para poder probar pantallas.
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    include: ["tests/**/*.test.ts"],
  },
});
