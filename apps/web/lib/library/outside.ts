import "server-only";

import type { Member } from "../auth/session";
import { fakeAi } from "../demo/flag";
import { demoIdentify, demoWeb } from "./demo";
import { firecrawl } from "./firecrawl";
import { photoReader } from "./identify";
import { browserWeb } from "./portal/web";
import { searchPolyHaven } from "./polyhaven";
import type { Outside } from "./store";

/**
 * Lo que el buscador usa de afuera. En la demostración internet y la IA son de mentira, salvo que se
 * pidan de verdad (`ARQUIAGENT_DEMO_FIND=real`, `ARQUIAGENT_DEMO_AI=real`). Poly Haven es gratis y sin
 * clave: se usa siempre.
 */
export function outside(
  { orgId }: Member,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Outside {
  const pretend = env.ARQUIAGENT_DEMO === "1" && env.ARQUIAGENT_DEMO_FIND !== "real";
  return {
    // Con navegador propio, Firecrawl queda solo para encontrar sitios nuevos.
    web: pretend
      ? demoWeb
      : env.ARQUIAGENT_FIND_BROWSER === "1"
        ? browserWeb({ fallback: firecrawl(orgId, env), env })
        : firecrawl(orgId, env),
    identify: fakeAi(env) ? demoIdentify : photoReader(orgId, env),
    haven: (kind) => searchPolyHaven(kind),
  };
}
