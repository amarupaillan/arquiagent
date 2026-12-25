import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { chooseTheme, currentTheme, onTheme, THEME_KEY, THEME_SCRIPT } from "../lib/theme";

const saved = new Map<string, string>();
const root = { dataset: {} as Record<string, string> };

beforeEach(() => {
  saved.clear();
  root.dataset = {};
  vi.stubGlobal("document", { documentElement: root, querySelector: () => null });
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
  });
});
afterEach(() => vi.unstubAllGlobals());

const load = () => new Function(THEME_SCRIPT)();

it("parte en negro si nadie eligió", () => {
  load();
  expect(currentTheme()).toBe("dark");
});

it("recuerda el blanco al volver a abrir, y avisa a quien lo muestra", () => {
  const changed = vi.fn();
  const stop = onTheme(changed);
  chooseTheme("light");
  expect(changed).toHaveBeenCalledOnce();
  stop();
  root.dataset = {};
  load();
  expect(currentTheme()).toBe("light");
});

it("vuelve a negro y también lo recuerda", () => {
  chooseTheme("light");
  chooseTheme("dark");
  expect(currentTheme()).toBe("dark");
  expect(saved.get(THEME_KEY)).toBe("dark");
});

it("sin memoria en el navegador igual cambia", () => {
  vi.stubGlobal("localStorage", {
    getItem: () => {
      throw new Error("bloqueado");
    },
    setItem: () => {
      throw new Error("bloqueado");
    },
  });
  expect(load).not.toThrow();
  chooseTheme("light");
  expect(currentTheme()).toBe("light");
});
