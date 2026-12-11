import { delimiter, resolve } from "node:path";

import { defineConfig, devices } from "@playwright/test";

// Variables locales (.env.local) para los tests; en CI las entrega el job e2e. No se imprimen.
try {
  process.loadEnvFile(".env.local");
} catch {
  // Sin archivo local: se usan las variables del entorno.
}

const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: /.*\.spec\.ts/,
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Requiere `pnpm build` antes (next start sirve la build de producción).
  webServer: {
    command: `pnpm exec next start -p ${PORT}`,
    url: `${baseURL}/ingresar`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    // La IA de las pruebas es un programa de mentira que se llama igual que la CLI real.
    env: {
      AI_PROVIDER: "claude-cli",
      PATH: `${resolve("e2e/bin")}${delimiter}${process.env.PATH ?? ""}`,
    },
  },
});
