import { randomUUID } from "node:crypto";

type Row = Record<string, unknown>;
type Table = "project" | "revision" | "intent" | "proposal" | "learned_note";
interface Answer {
  data: unknown;
  error: { code: string } | null;
}

/**
 * Base de mentira en memoria: lo justo de la API de Supabase que usa lib/plans, con las dos reglas
 * de la base que aquí importan. Los permisos de verdad se prueban en supabase/tests.
 */
export class FakeDb {
  readonly tables: Record<Table, Row[]> = {
    project: [],
    revision: [],
    intent: [],
    proposal: [],
    learned_note: [],
  };
  readonly uploads: string[] = [];
  uploadsFail = false;
  /** Terminaciones que el almacenamiento rechaza por su tipo. */
  refusedTypes: string[] = [];
  updatesFail = false;
  private clock = Date.parse("2026-12-11T20:00:00Z");

  /** Cliente con la sesión de una persona. */
  as(userId: string) {
    return {
      from: (table: Table) => new Query(this, table, userId),
      auth: {
        getSession: async () => ({
          data: { session: { access_token: userId, expires_at: Date.now() / 1000 + 3600 } },
        }),
      },
      storage: {
        from: () => ({
          upload: async (path: string) => {
            if (this.uploadsFail) return { error: { message: "sin espacio" } };
            if (this.refusedTypes.some((end) => path.endsWith(end))) {
              return { error: { message: "mime type model/x is not supported" } };
            }
            this.uploads.push(path);
            return { error: null };
          },
          download: async () => ({ data: new Blob(["foto"]), error: null }),
        }),
      },
    };
  }

  insert(table: Table, userId: string, values: Row): Answer {
    // `revision` es única por plano y número; una respuesta solo la guarda quien mandó el mensaje.
    if (
      table === "revision" &&
      this.tables.revision.some(
        (row) => row.project_id === values.project_id && row.seq === values.seq,
      )
    ) {
      return { data: null, error: { code: "23505" } };
    }
    if (table === "proposal") {
      const intent = this.tables.intent.find((row) => row.id === values.intent_id);
      if (intent?.created_by !== userId || intent.revision_id !== values.revision_id) {
        return { data: null, error: { code: "42501" } };
      }
    }
    this.clock += 1000;
    const row: Row = {
      id: randomUUID(),
      created_at: new Date(this.clock).toISOString(),
      ...(table === "proposal" ? { status: "pending", resulting_revision_id: null } : {}),
      ...structuredClone(values),
    };
    this.tables[table].push(row);
    return { data: [row], error: null };
  }
}

class Query implements PromiseLike<Answer> {
  private readonly filters: Array<[string, unknown]> = [];
  private readonly among: Array<[string, readonly unknown[]]> = [];
  private sort: { column: string; ascending: boolean } | null = null;
  private max = Infinity;
  private one = false;
  private write: { kind: "insert" | "update"; values: Row } | null = null;

  constructor(
    private readonly db: FakeDb,
    private readonly table: Table,
    private readonly userId: string,
  ) {}

  select(): this {
    return this;
  }
  insert(values: Row): this {
    this.write = { kind: "insert", values };
    return this;
  }
  update(values: Row): this {
    this.write = { kind: "update", values };
    return this;
  }
  eq(column: string, value: unknown): this {
    this.filters.push([column, value]);
    return this;
  }
  in(column: string, values: readonly unknown[]): this {
    this.among.push([column, values]);
    return this;
  }
  order(column: string, { ascending }: { ascending: boolean }): this {
    this.sort = { column, ascending };
    return this;
  }
  limit(max: number): this {
    this.max = max;
    return this;
  }
  single(): this {
    this.one = true;
    return this;
  }
  maybeSingle(): this {
    return this.single();
  }

  then<A = Answer, B = never>(
    resolve?: ((value: Answer) => A | PromiseLike<A>) | null,
    reject?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): Promise<A | B> {
    return Promise.resolve()
      .then(() => this.run())
      .then(resolve, reject);
  }

  private run(): Answer {
    if (this.write?.kind === "insert") {
      return this.shape(this.db.insert(this.table, this.userId, this.write.values));
    }
    const matches = this.db.tables[this.table].filter(
      (row) =>
        this.filters.every(([column, value]) => row[column] === value) &&
        this.among.every(([column, values]) => values.includes(row[column])),
    );
    if (this.write) {
      if (this.db.updatesFail) return { data: null, error: { code: "08006" } };
      for (const row of matches) {
        if (this.table !== "proposal") Object.assign(row, this.write.values);
        // Una propuesta decidida no cambia más, y queda firmada por quien la decide.
        else if (row.status !== "pending" || this.write.values.decided_by !== this.userId) {
          return { data: null, error: { code: "42501" } };
        } else Object.assign(row, this.write.values);
      }
    }
    const { sort } = this;
    if (sort) {
      const sign = sort.ascending ? 1 : -1;
      matches.sort((a, b) => (String(a[sort.column]) < String(b[sort.column]) ? -sign : sign));
    }
    return this.shape({ data: matches.slice(0, this.max), error: null });
  }

  private shape({ data, error }: Answer): Answer {
    const copy = structuredClone(data);
    return { data: this.one && Array.isArray(copy) ? (copy[0] ?? null) : copy, error };
  }
}
