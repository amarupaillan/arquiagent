import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { emptyPlan, type PlanDoc } from "@arquiagent/plan-contract";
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
  writeDemoFile,
} from "./store.ts";

const id = (n: number): string => `de300000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Planos de ejemplo. El id no cambia: sirve para abrirlos directo en `/planos/<id>`. */
export const SEEDED = {
  simple: id(101),
  corner: id(102),
  question: id(103),
  versions: id(104),
  casino: id(105),
} as const;

/** El proyecto inventado de la demostración: junta dos planos y tiene tres documentos. */
export const SEEDED_FOLDER = id(201);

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
    savedPlan(tables, SEEDED.casino, "PRUEBA Casino con isla", "casino-isla");
    openConversation(tables);
    twoProposals(tables);
    seedFolder(store, tables);
  });
}

function seedFolder(store: DemoStore, tables: DemoTables): void {
  tables.folder = tables.folder.filter((row) => row.id !== SEEDED_FOLDER);
  tables.folder_document = tables.folder_document.filter((row) => row.folder_id !== SEEDED_FOLDER);
  add(tables, "folder", {
    id: SEEDED_FOLDER,
    name: "PRUEBA Casino central",
    about: "Casino de ejemplo para probar proyectos",
    location: "Calle Inventada 123",
  });
  for (const planId of [SEEDED.casino, SEEDED.corner]) {
    const plan = tables.project.find((row) => row.id === planId);
    if (plan) plan.folder_id = SEEDED_FOLDER;
  }
  const documents = [
    { n: 202, kind: "equipment_sheet", name: "PRUEBA ficha horno.csv" },
    { n: 203, kind: "catalog", name: "PRUEBA catálogo mesones.csv" },
    { n: 204, kind: "equipment_sheet", name: "PRUEBA ficha campana.csv" },
  ];
  for (const { n, kind, name } of documents) {
    const path = `${DEMO_ORG.id}/${SEEDED_FOLDER}/${id(n)}.csv`;
    const bytes = new TextEncoder().encode("dato,valor\nejemplo,1\n");
    const target = store.fileFor("documents", path);
    if (target && !existsSync(target)) writeDemoFile(target, bytes);
    add(tables, "folder_document", {
      id: id(n),
      folder_id: SEEDED_FOLDER,
      class: kind,
      name,
      storage_path: path,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      size_bytes: bytes.length,
    });
  }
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

function savedPlan(tables: DemoTables, planId: string, name: string, fixture: string): string {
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
  return accept(tables, planId, proposal, doc);
}

/** Dos versiones distintas de la misma cocina, para probar `/planos/<id>/comparar`. */
function twoProposals(tables: DemoTables): void {
  const planId = SEEDED.versions;
  const first = savedPlan(tables, planId, "PRUEBA Dos propuestas para comparar", "cocina-simple");
  const row = tables.revision.find(({ id: revision }) => revision === first);
  const doc = structuredClone(row?.doc) as PlanDoc;
  const { w1, w2, w4 } = doc.walls;
  const { e1, e2, e3 } = doc.equipment;
  const { p1 } = doc.openings;
  if (!w1 || !w2 || !w4 || !e1 || !e2 || !e3 || !p1) throw new Error("Cambió el plano de ejemplo");
  // El muro de arriba se corre un metro, con su ventana y el lavaplatos.
  for (const point of [w1.a, w1.b, w2.a, w4.a]) point.y -= 1000;
  e1.position.y -= 1000;
  e1.footprint = { w: 1800, d: 700 };
  e2.position.y += 1200;
  p1.offset += 1500;
  delete doc.equipment.e3;
  doc.equipment.e4 = {
    ...e1,
    id: "e4",
    label: "mesón de trabajo",
    footprint: { w: 1600, d: 700 },
    position: { x: 2300, y: 2200 },
  };
  add(tables, "revision", { project_id: planId, seq: 3, parent_id: first, doc });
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
