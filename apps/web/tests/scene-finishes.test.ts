import { emptyScene } from "@arquiagent/scene-core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { forgetSaved, savedFinishes } from "../components/scene/finishes.ts";
import { kitchen } from "./understand/fixture.ts";

/** Lo que guardaba el equipo antes de que las terminaciones fueran parte del plano. */
const store = (materials: Record<string, object>): Map<string, string> => {
  const kept = new Map([["maqueta:p", JSON.stringify({ ...emptyScene("p"), materials })]]);
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      removeItem: (key: string) => kept.delete(key),
    },
  });
  return kept;
};
afterEach(() => vi.unstubAllGlobals());

describe("terminaciones que estaban guardadas solo en este equipo", () => {
  it("se traen con el nombre de hoy, salvo las de algo que ya no está", () => {
    store({ e2: { material: "acero_inoxidable" }, zz9: { material: "cobre" } });
    const found = savedFinishes("p", kitchen());
    expect(found.map((op) => op.target)).toEqual(["e2"]);
    expect(found[0]?.finish.material).toBe("acero-inox-304");
  });

  it("no pisan lo que el plano ya tiene", () => {
    store({ e2: { material: "cobre" } });
    const plan = { ...kitchen(), finishes: { e2: { material: "laton" } } };
    expect(savedFinishes("p", plan)).toEqual([]);
  });

  it("se olvidan, y algo ilegible no rompe nada", () => {
    const kept = store({ e2: { material: "cobre" } });
    forgetSaved("p");
    expect(kept.size).toBe(0);
    kept.set("maqueta:p", "{");
    expect(savedFinishes("p", kitchen())).toEqual([]);
  });
});
