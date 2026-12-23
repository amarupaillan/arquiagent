import type { Component } from "@arquiagent/ops-schema";

import type { Doc } from "./doc.ts";

/**
 * El material de una pieza se elige por dos caminos: por partes (`component`) o como terminación
 * (`finishes`). Manda lo último: cada uno saca lo que el otro tenía en ese lugar. Aquí están las dos
 * mitades de esa regla; quien dibuja, cotiza o compara lee los dos juntos con `sceneOf` (scene-core).
 */
export function withoutMaterial(component: Component, part?: string): Component | undefined {
  const parts = Object.fromEntries(
    Object.entries(component.parts).flatMap(([id, spec]) => {
      if (id !== part) return [[id, spec]];
      const rest = Object.fromEntries(Object.entries(spec).filter(([key]) => key !== "material"));
      return Object.keys(rest).length === 0 ? [] : [[id, rest]];
    }),
  );
  const { material } = component;
  const whole = part === undefined || material === undefined ? {} : { material };
  return "material" in whole || Object.keys(parts).length > 0 ? { ...whole, parts } : undefined;
}

/** Terminaciones que dejarían de verse, o taparían, un material nuevo en esa parte o en toda la pieza. */
export function finishesOver(doc: Doc, id: string, part?: string): string[] {
  const root = part === undefined ? id : `${id}/${part}`;
  return Object.keys(doc.finishes ?? {}).filter((key) => {
    if (key === root || key.startsWith(`${root}:`)) return true;
    return key.startsWith(part === undefined ? `${root}/` : `${root}_`);
  });
}

/** La pieza por partes, con los materiales que se le pusieron como terminación: lo que se ve. */
export function dressedComponent(
  doc: Doc,
  id: string,
  component: Component | undefined,
): Component | undefined {
  const finishes = Object.entries(doc.finishes ?? {});
  const whole = doc.finishes?.[id]?.material ?? component?.material;
  const parts = { ...component?.parts };
  let changed = whole !== component?.material;
  for (const [key, { material }] of finishes) {
    const part = key.startsWith(`${id}/`) ? key.slice(id.length + 1) : "";
    if (part === "" || part.includes(":")) continue;
    parts[part] = { ...parts[part], material };
    changed = true;
  }
  return changed ? { ...(whole === undefined ? {} : { material: whole }), parts } : component;
}
