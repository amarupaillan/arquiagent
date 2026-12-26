import "server-only";

import { z } from "zod";

import type { Member } from "../auth/session";
import { DimsInput } from "../library/store";
import { docOrEmpty } from "../plans/doc";
import { inTrash, PlanError } from "../plans/errors";
import { pendingProposal, type ProposalRow } from "../plans/state";
import { type Db, SKETCH_SOURCE, unavailable } from "../plans/store";
import { updatedExactlyOne } from "../projects/updates";
import { type QuoteChange, quoteChanges } from "./changes";
import {
  type Catalog,
  type CatalogEntry,
  type Group,
  itemsOf,
  type LibraryPrice,
  type Quote,
  quoteOf,
  type SavedLine,
  type SavedLines,
} from "./lines";
import { MAX_PRICE } from "./money";

export interface QuoteVersion {
  id: string;
  seq: number;
  at: string;
}

export interface QuoteView {
  planId: string;
  name: string;
  /** Todas, de la más nueva a la más antigua. */
  versions: QuoteVersion[];
  version: QuoteVersion;
  /** Con cuál se compara. null: no hay una anterior. */
  against: QuoteVersion | null;
  quote: Quote;
  before: Quote | null;
  changes: QuoteChange[];
  /** El plano tiene una propuesta sin aceptar: no está en ninguna versión. */
  pending: boolean;
  /** false: falta la tabla de precios en la base. La lista sirve igual. */
  canSave: boolean;
}

const notFound = (): PlanError => new PlanError(404, "NOT_FOUND", "Ese plano no existe.");

/**
 * La cotización de una versión guardada, la última si no se dice cuál. Se calcula cada vez desde el
 * plano: no hay una copia que pueda quedar vieja.
 */
export async function loadQuote(
  db: Db,
  member: Member,
  planId: string,
  wanted: { version?: string | undefined; against?: string | undefined } = {},
): Promise<QuoteView> {
  const name = await openPlan(db, member, planId);
  const revisions = await db
    .from("revision")
    .select("id, seq, created_at")
    .eq("project_id", planId)
    .eq("kind", "plan")
    .order("seq", { ascending: false });
  if (revisions.error) throw unavailable();
  const versions = revisions.data.map((row) => ({ id: row.id, seq: row.seq, at: row.created_at }));
  const version = wanted.version ? versions.find(({ id }) => id === wanted.version) : versions[0];
  if (!version) {
    throw wanted.version
      ? new PlanError(404, "NOT_FOUND", "Esa versión no existe.")
      : new PlanError(409, "EMPTY", "Todavía no hay un plano.");
  }
  // Solo se compara hacia atrás. Una que no corresponde se ignora: vale la inmediatamente anterior.
  const older = versions.filter(({ seq }) => seq < version.seq);
  const against = older.find(({ id }) => id === wanted.against) ?? older[0] ?? null;

  const ids = [version.id, ...(against ? [against.id] : [])];
  const [docs, saved, proposals] = await Promise.all([
    db.from("revision").select("id, doc").eq("project_id", planId).in("id", ids),
    savedLines(db, planId),
    db
      .from("proposal")
      .select(
        "id, intent_id, revision_id, resulting_revision_id, status, ops, reading, details, created_at",
      )
      .eq("project_id", planId)
      .eq("source", SKETCH_SOURCE)
      .order("created_at", { ascending: false })
      .limit(1),
  ]);
  if (docs.error || proposals.error) throw unavailable();
  const itemsIn = (id: string) => {
    const row = docs.data.find((doc) => doc.id === id);
    if (!row) throw unavailable();
    return itemsOf(docOrEmpty(row.doc));
  };
  const items = itemsIn(version.id);
  const old = against ? itemsIn(against.id) : null;
  const catalog = await catalogOf(db, member, [...items, ...(old ?? [])]);
  const lines = saved ?? new Map<string, SavedLine>();
  return {
    planId,
    name,
    versions,
    version,
    against,
    quote: quoteOf(items, catalog, lines),
    before: old && quoteOf(old, catalog, lines),
    changes: old ? quoteChanges(old, items, catalog, lines) : [],
    pending: pendingProposal(versions[0]?.id ?? null, proposals.data as ProposalRow[]) !== null,
    canSave: saved !== null,
  };
}

/** El nombre del plano, si es de la organización y no está en la papelera. */
export async function openPlan(db: Db, member: Member, planId: string): Promise<string> {
  const { data, error } = await db
    .from("project")
    .select("name, trashed_at")
    .eq("id", planId)
    .eq("org_id", member.orgId)
    .maybeSingle();
  if (error) throw unavailable();
  if (!data) throw notFound();
  if (data.trashed_at) throw inTrash();
  return data.name;
}

/** La tabla llega con la migración 20261222160000: antes de aplicarla, la base dice que no existe. */
const noTable = (error: { code?: string }): boolean =>
  error.code === "PGRST205" || error.code === "42P01";

const isGroup = (group: string | null): group is Group => group === "buy" || group === "make";

/** null: la base todavía no guarda precios. */
async function savedLines(db: Db, planId: string): Promise<SavedLines | null> {
  const { data, error } = await db
    .from("quote_line")
    .select("line_key, unit_price, line_group")
    .eq("project_id", planId);
  if (error) {
    if (noTable(error)) return null;
    throw unavailable();
  }
  return new Map(
    data.map((row) => [
      row.line_key,
      { price: row.unit_price, group: isGroup(row.line_group) ? row.line_group : null },
    ]),
  );
}

const Price = z.object({
  amount: z.number().positive().max(MAX_PRICE),
  currency: z.string().trim().toUpperCase().min(1).max(10),
  kind: z.string().max(40).nullable().catch(null).default(null),
});

/** Un precio que no se entiende es como no tenerlo: la línea queda sin precio. */
export function readPrice(raw: unknown): LibraryPrice | null {
  const parsed = Price.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Ids por consulta: van en la dirección, que tiene un largo máximo. */
const CHUNK = 100;

async function catalogOf(
  db: Db,
  member: Member,
  items: ReadonlyArray<{ catalogId: string | null }>,
): Promise<Catalog> {
  // Un id que no es uuid haría fallar la consulta completa.
  const ids = [...new Set(items.map((item) => item.catalogId))].filter(
    (id) => z.uuid().safeParse(id).success,
  ) as string[];
  const chunks = Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) =>
    ids.slice(i * CHUNK, (i + 1) * CHUNK),
  );
  const answers = await Promise.all(
    chunks.map((chunk) =>
      db
        .from("catalog_item")
        .select("id, name, brand, model, category, dims_mm, price")
        .eq("org_id", member.orgId)
        .in("id", chunk),
    ),
  );
  return new Map(
    answers.flatMap(({ data, error }) => {
      if (error) throw unavailable();
      return data.map((row): [string, CatalogEntry] => [
        row.id,
        {
          name: row.name ?? ([row.brand, row.model].filter(Boolean).join(" ") || row.category),
          brand: row.brand,
          model: row.model,
          dims: DimsInput.safeParse(row.dims_mm).data ?? null,
          price: readPrice(row.price),
        },
      ]);
    }),
  );
}

/** Precio o grupo de una línea. Cada uno se guarda por separado: así uno no pisa al otro. */
export type LineChange = { price: number | null } | { group: Group };

export async function saveLine(
  db: Db,
  member: Member,
  planId: string,
  key: string,
  change: LineChange,
): Promise<void> {
  await openPlan(db, member, planId);
  const { data, error } = await db
    .from("quote_line")
    .upsert(
      {
        project_id: planId,
        org_id: member.orgId,
        line_key: key,
        ...("price" in change ? { unit_price: change.price } : { line_group: change.group }),
      },
      { onConflict: "project_id,line_key" },
    )
    .select("line_key");
  if (error && noTable(error)) {
    throw new PlanError(
      503,
      "NOT_READY",
      "Todavía no puedo guardar precios: falta activarlos en la base. Avísele a Amaru.",
    );
  }
  if (error?.code === "42501") {
    throw new PlanError(403, "FORBIDDEN", "Su cuenta no puede cambiar la cotización.");
  }
  if (error || !updatedExactlyOne(data)) throw unavailable();
}
