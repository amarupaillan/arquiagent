import { readFileSync } from "node:fs";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { AppDatabase } from "../supabase/database.ts";
import { demoLevanta } from "./levanta.ts";
import {
  DEMO_USER,
  type DemoRow,
  demoRow,
  type DemoStore,
  demoStore,
  type DemoTable,
  isDemoColumn,
  isDemoTable,
  writeDemoFile,
} from "./store.ts";

interface Answer {
  data: unknown;
  error: { code: string; message: string } | null;
}

/**
 * Cliente de Supabase de mentira para la demostración: cubre solo las consultas de /planos,
 * /aprendido, la librería y los archivos, con las reglas de la base que cambian lo que la app hace. Cualquier otra
 * consulta falla con un mensaje claro. Los permisos de verdad se prueban en `supabase/tests`.
 */
export function demoClient(): SupabaseClient<AppDatabase> {
  const store = demoStore();
  const user = { id: DEMO_USER.id, email: DEMO_USER.email };
  const session = async () => ({
    data: { session: { user, access_token: "demo", expires_at: Date.now() / 1000 + 86_400 } },
    error: null,
  });
  const client = {
    from: (table: string) => {
      if (!isDemoTable(table)) throw new Error(`Demostración: no existe la tabla ${table}.`);
      return new DemoQuery(store, table);
    },
    auth: {
      getUser: async () => ({ data: { user }, error: null }),
      getSession: session,
      refreshSession: session,
      signOut: async () => ({ error: null }),
    },
    storage: { from: (bucket: string) => bucketOf(store, bucket) },
    schema: () => demoLevanta(store),
  };
  return client as unknown as SupabaseClient<AppDatabase>;
}

function bucketOf(store: DemoStore, bucket: string) {
  const failed = (message: string) => ({ data: null, error: { message } });
  return {
    async upload(path: string, bytes: Uint8Array) {
      const target = store.fileFor(bucket, path);
      if (target === null) return failed("ruta no válida");
      try {
        writeDemoFile(target, bytes);
      } catch {
        return failed("no se pudo guardar");
      }
      return { data: { path }, error: null };
    },
    async download(path: string) {
      const target = store.fileFor(bucket, path);
      try {
        if (target === null) return failed("ruta no válida");
        return { data: new Blob([readFileSync(target)]), error: null };
      } catch {
        return failed("no existe");
      }
    },
  };
}

interface Shape {
  sort: { column: string; ascending: boolean } | null;
  max: number;
  filters: Array<[string, unknown]>;
  /** Columna con uno de varios valores. */
  among: Array<[string, readonly unknown[]]>;
  /** Columna que tiene que estar vacía (`true`) o con algo (`false`). */
  empty: Array<[string, boolean]>;
}
const blankShape = (): Shape => ({ sort: null, max: Infinity, filters: [], among: [], empty: [] });

class DemoQuery implements PromiseLike<Answer> {
  private readonly store: DemoStore;
  private readonly table: DemoTable;
  private readonly main = blankShape();
  /** Orden, tope y filtros de las tablas incluidas en el `select` (`revision(id, doc)`). */
  private readonly nested = new Map<string, Shape>();
  private columns: string | null = null;
  private one = false;
  private write: { kind: "insert" | "update" | "delete" | "upsert"; values: DemoRow } | null = null;
  /** Columnas que dicen si la fila de un `upsert` ya está. */
  private conflict: string[] = [];

  constructor(store: DemoStore, table: DemoTable) {
    this.store = store;
    this.table = table;
  }

  select(columns: string): this {
    this.columns = columns;
    return this;
  }
  insert(values: DemoRow): this {
    this.write = { kind: "insert", values };
    return this;
  }
  update(values: DemoRow): this {
    this.write = { kind: "update", values };
    return this;
  }
  upsert(values: DemoRow, { onConflict }: { onConflict: string }): this {
    this.write = { kind: "upsert", values };
    this.conflict = onConflict.split(",");
    return this;
  }
  delete(): this {
    this.write = { kind: "delete", values: {} };
    return this;
  }
  eq(column: string, value: unknown): this {
    const [table, inner] = column.split(".");
    if (table && inner) this.shapeOf(table).filters.push([inner, value]);
    else this.main.filters.push([column, value]);
    return this;
  }
  in(column: string, values: readonly unknown[]): this {
    this.main.among.push([column, values]);
    return this;
  }
  /** Solo `null`. */
  is(column: string): this {
    this.main.empty.push([column, true]);
    return this;
  }
  /** Solo `is`, `null`. */
  not(column: string): this {
    this.main.empty.push([column, false]);
    return this;
  }
  order(column: string, options: { ascending: boolean; referencedTable?: string }): this {
    this.shapeOf(options.referencedTable).sort = { column, ascending: options.ascending };
    return this;
  }
  limit(max: number, options: { referencedTable?: string } = {}): this {
    this.shapeOf(options.referencedTable).max = max;
    return this;
  }
  single(): this {
    this.one = true;
    return this;
  }
  maybeSingle(): this {
    return this.single();
  }
  overrideTypes(): this {
    return this;
  }

  then<A = Answer, B = never>(
    resolve?: ((value: Answer) => A | PromiseLike<A>) | null,
    reject?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): Promise<A | B> {
    return Promise.resolve()
      .then(() => this.run())
      .then(resolve, reject);
  }

  private shapeOf(table: string | undefined): Shape {
    if (table === undefined) return this.main;
    const shape = this.nested.get(table) ?? blankShape();
    this.nested.set(table, shape);
    return shape;
  }

  private run(): Answer {
    const { write } = this;
    if (write === null) return this.answer(pick(this.store.read()[this.table], this.main));
    return this.store.change((tables) => {
      const rows = tables[this.table];
      if (write.kind === "insert") {
        const problem = refusedInsert(this.table, write.values, tables);
        if (problem) return refused(problem);
        const row = demoRow(this.table, write.values, rows);
        rows.push(row);
        return this.answer([row]);
      }
      if (write.kind === "upsert") {
        const same = (row: DemoRow): boolean =>
          this.conflict.every((column) => row[column] === write.values[column]);
        const row = rows.find(same) ?? demoRow(this.table, {}, rows);
        if (!rows.includes(row)) rows.push(row);
        return this.answer([Object.assign(row, write.values)]);
      }
      const matches = pick(rows, this.main);
      if (write.kind === "delete") {
        if (!canRemove(this.table, matches, tables)) return refused("42501");
        tables[this.table] = rows.filter((row) => !matches.includes(row));
        if (this.table === "source_allowlist") {
          const gone = matches.map((row) => row.domain);
          tables.supplier_account = tables.supplier_account.filter(
            (row) => !gone.includes(row.site),
          );
        }
        return this.answer(matches);
      }
      if (matches.some((row) => !canDecide(this.table, row, write.values))) return refused("42501");
      if (this.table === "project" && "trashed_at" in write.values) {
        for (const row of matches) stampTrash(row, write.values);
        return this.answer(matches);
      }
      const decided = this.table === "proposal" ? { decided_at: new Date().toISOString() } : {};
      for (const row of matches) Object.assign(row, write.values, decided);
      return this.answer(matches);
    });
  }

  private answer(rows: readonly DemoRow[]): Answer {
    if (this.columns === null) return { data: null, error: null };
    const data = rows.map((row) => this.project(row));
    return { data: this.one ? (data[0] ?? null) : data, error: null };
  }

  private project(row: DemoRow): DemoRow {
    const out: DemoRow = {};
    for (const part of splitColumns(this.columns ?? "")) {
      const nested = /^(\w+)\(([^)]*)\)$/s.exec(part);
      if (!nested) {
        out[part] = valueOf(this.table, row, part);
        continue;
      }
      const [, table = "", columns = ""] = nested;
      if (!isDemoTable(table)) throw new Error(`Demostración: no existe la tabla ${table}.`);
      const shape = this.nested.get(table) ?? blankShape();
      const filters: Shape["filters"] = [["project_id", row.id], ...shape.filters];
      out[table] = pick(this.store.read()[table], { ...shape, filters }).map((child) =>
        Object.fromEntries(
          splitColumns(columns).map((column) => [column, valueOf(table, child, column)]),
        ),
      );
    }
    return out;
  }
}

const refused = (code: string): Answer => ({ data: null, error: { code, message: code } });

function valueOf(table: DemoTable, row: DemoRow, column: string): unknown {
  if (!isDemoColumn(table, column)) {
    throw new Error(`Demostración: ${table} no tiene la columna ${column}.`);
  }
  return row[column] ?? null;
}

/** Separa `a, b, c(d, e)` por las comas de afuera. */
const splitColumns = (columns: string): string[] =>
  columns
    .split(/,(?![^(]*\))/)
    .map((part) => part.trim())
    .filter((part) => part !== "");

function pick(rows: readonly DemoRow[], { filters, among, empty, sort, max }: Shape): DemoRow[] {
  const found = rows.filter(
    (row) =>
      filters.every(([column, value]) => valueAt(row, column) === value) &&
      among.every(([column, values]) => values.includes(row[column])) &&
      empty.every(([column, wanted]) => ((row[column] ?? null) === null) === wanted),
  );
  if (sort) {
    const { column, ascending } = sort;
    found.sort((a, b) => compare(a[column], b[column]) * (ascending ? 1 : -1));
  }
  return found.slice(0, max);
}

/** Lee también dentro de un campo JSON: `meta->original->>sha256`. */
const valueAt = (row: DemoRow, column: string): unknown =>
  column
    .split(/->>?/)
    .reduce<unknown>((value, key) => (value as DemoRow | null | undefined)?.[key], row);

const compare = (a: unknown, b: unknown): number =>
  typeof a === "number" && typeof b === "number" ? a - b : String(a) < String(b) ? -1 : 1;

/** Reglas de la base al agregar: número de versión único y respuesta solo a un mensaje propio. */
function refusedInsert(
  table: DemoTable,
  values: DemoRow,
  tables: Record<DemoTable, DemoRow[]>,
): string | null {
  if (table === "revision") {
    const taken = tables.revision.some(
      (row) => row.project_id === values.project_id && row.seq === values.seq,
    );
    return taken ? "23505" : null;
  }
  if (table === "proposal") {
    const intent = tables.intent.find((row) => row.id === values.intent_id);
    const own = intent?.created_by === DEMO_USER.id && intent.revision_id === values.revision_id;
    return own ? null : "42501";
  }
  if (table === "supplier_account") {
    Object.assign(values, { user_id: DEMO_USER.id });
    const same = (row: DemoRow, column: string): boolean => row[column] === values[column];
    if (!tables.source_allowlist.some((row) => row.domain === values.site)) return "23503";
    return tables[table].some((row) => same(row, "org_id") && same(row, "site")) ? "23505" : null;
  }
  const unique = ({ catalog_item: "source_key", source_allowlist: "domain" } as const)[
    table as "catalog_item" | "source_allowlist"
  ];
  if (unique !== undefined && tables[table].some((row) => row[unique] === values[unique])) {
    return "23505";
  }
  return null;
}

/** La fecha y la persona las pone la base, y valen las primeras (`private.stamp_project_trash`). */
function stampTrash(row: DemoRow, { trashed_at: asked }: DemoRow): void {
  if (asked === null) Object.assign(row, { trashed_at: null, trashed_by: null });
  else if ((row.trashed_at ?? null) === null) {
    Object.assign(row, { trashed_at: new Date().toISOString(), trashed_by: DEMO_USER.id });
  }
}

/** Se cambian la papelera de un plano, las búsquedas, los sitios del catálogo, los productos sin confirmar y una propuesta pendiente, firmada. */
const canDecide = (table: DemoTable, row: DemoRow, values: DemoRow): boolean =>
  table === "library_search" ||
  table === "supplier_account" ||
  (table === "project" && ["trashed_at", "folder_id"].includes(Object.keys(values).join())) ||
  // El usuario de la demostración es arquitecto: la papelera de proyectos no es suya.
  (table === "folder" && !("trashed_at" in values)) ||
  table === "folder_document" ||
  (table === "source_allowlist" && row.purpose === "catalog") ||
  (table === "catalog_item" && row.status === "draft") ||
  (table === "proposal" && row.status === "pending" && values.decided_by === DEMO_USER.id);

/** Se borra lo aprendido, un plano sin versiones, los sitios del catálogo y los productos sin confirmar. En la base, lo que no se puede no aparece. */
const canRemove = (
  table: DemoTable,
  rows: readonly DemoRow[],
  tables: Record<DemoTable, DemoRow[]>,
): boolean =>
  (table === "project" &&
    !rows.some((row) => tables.revision.some((revision) => revision.project_id === row.id))) ||
  table === "learned_note" ||
  (table === "source_allowlist" && rows.every((row) => row.purpose === "catalog")) ||
  (table === "catalog_item" && rows.every((row) => row.status === "draft"));
