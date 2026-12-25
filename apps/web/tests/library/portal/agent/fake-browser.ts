import type { PortalBrowser } from "../../../../lib/library/portal/agent/browser";
import {
  COUNT_LINKS,
  FILL_CODE,
  FILL_LOGIN,
  LOOK,
  type Look,
  SNAPSHOT,
  type Snapshot,
} from "../../../../lib/library/portal/agent/page-scripts";
import type { Reach, Recipe } from "../../../../lib/library/portal/agent/recipes";

export const SITE = "rational-online.com";
const AT = `https://portal.${SITE}`;
export const recipe: Recipe = {
  brand: "Rational",
  login: `${AT}/login`,
  origins: [AT],
  start: [`${AT}/cad`],
};
export const reach: Reach = {
  open: (raw, base) => {
    const url = new URL(raw, base);
    url.hash = "";
    return url.hostname.endsWith(SITE) ? url : null;
  },
};

/** Navegador de mentira: una página de ingreso y una lista con archivos 3D. */
export function fakeBrowser({
  right = "buena",
  code = null,
  codeMoved = false,
  models = ["iCombi Pro 6-1/1", "iCombi Pro 10-1/1"],
}: { right?: string; code?: string | null; codeMoved?: boolean; models?: string[] } = {}) {
  const typed: unknown[][] = [];
  let closed = 0;
  /** Lo que pasó, en orden: con quién se puede hablar y cuándo se escribió la clave. */
  const steps: string[] = [];
  const base = { href: `${AT}/login`, ready: true, sent: false, user: true, captcha: false };
  let look: Look = { ...base, password: true, code: false };
  const inside: Look = { ...base, href: `${AT}/home`, user: false, password: false, code: false };
  const list: Snapshot = {
    href: `${AT}/cad`,
    title: "CAD",
    image: null,
    markdown: "# CAD",
    links: models.map((name, i) => ({
      href: `${AT}/files/${i}.glb`,
      text: "Download GLB 3D",
      near: `${name} Download GLB 3D`,
    })),
  };
  const browser: PortalBrowser = {
    close: async () => {
      closed += 1;
    },
    only: (allows) => {
      steps.push(
        allows === null
          ? "abierto"
          : `solo ${[`portal.${SITE}`, "ladron.test"].filter((host) => allows(host))}`,
      );
    },
    page: async () => ({
      goto: async (url) => {
        if (url === "about:blank") steps.push("en blanco");
        return url;
      },
      cookies: async () => [],
      run: async <T>(script: string, ...args: readonly unknown[]): Promise<T> => {
        const answer = (): unknown => {
          switch (script) {
            case LOOK:
              return look;
            case FILL_LOGIN:
              typed.push([...args]);
              steps.push("clave");
              look =
                args[2] !== right
                  ? { ...base, password: true, code: false }
                  : code === null
                    ? inside
                    : { ...base, password: false, code: true };
              return "sent";
            case FILL_CODE:
              if (codeMoved) return "moved";
              typed.push([...args]);
              if (args[1] === code) look = inside;
              return "sent";
            case COUNT_LINKS:
              return list.links.length;
            case SNAPSHOT:
              return list;
            default:
              throw new Error("no esperaba eso");
          }
        };
        return answer() as T;
      },
    }),
  };
  return { browser, typed, steps, closed: () => closed };
}
