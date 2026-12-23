import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineConfig, devices } from "@playwright/test";

// El recorrido completo sobre la demostración: sin internet, sin claves y sin tocar datos reales.
// `pnpm --filter @arquiagent/web tour`. Guía y resultados: docs/pruebas/.
const PORT = Number(process.env.TOUR_PORT ?? 3471);
// Lo heredan los procesos de las pruebas: todos miran la misma carpeta, nueva en cada corrida.
process.env.TOUR_DIR ??= mkdtempSync(join(tmpdir(), "arquiagent-recorrido-"));

export default defineConfig({
  testDir: "./tour",
  outputDir: "./test-results/tour",
  // Cada tramo usa su propio plano: van a la vez, y si uno falla los demás siguen.
  fullyParallel: true,
  workers: 3,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://127.0.0.1:${PORT}`,
    // El iPad del arquitecto, acostado.
    viewport: { width: 1180, height: 820 },
    hasTouch: true,
    actionTimeout: 15_000,
    screenshot: "only-on-failure",
    // La maqueta se dibuja sin tarjeta de video.
    launchOptions: {
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
      // Un Chromium que ya esté instalado, si no es el de esta versión de Playwright.
      ...(process.env.TOUR_BROWSER ? { executablePath: process.env.TOUR_BROWSER } : {}),
    },
  },
  webServer: {
    command: `pnpm demo:seed && pnpm exec next dev -H 127.0.0.1 -p ${PORT}`,
    url: `http://127.0.0.1:${PORT}/ingresar`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      ARQUIAGENT_DEMO: "1",
      ARQUIAGENT_DEMO_DIR: process.env.TOUR_DIR,
      ARQUIAGENT_DEMO_DELAY_MS: "300",
    },
  },
});
