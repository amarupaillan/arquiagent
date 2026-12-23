// Junta las migraciones pendientes en archivos para pegar en el SQL Editor de Supabase.
// Uso: node supabase/scripts/build-package.ts   (escribe los `apply` de PACKAGES en supabase/paquete/)
// Cada archivo se niega a correr si la base no está exactamente en la migración anterior a él.
import { readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SUPABASE_DIR } from "./local-db.ts";

export const PACKAGE_DIR = join(SUPABASE_DIR, "paquete");

export interface Package {
  /** Las migraciones que trae, por nombre y en orden. La base tiene que tener justo las anteriores. */
  files: string[];
  apply: string;
  undo: string;
  /** Por qué puede no estar la base donde corresponde. */
  mismatch: string;
  /** Versión reservada para otra parte: si su archivo ya existe, va antes y se pide por su nombre. */
  reserved?: string;
}

/**
 * Se aplican en este orden. Lo anterior al primero es lo que el proyecto alojado tenía el 2026-12-22. Un paquete ya entregado no cambia: una migración nueva va en otro, al final.
 */
export const PACKAGES: Package[] = [
  {
    files: [
      "20261222100000_levanta_schema.sql",
      "20261222100100_levanta_plan_link.sql",
      "20261222100200_levanta_storage.sql",
      "20261222110000_library.sql",
      "20261222120000_library_fixes.sql",
      "20261222130000_correction.sql",
    ],
    apply: "aplicar.sql",
    undo: "deshacer.sql",
    mismatch: "puede que este paquete ya esté aplicado",
  },
  {
    files: ["20261222140000_project_trash.sql"],
    apply: "papelera-aplicar.sql",
    undo: "papelera-deshacer.sql",
    mismatch: "falta aplicar antes aplicar.sql, o la papelera ya está aplicada",
  },
  {
    files: ["20261222160000_levanta_scan.sql"],
    reserved: "20261222150000", // cuentas
    apply: "escaneo-aplicar.sql",
    undo: "escaneo-deshacer.sql",
    mismatch:
      "falta aplicar antes papelera-aplicar.sql, los escaneos ya están aplicados, o la base tiene una migración que este archivo no conoce y hay que generarlo de nuevo",
  },
];

const COUNTS = `select jsonb_build_object(
    'planos', (select count(*) from public.project),
    'versiones', (select count(*) from public.revision),
    'propuestas', (select count(*) from public.proposal),
    'personas', (select count(*) from public.membership),
    'archivos', (select count(*) from storage.objects)
  )::text`;

export async function buildPackage(
  { files: pending, mismatch, reserved }: Package,
  dir = join(SUPABASE_DIR, "migrations"),
): Promise<string> {
  const files = (await readdir(dir)).filter((n) => n.endsWith(".sql")).sort();
  const versionOf = (file: string): string => file.slice(0, 14);
  const quoted = (list: string[]): string => list.map((f) => `'${versionOf(f)}'`).join(", ");
  const applied = files.filter((f) => f < pending[0]!);
  const first = reserved && applied.find((f) => versionOf(f) === reserved);
  const askFirst = first
    ? `  if not exists (select 1 from supabase_migrations.schema_migrations where version = '${reserved}') then
    raise exception 'Falta aplicar antes ${first}. No se cambió nada.';
  end if;
`
    : "";

  const parts = await Promise.all(
    pending.map(async (file) => {
      const sql = (await readFile(join(dir, file), "utf8")).trim();
      if (sql.includes("$arq$")) throw new Error(`${file} usa la marca $arq$`);
      const name = basename(file, ".sql").slice(15);
      return `-- ════ ${file} ════
${sql}

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('${versionOf(file)}', '${name}', array[$arq$${sql}$arq$]);
`;
    }),
  );

  return `-- Generado por supabase/scripts/build-package.ts. No editar a mano.
--
-- PARA APLICAR: pegar este archivo entero en el SQL Editor de Supabase y tocar Run, una vez.
-- Es todo o nada: si algo falla, la base queda exactamente como estaba.
-- No borra ni cambia planos, versiones, personas ni archivos; al final lo comprueba solo.

begin;

do $check$
begin
${askFirst}  if to_regclass('supabase_migrations.schema_migrations') is null
     or (select array_agg(version order by version) from supabase_migrations.schema_migrations)
        is distinct from array[${quoted(applied)}] then
    raise exception 'La base no está como se esperaba: ${mismatch}. No se cambió nada.';
  end if;
  perform set_config('arquiagent.before', (${COUNTS}), true);
end
$check$;

${parts.join("\n")}
do $check$
declare
  v_open text;
begin
  if (${COUNTS}) <> current_setting('arquiagent.before') then
    raise exception 'Cambió la cantidad de planos, personas o archivos. No se guardó nada: vuelve a intentarlo.';
  end if;
  select string_agg(oid::regclass::text, ', ') into v_open
  from pg_catalog.pg_class
  where relkind = 'r' and not relrowsecurity
    and relnamespace::regnamespace::text in ('public', 'private', 'levanta');
  if v_open is not null then
    raise exception 'Quedaron tablas sin protección: %. No se guardó nada.', v_open;
  end if;
end
$check$;

commit;

select 'LISTO: ' || count(*) || ' migraciones aplicadas' as resultado
from supabase_migrations.schema_migrations;
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const p of PACKAGES) await writeFile(join(PACKAGE_DIR, p.apply), await buildPackage(p));
}
