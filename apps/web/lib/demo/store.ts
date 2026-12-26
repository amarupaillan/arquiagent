import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";

import { demoMode } from "./flag.ts";

export type DemoRow = Record<string, unknown>;

export const DEMO_USER = {
  id: "de300000-0000-4000-8000-000000000001",
  email: "prueba-arquitecto@arquiagent.invalid",
} as const;
export const DEMO_ORG = {
  id: "de300000-0000-4000-8000-000000000002",
  name: "Pruebas de la app",
} as const;

/** Columnas de cada tabla con su valor por defecto: solo las que usa la app simple. */
const DEFAULTS = {
  org: { name: "" },
  membership: { org_id: null, user_id: null, role: "viewer", display_name: null },
  project: {
    org_id: null,
    name: "",
    created_by: null,
    client_name: null,
    address: null,
    phase: "plano",
    settings: {},
    trashed_at: null,
    trashed_by: null,
    folder_id: null,
  },
  folder: {
    org_id: null,
    name: "",
    about: null,
    location: null,
    kind: "kitchen",
    created_by: null,
    trashed_at: null,
    trashed_by: null,
  },
  folder_document: {
    org_id: null,
    folder_id: null,
    class: "photo",
    name: "",
    storage_path: "",
    sha256: "",
    size_bytes: 0,
    created_by: null,
    removed_at: null,
  },
  revision: {
    org_id: null,
    project_id: null,
    kind: "plan",
    seq: 1,
    parent_id: null,
    based_on: {},
    doc: {},
    ops: [],
    status: "draft",
    created_by: null,
  },
  intent: {
    org_id: null,
    project_id: null,
    revision_id: null,
    surface: "plan",
    transcript: null,
    snapshot_path: null,
    selected_entity_ids: [],
    created_by: null,
  },
  proposal: {
    org_id: null,
    project_id: null,
    revision_id: null,
    intent_id: null,
    source: "",
    ops: [],
    question: null,
    reading: null,
    details: {},
    status: "pending",
    resulting_revision_id: null,
    model: null,
    latency_ms: null,
    decided_by: null,
    decided_at: null,
  },
  learned_note: { org_id: null, text: "", created_by: null },
  asset: {
    org_id: null,
    kind: "",
    name: "",
    source_url: null,
    license: "",
    license_url: null,
    attribution: null,
    storage_path: "",
    sha256: "",
    meta: {},
    provisional: false,
  },
  catalog_item: {
    org_id: null,
    category: "",
    name: null,
    brand: null,
    model: null,
    family: "equipment",
    mount: null,
    dims_mm: null,
    dims_source: null,
    requirements: [],
    price: null,
    model_asset_id: null,
    photo_asset_id: null,
    datasheet_asset_id: null,
    source_url: null,
    source_key: null,
    status: "draft",
    confirmed_by: null,
    created_by: null,
    // null: la pone `tagFor`, con la misma regla de la base.
    tag: null,
    component: null,
    build: null,
  },
  source_allowlist: { org_id: null, domain: "", purpose: null, name: null },
  library_search: { org_id: null, query: "", candidates: [], created_by: null },
  supplier_account: {
    org_id: null,
    user_id: null,
    site: "",
    login: null,
    catalog: null,
    secret: null,
    state: "new",
    saved_at: null,
    used_at: null,
    terms_at: null,
    permission: null,
  },
  quote_line: {
    org_id: null,
    project_id: null,
    line_key: "",
    unit_price: null,
    line_group: null,
    updated_by: null,
    updated_at: null,
  },
} satisfies Record<string, DemoRow>;

export type DemoTable = keyof typeof DEFAULTS;
export type DemoTables = Record<DemoTable, DemoRow[]>;

export const isDemoTable = (name: string): name is DemoTable => Object.hasOwn(DEFAULTS, name);

export const isDemoColumn = (table: DemoTable, column: string): boolean =>
  column === "id" || column === "created_at" || Object.hasOwn(DEFAULTS[table], column);

/** Tablas en un archivo JSON y fotos en una carpeta. Se lee en cada consulta: sirve al reiniciar. */
export interface DemoStore {
  read(): DemoTables;
  /** Lee, cambia y guarda de una vez. Es síncrono: en un proceso no se cruzan dos cambios. */
  change<T>(edit: (tables: DemoTables) => T): T;
  /** Ruta en disco de un archivo guardado. null: se sale de la carpeta. */
  fileFor(bucket: string, path: string): string | null;
}

export function demoStore(): DemoStore {
  if (!demoMode()) throw new Error("La demostración está apagada (falta ARQUIAGENT_DEMO=1).");
  const root = resolve(process.env.ARQUIAGENT_DEMO_DIR || ".demo");
  const file = join(root, "db.json");
  const read = (): DemoTables => {
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return blankTables();
      throw error;
    }
    return { ...blankTables(), ...(JSON.parse(text) as Partial<DemoTables>) };
  };
  return {
    read,
    change(edit) {
      const tables = read();
      const result = edit(tables);
      mkdirSync(root, { recursive: true });
      // Se escribe al lado y se cambia de nombre: si algo se corta, queda el archivo anterior.
      const draft = `${file}.${process.pid}.tmp`;
      writeFileSync(draft, JSON.stringify(tables, null, 1));
      renameSync(draft, file);
      return result;
    },
    fileFor(bucket, path) {
      const folder = join(root, "storage", bucket);
      const target = resolve(folder, path);
      return target.startsWith(folder + sep) ? target : null;
    },
  };
}

export function writeDemoFile(path: string, bytes: Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true });
  // `wx`: igual que `upsert: false`, no pisa un archivo que ya existe.
  writeFileSync(path, bytes, { flag: "wx" });
}

function blankTables(): DemoTables {
  return {
    org: [demoRow("org", { ...DEMO_ORG }, [])],
    membership: [
      demoRow("membership", { org_id: DEMO_ORG.id, user_id: DEMO_USER.id, role: "architect" }, []),
    ],
    project: [],
    folder: [],
    folder_document: [],
    revision: [],
    intent: [],
    proposal: [],
    learned_note: [],
    asset: [],
    catalog_item: [],
    source_allowlist: [
      demoRow(
        "source_allowlist",
        { org_id: DEMO_ORG.id, domain: "unox.com", purpose: "catalog" },
        [],
      ),
    ],
    library_search: [],
    supplier_account: [],
    quote_line: [],
  };
}

/** Fila completa, con id y hora. Las horas de una tabla nunca se repiten: el orden depende de ellas. */
export function demoRow(table: DemoTable, values: DemoRow, siblings: readonly DemoRow[]): DemoRow {
  const last = Math.max(0, ...siblings.map((row) => Date.parse(String(row.created_at))));
  return structuredClone({
    id: randomUUID(),
    created_at: new Date(Math.max(Date.now(), last + 1)).toISOString(),
    ...DEFAULTS[table],
    ...values,
  });
}
