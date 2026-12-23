import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { emptyPlan } from "@arquiagent/plan-contract";
import { apply } from "@arquiagent/plan-core";

import type { SketchReply } from "../sketch/reply.ts";
import { cannedReply } from "./ai.ts";
import {
  DEMO_ORG,
  DEMO_USER,
  type DemoRow,
  demoRow,
  type DemoStore,
  type DemoTable,
  type DemoTables,
} from "./store.ts";

const id = (n: number): string => `de300000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Planos de ejemplo. El id no cambia: sirve para abrirlos directo en `/planos/<id>`. */
export const SEEDED = {
  simple: id(101),
  corner: id(102),
  question: id(103),
  installed: id(104),
} as const;

/** Crea los planos de ejemplo. Si ya estaban, los deja como nuevos; los demás no se tocan. */
export function seedDemo(store: DemoStore): void {
  store.change((tables) => {
    const seeded: readonly unknown[] = Object.values(SEEDED);
    for (const table of ["revision", "intent", "proposal"] as const) {
      tables[table] = tables[table].filter((row) => !seeded.includes(row.project_id));
    }
    tables.project = tables.project.filter((row) => !seeded.includes(row.id));
    savedPlan(tables, SEEDED.simple, "PRUEBA Cocina simple", "cocina-simple");
    savedPlan(tables, SEEDED.corner, "PRUEBA Cocina en L", "cocina-en-l");
    savedPlan(
      tables,
      SEEDED.installed,
      "PRUEBA Cocina con instalaciones y desniveles",
      "cocina-instalada",
    );
    openConversation(tables);
  });
}

function add(tables: DemoTables, table: DemoTable, values: DemoRow): string {
  const row = demoRow(
    table,
    { org_id: DEMO_ORG.id, created_by: DEMO_USER.id, ...values },
    tables[table],
  );
  tables[table].push(row);
  return String(row.id);
}

function startPlan(tables: DemoTables, planId: string, name: string): string {
  add(tables, "project", { id: planId, name });
  return add(tables, "revision", { project_id: planId, seq: 1, doc: emptyPlan() });
}

/** Un mensaje del arquitecto con su respuesta. */
function exchange(
  tables: DemoTables,
  planId: string,
  revisionId: string,
  said: string,
  answer: SketchReply,
): DemoRow {
  const intent = add(tables, "intent", {
    project_id: planId,
    revision_id: revisionId,
    transcript: said,
  });
  const { measurements, assumptions, questions, lessons } = answer;
  const row = demoRow(
    "proposal",
    {
      org_id: DEMO_ORG.id,
      project_id: planId,
      revision_id: revisionId,
      intent_id: intent,
      source: "sketch",
      ops: answer.ops,
      question: questions[0] ?? null,
      reading: answer.understood,
      details: {
        measurements: measurements.map((item) => ({
          ...item,
          check: { status: "ok", actual: item.mm },
        })),
        assumptions,
        questions,
        warnings: [],
        lessons,
      },
      model: "demo",
    },
    tables.proposal,
  );
  tables.proposal.push(row);
  return row;
}

/** Guarda la versión que deja una propuesta al aceptarla. */
function accept(tables: DemoTables, planId: string, proposal: DemoRow, doc: unknown): string {
  const revisionId = add(tables, "revision", {
    project_id: planId,
    seq: 2,
    parent_id: proposal.revision_id,
    doc,
    ops: proposal.ops,
  });
  Object.assign(proposal, {
    status: "accepted",
    decided_by: DEMO_USER.id,
    decided_at: new Date().toISOString(),
    resulting_revision_id: revisionId,
  });
  return revisionId;
}

function savedPlan(tables: DemoTables, planId: string, name: string, fixture: string): void {
  const file = new URL(
    `../../../../packages/plan-contract/fixtures/${fixture}.json`,
    import.meta.url,
  );
  const doc: unknown = JSON.parse(readFileSync(fileURLToPath(file), "utf8"));
  const first = startPlan(tables, planId, name);
  const proposal = exchange(tables, planId, first, "Un plano de ejemplo para probar", {
    understood: "Este es un plano de ejemplo. Puede cambiarlo con confianza.",
    ops: [],
    measurements: [],
    assumptions: [],
    questions: [],
    lessons: [],
  });
  accept(tables, planId, proposal, doc);
}

/** Una lectura aceptada y, encima, una propuesta en azul con una pregunta abierta. */
function openConversation(tables: DemoTables): void {
  const planId = SEEDED.question;
  const first = startPlan(tables, planId, "PRUEBA Cocina con una pregunta");
  const sketch = { ...cannedReply(""), questions: [] };
  const doc = apply(emptyPlan(), sketch.ops);
  if (!doc.ok) throw new Error(`El croquis de ejemplo no se puede aplicar: ${doc.error.message}`);
  const read = exchange(
    tables,
    planId,
    first,
    "Es una cocina de 5,20 por 3,80 con la puerta abajo",
    sketch,
  );
  const second = accept(tables, planId, read, doc.value);
  const plan = {
    walls: Object.values(doc.value.walls).map(({ id: wallId, a, b }) => ({
      id: wallId,
      a: [a.x, a.y],
      b: [b.x, b.y],
    })),
    openings: Object.values(doc.value.openings),
    equipment: Object.values(doc.value.equipment),
  };
  const said = "agrega un mesón";
  const prompt = `Plano actual:\n${JSON.stringify(plan)}\n\nEl arquitecto dice ahora: «${said}»`;
  exchange(tables, planId, second, said, cannedReply(prompt));
}
