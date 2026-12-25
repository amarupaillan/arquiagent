import { reachOf } from "../../../../lib/library/portal/agent/recipes";

/** Donde vive el portal inventado de `agent/demo.ts`. */
export const AT = "https://portal.example.com";
export const reach = reachOf("example.com", `${AT}/ingreso`);
