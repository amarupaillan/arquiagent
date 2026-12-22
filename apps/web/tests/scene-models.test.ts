import { describe, expect, it } from "vitest";

import { modelsOf, productsIn } from "../components/scene/use-models";
import { GENERIC } from "../lib/library/kinds";
import type { Product } from "../lib/library/types";
import { kitchen } from "./understand/fixture";

const ID = "11111111-1111-4111-8111-111111111111";

describe("los 3D de la librería en la maqueta", () => {
  it("pide una vez cada producto del plano y de la propuesta, y nada de lo genérico", () => {
    const [now, next] = [kitchen(), kitchen()];
    const [piece] = Object.values(now.equipment);
    expect(productsIn([now, null])).toEqual([]);
    now.equipment.a = { ...piece!, id: "a", catalog_id: ID };
    next.equipment.a = { ...piece!, id: "a", catalog_id: ID };
    next.equipment.b = { ...piece!, id: "b", catalog_id: "base:counter" };
    expect(productsIn([now, next])).toEqual([ID]);
  });

  it("solo usa los archivos que se pueden mostrar", () => {
    const bounds = { min: [0, 0, 0], max: [1, 1, 1] } as const;
    const base = { ...GENERIC[0]!, id: ID, generic: false };
    const file = (more: Partial<NonNullable<Product["model3d"]>>): Product => ({
      ...base,
      model3d: { url: "/x", format: "glb", ready: true, bounds, ...more },
    });
    expect([...modelsOf([file({})])]).toEqual([[ID, { url: "/x", bounds }]]);
    expect(modelsOf([file({ ready: false }), file({ bounds: null }), base]).size).toBe(0);
  });
});
