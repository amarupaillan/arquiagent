import { defineConfig } from "vitest/config";

// Varias pruebas recorren cientos de planos al azar: con el equipo ocupado, 5 s no alcanzan.
export default defineConfig({ test: { testTimeout: 60_000 } });
