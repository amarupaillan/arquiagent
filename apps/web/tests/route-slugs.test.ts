import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Next no acepta dos nombres para el mismo segmento dinámico de la URL ("[id]" y "[projectId]" bajo
// /proyectos). `next build` no siempre lo detecta, pero `next start` se cae al arrancar. Los grupos
// "(app)" no cuentan en la URL, así que se comparan las rutas sin ellos.
const APP_DIR = join(import.meta.dirname, "..", "app");

type Conflict = { urlPath: string; names: string[] };

function dynamicSlugConflicts(root: string): Conflict[] {
  // URL (sin grupos) → nombres de segmento dinámico que cuelgan de ella.
  const slugsByParent = new Map<string, Set<string>>();

  function walk(dir: string, urlPath: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const name = entry.name;
      if (name.startsWith("_") || name.startsWith("@")) continue;
      if (name.startsWith("(") && name.endsWith(")")) {
        walk(join(dir, name), urlPath);
        continue;
      }
      if (name.startsWith("[") && name.endsWith("]")) {
        const slug = name.replace(/^\[+\.{0,3}/, "").replace(/\]+$/, "");
        const names = slugsByParent.get(urlPath) ?? new Set<string>();
        names.add(slug);
        slugsByParent.set(urlPath, names);
        walk(join(dir, name), `${urlPath}/[]`);
        continue;
      }
      walk(join(dir, name), `${urlPath}/${name}`);
    }
  }

  walk(root, "");
  return [...slugsByParent]
    .filter(([, names]) => names.size > 1)
    .map(([urlPath, names]) => ({ urlPath: urlPath || "/", names: [...names].sort() }));
}

describe("rutas de la app", () => {
  it("cada segmento dinámico de la URL tiene un solo nombre (si no, next start no arranca)", () => {
    expect(dynamicSlugConflicts(APP_DIR)).toEqual([]);
  });
});
