import type { Opening } from "@arquiagent/ops-schema";

type Leaf = NonNullable<Opening["leaf"]>;

const NAMES: Readonly<Record<Leaf, string>> = {
  hinged: "puerta batiente",
  swing: "puerta de vaivén",
  sliding: "puerta corredera",
  strip: "cortina de lamas",
  cold_room: "puerta de cámara de frío",
};
/** Cómo se llama una puerta según su hoja. Sin dato es batiente. */
export const doorName = (leaf: Leaf | undefined): string => NAMES[leaf ?? "hinged"];
