import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { goalTable } from "../lib/library/goal-table.ts";

// `node apps/web/scripts/equipment-goal.ts`, después de cambiar `lib/library/goal-list.json`.
const file = fileURLToPath(new URL("../../../docs/catalogo/lista-equipos.md", import.meta.url));
writeFileSync(file, goalTable());
