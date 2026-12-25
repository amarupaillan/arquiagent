import { GOAL, type GoalItem, type Group, GROUPS } from "./goal.ts";

const MODEL = { yes: "Sí", account: "Sí, con cuenta", unseen: "No se ve" } as const;
const cell = (text: string): string => text.replaceAll("|", "/").replace(/\s+/g, " ").trim();
const link = (text: string, url: string | null): string =>
  url === null ? "por confirmar" : `[${text}](${url.replaceAll(")", "%29")})`;

const row = (item: GoalItem, n: number): string => {
  const { type, brand, model, why, whySource, source, model3d, note } = item;
  const reason = `${cell(why)}${whySource === null ? "" : ` (${link("lo dice", whySource)})`}`;
  const cells = [n, cell(type), cell(brand), cell(model), reason, link("ficha", source)];
  return `| ${[...cells, MODEL[model3d], cell(note)].join(" | ")} |`;
};

/** La tabla de `docs/catalogo/lista-equipos.md`. */
export function goalTable(items: readonly GoalItem[] = GOAL): string {
  const count = (test: (item: GoalItem) => boolean): number => items.filter(test).length;
  const parts = (Object.keys(GROUPS) as Group[]).map((group) => {
    const rows = items.flatMap((item, i) => (item.group === group ? [row(item, i + 1)] : []));
    return [
      `## ${GROUPS[group]} (${rows.length})`,
      "",
      "| N° | Tipo | Marca | Modelo | Por qué está | Fuente | 3D | Nota |",
      "|---|---|---|---|---|---|---|---|",
      ...rows,
    ].join("\n");
  });
  return `# Los ${items.length} equipos más usados

Meta de la librería. Se armó el 2026-12-23 con páginas públicas. La tabla se escribe sola desde \`apps/web/lib/library/goal-list.json\`: los cambios van ahí, y después \`node apps/web/scripts/equipment-goal.ts\`.

- **Con fuente:** ${count(({ source }) => source !== null)} de ${items.length}. Se abrió esa página y nombra el modelo.
- **3D a la vista:** ${count(({ model3d }) => model3d === "yes")}. Con cuenta: ${count(({ model3d }) => model3d === "account")}. En los demás no se vio; puede que lo entreguen al pedirlo.
- **Por qué está cada uno:** ${count(({ whySource }) => whySource !== null)} tienen una página que lo respalda, y la columna la enlaza. **Los demás son criterio nuestro**, por tamaño y uso habitual: falta que el arquitecto los confirme.
- **No se revisó** si cada modelo se vende en Chile ni si sigue en fabricación.

${parts.join("\n\n")}
`;
}
