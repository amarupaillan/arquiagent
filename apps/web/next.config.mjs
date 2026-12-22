/** @type {import("next").NextConfig} */
const nextConfig = {
  // Los paquetes del monorepo son TypeScript fuente (exports en src/index.ts).
  transpilePackages: [
    "@arquiagent/ai-adapter",
    "@arquiagent/ops-schema",
    "@arquiagent/plan-contract",
    "@arquiagent/plan-core",
  ],
};

export default nextConfig;
