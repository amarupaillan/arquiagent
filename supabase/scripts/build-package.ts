// Junta las migraciones pendientes en archivos para pegar en el SQL Editor de Supabase.
// Uso: node supabase/scripts/build-package.ts   (escribe los `apply` de PACKAGES en supabase/paquete/)
// Cada archivo se niega a correr si la base no está exactamente en la migración anterior a él.
import { readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SUPABASE_DIR } from "./local-db.ts";

export const PACKAGE_DIR = join(SUPABASE_DIR, "paquete");

export interface Package {
  /** La base tiene que estar justo aquí para aplicarlo. */
  after: string;
  /** Última migración que trae. */
  until: string;
  apply: string;
  undo: string;
  /** Por qué puede no estar la base donde corresponde. */
  mismatch: string;
}

/**
 * Se aplican en este orden. El `after` del primero es lo que el proyecto alojado tenía el
 * 2026-12-22. Un paquete ya entregado no cambia: una migración nueva va en otro, al final.
 */
export const PACKAGES: Package[] = [
  {
    after: "20261211233127",
    until: "20261222130000",
    apply: "aplicar.sql",
    undo: "deshacer.sql",
    mismatch: "puede que este paquete ya esté aplicado",
  },
  {
    after: "20261222130000",
    until: "20261222140000",
    apply: "papelera-aplicar.sql",
    undo: "papelera-deshacer.sql",
    mismatch: "falta aplicar antes aplicar.sql, o la papelera ya está aplicada",
  },
  {
    after: "20261222140000",
    until: "20261222160000",
    apply: "cotizacion-aplicar.sql",
    undo: "cotizacion-deshacer.sql",
    mismatch: "falta aplicar antes papelera-aplicar.sql, o la cotización ya está aplicada",
  },
  {
    after: "20261222160000",
    until: "20261222170000",
    apply: "etiquetas-aplicar.sql",
    undo: "etiquetas-deshacer.sql",
    mismatch: "falta aplicar antes cotizacion-aplicar.sql, o las etiquetas ya están aplicadas",
  },
];

/**
 * Lo pendiente de una entrega en un solo archivo. A diferencia de los de arriba, se puede pegar aunque
 * ya esté aplicada una parte, y volver a pegarlo no hace nada.
 */
export interface Stage {
  after: string;
  until: string;
  apply: string;
  undo: string;
  /** Qué hace, en palabras, para quien lo pega. */
  about: string[];
  /** Qué se pega antes, si falta algo. */
  first: string;
}

export const STAGES: Stage[] = [
  {
    after: "20261222140000",
    until: "20261223120000",
    apply: "etapa-0-aplicar.sql",
    undo: "etapa-0-deshacer.sql",
    about: [
      "SOLO AGREGA. Trae tres cambios:",
      "  1. Cotización: una tabla nueva para los precios que se ponen a mano.",
      "  2. Etiquetas de la librería: columnas nuevas. A cada producto guardado le anota de dónde salió, y",
      "     desde ahí los de marca no se pueden modificar.",
      "  3. Planos importados: se acepta guardar también el original en DWFx y SVG.",
    ],
    first: "aplicar.sql y después papelera-aplicar.sql",
  },
  {
    after: "20261223120000",
    until: "20261223150000",
    apply: "proveedores-aplicar.sql",
    undo: "proveedores-deshacer.sql",
    about: [
      "SOLO AGREGA. Una tabla nueva para las cuentas de los portales de proveedores. La clave se guarda",
      "cifrada, y cada persona ve solo la suya. La llave que la abre está en el computador de la app, no aquí.",
    ],
    first: "etapa-0-aplicar.sql",
  },
  {
    after: "20261223150000",
    until: "20261226120000",
    apply: "proyectos-aplicar.sql",
    undo: "proyectos-deshacer.sql",
    about: [
      "SOLO AGREGA. Proyectos: carpetas que juntan planos y guardan los documentos del local. Los planos",
      "de siempre quedan sueltos, como están.",
    ],
    first: "proveedores-aplicar.sql",
  },
];

const COUNTS = `select jsonb_build_object(
    'planos', (select count(*) from public.project),
    'versiones', (select count(*) from public.revision),
    'propuestas', (select count(*) from public.proposal),
    'personas', (select count(*) from public.membership),
    'archivos', (select count(*) from storage.objects)
  )::text`;

/** Comprueba que no se perdió nada ni quedó una tabla abierta, y recién ahí guarda. */
const CLOSING = `do $check$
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

const versionOf = (file: string): string => file.slice(0, 14);
const quoted = (list: string[]): string => list.map((f) => `'${versionOf(f)}'`).join(", ");

/** Las que ya deben estar, y las que trae. */
async function between({ after, until }: { after: string; until: string }) {
  const dir = join(SUPABASE_DIR, "migrations");
  const files = (await readdir(dir)).filter((n) => n.endsWith(".sql")).sort();
  const pending = files.filter((f) => versionOf(f) > after && versionOf(f) <= until);
  return {
    applied: files.filter((f) => versionOf(f) <= after),
    pending: await Promise.all(
      pending.map(async (file) => {
        const sql = (await readFile(join(dir, file), "utf8")).trim();
        if (sql.includes("$arq$")) throw new Error(`${file} usa la marca $arq$`);
        return { file, sql, name: basename(file, ".sql").slice(15) };
      }),
    ),
  };
}

export async function buildPackage({ after, until, mismatch }: Package): Promise<string> {
  const { applied, pending } = await between({ after, until });
  const parts = pending.map(
    ({ file, sql, name }) => `-- ════ ${file} ════
${sql}

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('${versionOf(file)}', '${name}', array[$arq$${sql}$arq$]);
`,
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
    raise exception 'La base no está como se esperaba: ${mismatch}. No se cambió nada.';
  end if;
  perform set_config('arquiagent.before', (${COUNTS}), true);
end
$check$;

${parts.join("\n")}
${CLOSING}`;
}

export async function buildStage({ after, until, about, first }: Stage): Promise<string> {
  const { applied, pending } = await between({ after, until });
  const parts = pending.map(
    ({ file, sql, name }) => `-- ════ ${file} ════
do $arq_run$
declare
  v_sql text := $arq$${sql}$arq$;
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '${versionOf(file)}') then
    return;
  end if;
  execute v_sql;
  insert into supabase_migrations.schema_migrations (version, name, statements)
  values ('${versionOf(file)}', '${name}', array[v_sql]);
end
$arq_run$;
`,
  );
  return `-- Generado por supabase/scripts/build-package.ts. No editar a mano.
--
${about.map((line) => `-- ${line}`).join("\n")}
-- No borra ni cambia planos, versiones, personas ni archivos; al final lo comprueba solo.
--
-- PARA APLICAR: pegar este archivo entero en el SQL Editor de Supabase y tocar Run.
-- Es todo o nada: si algo falla, la base queda exactamente como estaba. Se puede pegar de nuevo: lo que
-- ya está aplicado se salta.

begin;

do $check$
declare
  v_missing text;
  v_other text;
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'Esta base no es la de ArquiAgent. No se cambió nada.';
  end if;
  select string_agg(needed, ', ' order by needed) into v_missing
  from unnest(array[${quoted(applied)}]) as needed
  where needed not in (select version from supabase_migrations.schema_migrations);
  if v_missing is not null then
    raise exception 'Faltan cambios anteriores (%): se pega primero ${first}. No se cambió nada.', v_missing;
  end if;
  select string_agg(version, ', ' order by version) into v_other
  from supabase_migrations.schema_migrations
  where version > '${after}' and version not in (${quoted(pending.map((p) => p.file))});
  if v_other is not null then
    raise exception 'La base ya tiene cambios que este archivo no conoce (%). No se cambió nada.', v_other;
  end if;
  perform set_config('arquiagent.before', (${COUNTS}), true);
end
$check$;

${parts.join("\n")}
${CLOSING}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const p of PACKAGES) await writeFile(join(PACKAGE_DIR, p.apply), await buildPackage(p));
  for (const s of STAGES) await writeFile(join(PACKAGE_DIR, s.apply), await buildStage(s));
}
