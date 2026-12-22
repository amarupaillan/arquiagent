// Junta las migraciones pendientes en un solo archivo para pegar en el SQL Editor de Supabase.
// Uso: node supabase/scripts/build-package.ts   (escribe supabase/paquete/aplicar.sql)
// El archivo se niega a correr si la base no está exactamente en la última migración aplicada.
import { readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SUPABASE_DIR } from "./local-db.ts";

/** Lo último aplicado en el proyecto alojado. */
export const LAST_APPLIED = "20261211233127";
export const PACKAGE_DIR = join(SUPABASE_DIR, "paquete");

const COUNTS = `select jsonb_build_object(
    'planos', (select count(*) from public.project),
    'versiones', (select count(*) from public.revision),
    'propuestas', (select count(*) from public.proposal),
    'personas', (select count(*) from public.membership),
    'archivos', (select count(*) from storage.objects)
  )::text`;

export async function buildPackage(): Promise<string> {
  const dir = join(SUPABASE_DIR, "migrations");
  const files = (await readdir(dir)).filter((n) => n.endsWith(".sql")).sort();
  const versionOf = (file: string): string => file.slice(0, 14);
  const quoted = (list: string[]): string => list.map((f) => `'${versionOf(f)}'`).join(", ");
  const applied = files.filter((f) => versionOf(f) <= LAST_APPLIED);
  const pending = files.filter((f) => versionOf(f) > LAST_APPLIED);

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
  if to_regclass('supabase_migrations.schema_migrations') is null
     or (select array_agg(version order by version) from supabase_migrations.schema_migrations)
        is distinct from array[${quoted(applied)}] then
    raise exception 'La base no está como se esperaba: puede que este paquete ya esté aplicado. No se cambió nada.';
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
  await writeFile(join(PACKAGE_DIR, "aplicar.sql"), await buildPackage());
}
