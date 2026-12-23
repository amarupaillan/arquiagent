import type { ChangeKind } from "@arquiagent/plan-core";

export type ComparedKind = ChangeKind | "material";

export const KINDS: readonly ComparedKind[] = ["added", "removed", "moved", "changed", "material"];

/**
 * Cómo se muestra cada clase de cambio, igual en el plano, la maqueta y el PDF. El color nunca va solo:
 * cada uno tiene además su tipo de línea (`dash`, en grosores de línea) y su número.
 */
export const LOOK: Readonly<
  Record<ComparedKind, { colour: string; dash: readonly number[]; one: string; many: string }>
> = {
  added: { colour: "#157347", dash: [], one: "agregado", many: "agregados" },
  removed: { colour: "#b42318", dash: [3, 2], one: "quitado", many: "quitados" },
  moved: { colour: "#1d4ed8", dash: [9, 1.5, 1, 1.5], one: "movido", many: "movidos" },
  changed: { colour: "#6d28d9", dash: [6, 2], one: "cambiado", many: "cambiados" },
  material: { colour: "#a14a00", dash: [1, 1.5], one: "de material", many: "de material" },
};

/** "#157347" → 0x157347, como lo pide la maqueta. */
export const colourNumber = (kind: ComparedKind): number =>
  Number.parseInt(LOOK[kind].colour.slice(1), 16);
