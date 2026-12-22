import { SEEDED, seedDemo } from "./seed.ts";
import { demoStore } from "./store.ts";

// `pnpm --filter @arquiagent/web demo:seed`
seedDemo(demoStore());
console.log("Planos de ejemplo listos:");
for (const id of Object.values(SEEDED)) console.log(`  http://localhost:3461/planos/${id}`);
