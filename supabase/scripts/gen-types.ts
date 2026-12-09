// Genera los tipos de TypeScript del esquema public desde la base migrada (sin Supabase CLI).
// Uso: pnpm --filter @arquiagent/supabase gen:types
// Las pruebas comparan el archivo generado con el commiteado (tests/types.test.ts).
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import prettier from "prettier";
import type pg from "pg";
import { SUPABASE_DIR, startLocalDatabase } from "./local-db.ts";

export const TYPES_PATH = resolve(SUPABASE_DIR, "..", "apps", "web", "lib", "database.types.ts");

const HEADER = `// Generado por supabase/scripts/gen-types.ts desde las migraciones. No editar a mano.
// Regenerar: pnpm --filter @arquiagent/supabase gen:types
`;

const JSON_TYPE = `export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];`;

interface ColumnRow {
  table_name: string;
  column_name: string;
  udt_name: string;
  is_nullable: "YES" | "NO";
  column_default: string | null;
  is_identity: "YES" | "NO";
  table_type: string;
}

interface EnumRow {
  name: string;
  label: string;
}

const SCALARS: Record<string, string> = {
  uuid: "string",
  text: "string",
  varchar: "string",
  bpchar: "string",
  name: "string",
  timestamptz: "string",
  timestamp: "string",
  date: "string",
  bool: "boolean",
  int2: "number",
  int4: "number",
  int8: "number",
  float4: "number",
  float8: "number",
  numeric: "number",
  json: "Json",
  jsonb: "Json",
};

function tsType(udt: string, enums: Set<string>): string {
  if (enums.has(udt)) {
    return `Database["public"]["Enums"]["${udt}"]`;
  }
  if (udt.startsWith("_")) {
    const inner = udt.slice(1);
    if (enums.has(inner)) {
      return `Database["public"]["Enums"]["${inner}"][]`;
    }
    const scalar = SCALARS[inner];
    if (scalar === undefined) {
      throw new Error(`tipo de arreglo no mapeado: ${udt}`);
    }
    return `${scalar}[]`;
  }
  const scalar = SCALARS[udt];
  if (scalar === undefined) {
    throw new Error(`tipo no mapeado: ${udt}. Agregarlo a SCALARS en gen-types.ts`);
  }
  return scalar;
}

function quoteKey(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : JSON.stringify(name);
}

export async function generateDatabaseTypes(client: pg.Client): Promise<string> {
  const columns = (
    await client.query<ColumnRow>(`
      select c.table_name, c.column_name, c.udt_name, c.is_nullable, c.column_default,
             c.is_identity, t.table_type
      from information_schema.columns c
      join information_schema.tables t
        on t.table_schema = c.table_schema and t.table_name = c.table_name
      where c.table_schema = 'public'
      order by c.table_name, c.ordinal_position`)
  ).rows;
  const enumRows = (
    await client.query<EnumRow>(`
      select t.typname as name, e.enumlabel as label
      from pg_type t
      join pg_enum e on e.enumtypid = t.oid
      join pg_namespace n on n.oid = t.typnamespace
      where n.nspname = 'public'
      order by t.typname, e.enumsortorder`)
  ).rows;

  const enums = new Map<string, string[]>();
  for (const row of enumRows) {
    enums.set(row.name, [...(enums.get(row.name) ?? []), row.label]);
  }
  const enumNames = new Set(enums.keys());

  const tables = new Map<string, { type: string; columns: ColumnRow[] }>();
  for (const column of columns) {
    const entry = tables.get(column.table_name) ?? { type: column.table_type, columns: [] };
    entry.columns.push(column);
    tables.set(column.table_name, entry);
  }

  const blocks: string[] = [];
  const tableLines: string[] = [];
  const viewLines: string[] = [];

  for (const [name, entry] of tables) {
    const rowFields = entry.columns.map((c) => {
      const base = tsType(c.udt_name, enumNames);
      const type = c.is_nullable === "YES" ? `${base} | null` : base;
      return `${quoteKey(c.column_name)}: ${type};`;
    });
    const rowBlock = `Row: {\n${rowFields.join("\n")}\n}`;

    if (entry.type === "VIEW") {
      viewLines.push(`${quoteKey(name)}: {\n${rowBlock}\n}`);
      continue;
    }

    const insertFields = entry.columns.map((c) => {
      const base = tsType(c.udt_name, enumNames);
      const optional =
        c.column_default !== null || c.is_identity === "YES" || c.is_nullable === "YES";
      const type = c.is_nullable === "YES" ? `${base} | null` : base;
      return `${quoteKey(c.column_name)}${optional ? "?" : ""}: ${type};`;
    });
    const updateFields = entry.columns.map((c) => {
      const base = tsType(c.udt_name, enumNames);
      const type = c.is_nullable === "YES" ? `${base} | null` : base;
      return `${quoteKey(c.column_name)}?: ${type};`;
    });

    tableLines.push(
      `${quoteKey(name)}: {\n${rowBlock}\nInsert: {\n${insertFields.join("\n")}\n};\nUpdate: {\n${updateFields.join("\n")}\n};\n}`,
    );
  }

  const enumLines = [...enums].map(
    ([name, labels]) => `${quoteKey(name)}: ${labels.map((l) => JSON.stringify(l)).join(" | ")};`,
  );

  blocks.push(HEADER);
  blocks.push(JSON_TYPE);
  blocks.push(`export type Database = {
  public: {
    Tables: {
${tableLines.join("\n")}
    };
    Views: {
${viewLines.join("\n")}
    };
    Enums: {
${enumLines.join("\n")}
    };
  };
};`);

  const raw = blocks.join("\n\n") + "\n";
  const config = JSON.parse(
    await readFile(join(SUPABASE_DIR, "..", ".prettierrc.json"), "utf8"),
  ) as prettier.Options;
  return prettier.format(raw, { ...config, parser: "typescript" });
}

// Ejecución directa: genera contra una base local migrada y escribe el archivo.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { default: pgModule } = await import("pg");
  const db = await startLocalDatabase();
  try {
    const client = new pgModule.Client({ connectionString: db.url });
    await client.connect();
    const text = await generateDatabaseTypes(client);
    await client.end();
    await writeFile(TYPES_PATH, text, "utf8");
    console.log(`tipos escritos en ${TYPES_PATH}`);
  } finally {
    await db.stop();
  }
}
