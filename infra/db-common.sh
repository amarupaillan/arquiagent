#!/bin/bash
# Lo que comparten backup-db.sh y restore-db.sh. No se ejecuta solo. Sirve con el bash 3.2 del Mac.

BIN="${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}"
DIR="${BACKUP_DIR:-$HOME/.local/share/arquiagent/backups}"
work=""
holder=""

fail() {
  echo "$*" >&2
  exit 1
}

finish() {
  # Cierra la conexión que mantiene quieta la foto de la base, la base temporal y sus archivos.
  if [ -n "$holder" ]; then
    kill "$holder" 2>/dev/null || true
    wait "$holder" 2>/dev/null || true
  fi
  if [ -n "$work" ]; then
    [ ! -f "$work/data/postmaster.pid" ] ||
      "$BIN/pg_ctl" -D "$work/data" -m immediate stop >/dev/null 2>&1 || true
    rm -rf "$work"
  fi
}

prepare() {
  for tool in psql pg_dump pg_restore initdb pg_ctl; do
    [ -x "$BIN/$tool" ] || fail "Falta PostgreSQL 17 en $BIN (no está $tool)."
  done
  # Una ruta corta: PostgreSQL no acepta una dirección local de más de 103 letras.
  work="$(mktemp -d /tmp/aabk.XXXXXX)"
  trap finish EXIT
  trap 'exit 130' INT TERM HUP
}

# Pide la dirección y la contraseña, y las deja solo en la memoria de este proceso.
ask_address() {
  local url password
  read -r -p "Dirección del Session pooler: " url
  read -r -s -p "Contraseña de la base: " password
  echo
  [ -n "$password" ] || fail "Falta la contraseña."
  # postgresql://usuario[:clave]@servidor:puerto/base
  if [[ ! "$url" =~ ^postgres(ql)?://([^:@/]+)(:[^@]*)?@([^:/@]+):([0-9]+)/([A-Za-z0-9_]+) ]]; then
    fail "Esa dirección no tiene la forma esperada. Cópiela completa, desde postgresql://"
  fi
  export PGUSER="${BASH_REMATCH[2]}" PGHOST="${BASH_REMATCH[4]}" PGPORT="${BASH_REMATCH[5]}"
  export PGDATABASE="${BASH_REMATCH[6]}" PGPASSWORD="$password" PGCONNECT_TIMEOUT=20
  export PGSSLMODE="${PGSSLMODE:-require}"
}

forget_address() {
  unset PGUSER PGHOST PGPORT PGDATABASE PGPASSWORD PGSSLMODE PGOPTIONS
}

# -w: si falta la clave, falla en vez de pedirla por su cuenta.
query() { "$BIN/psql" -wXAtq -v ON_ERROR_STOP=1 "$@"; }

# Saca `ALTER TABLE ONLY x ALTER COLUMN y SET (pg_attver=N);` y nada más. Es una marca interna de PostgreSQL
# (CVE-2026-6460): cada servidor pone la suya, y uno que no la conoce no crea la tabla. Solo para la
# estructura: nunca pasar los datos por aquí.
without_marks() {
  LC_ALL=C grep -vE "^ALTER TABLE ONLY .+ ALTER COLUMN .+ SET \(pg_attver='?[0-9]+'?\);\$" || true
}

# Un texto igual en cualquier computador para los mismos datos.
SAME_FORMAT="set timezone = 'UTC'; set datestyle = 'ISO, YMD'; set intervalstyle = 'postgres';
set extra_float_digits = 1; set bytea_output = 'hex'; set search_path = '';"

# Una línea por tabla: nombre|filas|huella. La huella cambia si cambia cualquier dato de cualquier fila.
# Uso: fingerprint "'public', 'auth'" ["orden previa"]
fingerprint() {
  query <<SQL
begin isolation level repeatable read, read only;
${2:-}
$SAME_FORMAT
select format(
  'select %L, count(*), coalesce(sum(hashtextextended(t::text collate "C", 0)), 0) from %I.%I t',
  format('%I.%I', n.nspname, c.relname), n.nspname, c.relname)
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind = 'r' and n.nspname in ($1)
  and not exists (select 1 from pg_depend d
    where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
order by format('%I.%I', n.nspname, c.relname) collate "C"
\gexec
commit;
SQL
}

# Cuántas piezas hay en cada esquema: columnas, reglas, permisos, funciones, índices...
# auth y storage los arma Supabase: ahí solo se miran las reglas de acceso.
structure() {
  query <<SQL
begin isolation level repeatable read, read only;
${2:-}
select n.nspname || '|' || k.kind || '|' || (case k.kind
  when 'columnas' then (select count(*) from pg_attribute a join pg_class c on c.oid = a.attrelid
    where c.relnamespace = n.oid and c.relkind in ('r', 'v', 'm') and a.attnum > 0 and not a.attisdropped)
  when 'reglas de acceso' then (select count(*) from pg_policy p join pg_class c on c.oid = p.polrelid
    where c.relnamespace = n.oid)
  when 'tablas protegidas' then (select count(*) from pg_class c
    where c.relnamespace = n.oid and c.relkind = 'r' and c.relrowsecurity)
  when 'permisos' then (select count(*) from pg_class c cross join lateral aclexplode(c.relacl) g
      where c.relnamespace = n.oid and c.relkind in ('r', 'v', 'm', 'S') and g.grantee <> c.relowner
      and g.grantee is distinct from to_regrole('postgres'))
    + (select count(*) from pg_proc p cross join lateral aclexplode(p.proacl) g
      where p.pronamespace = n.oid and g.grantee <> p.proowner
      and g.grantee is distinct from to_regrole('postgres')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e'))
  when 'secuencias' then (select count(*) from pg_class c
    where c.relnamespace = n.oid and c.relkind = 'S')
  when 'disparadores' then (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid
    where c.relnamespace = n.oid and not t.tgisinternal)
  when 'funciones' then (select count(*) from pg_proc p where p.pronamespace = n.oid
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e'))
  when 'restricciones' then (select count(*) from pg_constraint c where c.connamespace = n.oid
    and c.contype in ('c', 'f', 'p', 'u', 'x'))
  when 'índices' then (select count(*) from pg_class c where c.relnamespace = n.oid and c.relkind = 'i')
  end)
from pg_namespace n
cross join unnest(array['columnas', 'reglas de acceso', 'tablas protegidas', 'permisos',
  'secuencias', 'disparadores', 'funciones',
  'restricciones', 'índices']) as k(kind)
where n.nspname in ($1)
  and (n.nspname not in ('auth', 'storage') or k.kind in ('reglas de acceso', 'tablas protegidas'))
order by (n.nspname || '|' || k.kind) collate "C";
commit;
SQL
}

# "3 planos, 12 versiones…" desde una lista de huellas.
summary() {
  awk -F'|' '
    { rows += $2; tables += 1; count[$1] = $2 }
    END {
      printf "%d planos, %d versiones, %d propuestas, %d cuentas (%d filas en %d tablas)\n",
        count["public.project"], count["public.revision"], count["public.proposal"],
        count["auth.users"], rows, tables
    }' "$1"
}
