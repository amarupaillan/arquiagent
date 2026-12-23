import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

/** @type {import("next").NextConfig} */
const nextConfig = {
  // Si se corta la red al pedir el plano de nuevo, Next espera y reintenta. Sin esto carga la dirección
  // entera, y en vez del plano queda la página de error del navegador.
  experimental: { useOffline: true },
  // Busca sus propios archivos al partir: empaquetado no los encuentra.
  serverExternalPackages: ["playwright-core"],
  // Los paquetes del monorepo son TypeScript fuente (exports en src/index.ts).
  transpilePackages: [
    "@arquiagent/ai-adapter",
    "@arquiagent/ops-schema",
    "@arquiagent/plan-contract",
    "@arquiagent/plan-core",
    "@arquiagent/scene-core",
    "@arquiagent/scene-view",
  ],
};

/** @param {string} phase */
export default function config(phase) {
  // La demostración deja entrar sin contraseña: fuera de `next dev` la app no arranca ni se construye.
  if (process.env.ARQUIAGENT_DEMO === "1" && phase !== PHASE_DEVELOPMENT_SERVER) {
    throw new Error("ARQUIAGENT_DEMO=1 solo sirve con `next dev` (ver lib/demo/flag.ts).");
  }
  // En la demostración, el globo de Next tapa los botones de abajo. Los errores se muestran igual.
  return process.env.ARQUIAGENT_DEMO === "1" ? { ...nextConfig, devIndicators: false } : nextConfig;
}
