import { emptyScene, type SceneDoc } from "@arquiagent/scene-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { recordScene, savedHistory, savedScene, sceneAt } from "../../components/scene/finishes";

const scene = (material: string): SceneDoc => ({
  ...emptyScene("p"),
  materials: { e1: { material } },
});
const versions = [3, 2, 1].map((seq) => ({ id: `v${seq}`, seq }));
let stored: Map<string, string>;
let full = false;

beforeEach(() => {
  stored = new Map();
  full = false;
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (full) throw new DOMException("lleno", "QuotaExceededError");
        stored.set(key, value);
      },
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

const at = (seq: number): SceneDoc | null => sceneAt(savedHistory("p"), versions, seq);

describe("las terminaciones de cada versión", () => {
  it("usa las suyas o las de la anterior más cercana, nunca las de una posterior", () => {
    recordScene("p", "v2", scene("rojo"));
    expect(at(1)).toBeNull();
    expect(at(2)).toEqual(scene("rojo"));
    expect(at(3)).toEqual(scene("rojo"));
    recordScene("p", "v3", scene("gris"));
    expect(at(2)).toEqual(scene("rojo"));
    expect(at(3)).toEqual(scene("gris"));
  });

  it("vale lo último que se puso en esa versión", () => {
    recordScene("p", "v1", scene("rojo"));
    recordScene("p", "v1", scene("gris"));
    expect(at(1)).toEqual(scene("gris"));
  });

  it("no toca las terminaciones vigentes ni las de otro plano", () => {
    recordScene("p", "v1", scene("rojo"));
    expect(savedScene("p")).toBeNull();
    expect(sceneAt(savedHistory("otro"), versions, 3)).toBeNull();
  });

  it("sin espacio o con algo ilegible, no sabe; no se cae", () => {
    full = true;
    recordScene("p", "v1", scene("rojo"));
    expect(at(1)).toBeNull();
    expect(sceneAt("{roto", versions, 3)).toBeNull();
    expect(sceneAt('{"v1":{"otra":"cosa"}}', versions, 3)).toBeNull();
  });
});
