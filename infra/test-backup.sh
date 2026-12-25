#!/bin/bash
# Prueba backup-db.sh y restore-db.sh contra un Supabase falso, en este computador. No se conecta a nada
# de afuera y no lee claves.
#
#   PG_BIN=/opt/homebrew/opt/postgresql@17/bin infra/test-backup.sh
#
# PostgreSQL no arranca como root: en ese caso, correrlo con `runuser -u postgres --`.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(dirname "$HERE")"
export PG_BIN="${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}"
export LC_ALL=C PGSSLMODE=disable
PORT="${TEST_PORT:-5641}"
SECRET=clave-solo-de-prueba
top="$(mktemp -d /tmp/aabt.XXXXXX)"
export BACKUP_DIR="$top/backups"
# shellcheck disable=SC2329 # la llama el trap
stop() {
  "$PG_BIN/pg_ctl" -D "$top/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$top"
}
trap stop EXIT

printf '%s' "$SECRET" >"$top/pw"
"$PG_BIN/initdb" -D "$top/data" -U supabase_admin --pwfile="$top/pw" --auth=scram-sha-256 \
  --encoding=UTF8 --locale=C --lc-ctype=C.UTF-8 >/dev/null
"$PG_BIN/pg_ctl" -D "$top/data" -w -l "$top/log" \
  -o "-p $PORT -c listen_addresses=127.0.0.1 -c fsync=off -k '$top'" start >/dev/null
as() {
  local user="$1"
  shift
  PGPASSWORD="$SECRET" "$PG_BIN/psql" -h 127.0.0.1 -p "$PORT" -U "$user" -d postgres \
    -XAtq -v ON_ERROR_STOP=1 "$@"
}
quiet() { "$@" >/dev/null 2>"$top/err" || { cat "$top/err"; exit 1; }; }

# Como en Supabase: `postgres` es dueño de lo nuestro, pero no es superusuario, y las extensiones viven aparte.
quiet as supabase_admin -c "create role postgres login createrole createdb bypassrls password '$SECRET'" \
  -c "grant set on parameter session_replication_role to postgres" \
  -c "grant create on database postgres to postgres" -c "alter schema public owner to postgres" \
  -c "create schema extensions" -c "grant usage on schema extensions to public" \
  -c "create extension pgcrypto schema extensions" -c "create extension citext schema extensions"
quiet as supabase_admin -f "$REPO/supabase/tests/fixtures/supabase-stub.sql"
quiet as supabase_admin -c "alter schema auth owner to postgres" -c "alter schema storage owner to postgres" \
  -c "alter table auth.users owner to postgres" -c "alter table storage.buckets owner to postgres" \
  -c "alter table storage.objects owner to postgres"
for file in "$REPO"/supabase/migrations/*.sql "$REPO/supabase/seed.sql"; do quiet as postgres -f "$file"; done
ORG=00000000-0000-4000-8000-000000000001
PROJECT=00000000-0000-4000-8000-000000000101
PERSON=00000000-0000-4000-8000-0000000000aa
quiet as postgres -c "create schema supabase_migrations" \
  -c "create table supabase_migrations.schema_migrations (version text primary key)" \
  -c "insert into supabase_migrations.schema_migrations values ('20261222140000')" \
  -c "insert into auth.users (id, email) values ('$PERSON', 'ana@prueba.invalid')" \
  -c "insert into public.membership (org_id, user_id, role) values ('$ORG', '$PERSON', 'admin')" \
  -c "insert into public.revision (org_id, project_id, kind, seq, doc, created_by)
      select '$ORG', '$PROJECT', 'plan', n, jsonb_build_object('walls', '[]'::jsonb, 'nota', 'ñandú ' || n), '$PERSON'
      from generate_series(1, 40) n" \
  -c "create table levanta.\"Pieza Rara\" (id bigint generated always as identity, n text check (n ~ '^\\w+\$'), low text generated always as (lower(n)) stored)" \
  -c "insert into levanta.\"Pieza Rara\" (n) values ('ÑANDÚ'), ('ñandú')" \
  -c "alter table public.project add column probe extensions.citext default 'Ñ'" \
  -c "alter table public.org alter column id set default extensions.gen_random_uuid()"
count=0
ok() { count=$((count + 1)); echo "bien: $*"; }
bad() { echo "MAL: $*"; sed 's/^/    /' "$top/out"; exit 1; }
address() { printf 'postgresql://postgres:[YOUR-PASSWORD]@127.0.0.1:%s/postgres\n%s\n' "$PORT" "${1:-$SECRET}"; }
backup() { address "${1:-}" | bash "$HERE/backup-db.sh" >"$top/out" 2>&1; }
restore() { { address; echo "$2"; } | bash "$HERE/restore-db.sh" "$1" >"$top/out" 2>&1; }
only() { find "$BACKUP_DIR" -name "$1" 2>/dev/null; }
counters() { as postgres -c "select schemaname, sequencename, last_value from pg_sequences order by 1, 2"; }
prints() { ( . "$HERE/db-common.sh"; export PGHOST=127.0.0.1 PGPORT="$PORT" PGUSER=postgres PGDATABASE=postgres PGPASSWORD="$SECRET"; fingerprint "'public', 'private', 'levanta'" ); }
# Un pg_dump que se porta mal, con lo demás igual.
fake_dump() {
  rm -rf "$top/bin" && mkdir "$top/bin"
  ln -s "$PG_BIN"/* "$top/bin/" && rm "$top/bin/pg_dump"
  printf '#!/bin/bash\nout=""; prev=""\nfor a in "$@"; do [ "$prev" = --file ] && out="$a"; prev="$a"; done\n%s\n' "$1" >"$top/bin/pg_dump"
  chmod +x "$top/bin/pg_dump"
}
# Un pg_restore que cambia el texto que entrega, con lo demás igual.
fake_restore() {
  rm -rf "$top/bin" && mkdir "$top/bin"
  ln -s "$PG_BIN"/* "$top/bin/" && rm "$top/bin/pg_restore"
  printf '#!/bin/bash\nset -o pipefail\ncase " $* " in\n  *" -f - "*) "%s" "$@" | %s ;;\n  *) exec "%s" "$@" ;;\nesac\n' \
    "$PG_BIN/pg_restore" "$1" "$PG_BIN/pg_restore" >"$top/bin/pg_restore"
  chmod +x "$top/bin/pg_restore"
}

# 1. Con alguien usando la app, y con una carpeta temporal de ruta larga.
long="$top/$(printf 'x%.0s' $(seq 90))"
mkdir "$long"
(while [ ! -e "$top/enough" ]; do as postgres -c "insert into public.org (name) values ('Mientras se copia')"; done) &
writer=$!
TMPDIR="$long" backup || { touch "$top/enough"; bad "no pudo respaldar con la app en uso"; }
touch "$top/enough"
wait "$writer"
good="$(only '*.dump')"
[ -f "$good" ] && [ -z "$(only '*.parcial')" ] || bad "no dejó el respaldo"
grep -q "LISTO" "$top/out" || bad "no dijo que quedó listo"
ok "saca, restaura y compara, con la app en uso"
[ "$(stat -c %a "$good" 2>/dev/null || stat -f %Lp "$good")" = 600 ] || bad "otros pueden leer el respaldo"
if grep -rqF "$SECRET" "$top/out" "$BACKUP_DIR"; then bad "la contraseña quedó escrita"; fi
ok "la contraseña no queda en ninguna parte, y el respaldo solo lo lee su dueño"

# Un Supabase al día anota pg_attver en cada columna (CVE-2026-6460). Un PostgreSQL anterior no conoce esa
# marca: su pg_dump la copia y su servidor la rechaza. Pasó con la base real el 2026-12-23.
old="$PG_BIN"
if grep -q pg_attver "$PG_BIN/postgres"; then
  # Este ya la conoce: se usa una copia a la que se le cambia el nombre de la marca, y queda como el anterior.
  old=""
  if [ "$(uname)" = Linux ]; then
    old="$top/old" && mkdir "$old" && cp -L "$PG_BIN"/* "$old/"
    sed -i 's/pg_attver/pg_attvXX/g' "$old/postgres" "$old/pg_dump"
  fi
else
  quiet as supabase_admin -c "update pg_attribute set attoptions = '{pg_attver=3}' where attnum > 0 and attrelid in
    (select oid from pg_class where relkind = 'r' and relnamespace::regnamespace::text in ('public', 'private', 'levanta', 'auth'))"
fi
if [ -n "$old" ]; then
  PG_BIN="$old" backup || bad "no pudo comprobar una copia con las marcas pg_attver de Supabase"
  marked="$(only '*.dump' | sort | tail -1)"
  marks="$("$PG_BIN/pg_restore" --section=pre-data -f - "$marked" | grep -c '(pg_attver=')"
  [ "$marked" != "$good" ] && [ "$marks" -gt 100 ] || bad "la copia de prueba no trae las marcas pg_attver"
  sql="$("$PG_BIN/pg_restore" --section=pre-data -f - "$marked")"
  ( . "$HERE/db-common.sh"; without_marks <<<"$sql" ) | diff <(echo "$sql") - | grep '^[<>]' >"$top/out" || true
  [ "$(grep -c '^< ALTER TABLE ONLY .*(pg_attver=[0-9]*);$' "$top/out")" = "$(wc -l <"$top/out" | tr -d ' ')" ] &&
    [ "$(wc -l <"$top/out" | tr -d ' ')" = "$marks" ] || bad "sacó algo más que las marcas"
  ok "con un PostgreSQL anterior al de Supabase también se comprueba ($marks marcas pg_attver)"
else
  echo "SALTADA: la copia de un Supabase más nuevo. Este PostgreSQL ya conoce pg_attver; corre en Linux."
fi

# 2. Nada que falle queda como bueno.
before="$(only '*.dump' | wc -l)"
same_good() { [ "$(only '*.dump' | wc -l)" = "$before" ] && [ -z "$(only '*.parcial')" ]; }
real="$PG_BIN"
fake_dump 'echo medio >"$out"; exit 1'
if PG_BIN="$top/bin" backup || ! same_good || [ -n "$(only '*.sin-comprobar')" ]; then bad "una copia cortada quedó guardada"; fi
ok "una copia cortada se bota"
fake_dump "'$real/pg_dump' \"\$@\" && head -c 60000 \"\$out\" >\"\$out.x\" && mv \"\$out.x\" \"\$out\""
if PG_BIN="$top/bin" backup || ! same_good; then bad "un archivo dañado pasó por bueno"; fi
[ -n "$(only '*.sin-comprobar')" ] || bad "no guardó aparte la copia sin comprobar"
aside="$(only '*.sin-comprobar' | head -1)"
grep -q '^public.revision|40|' "$aside.huella" || bad "no guardó las huellas de la copia sin comprobar"
[ -s "$aside.piezas" ] && [ -s "$aside.log" ] || bad "no guardó cómo comprobarla después"
ok "un archivo dañado queda aparte, sin comprobar, con sus huellas y sus mensajes"
fake_dump "'$real/pg_dump' \"\$@\" --exclude-table-data=public.revision"
if PG_BIN="$top/bin" backup || ! same_good; then bad "una tabla vacía pasó por buena"; fi
grep -q "public.revision|40" "$top/out" || bad "no dijo qué tabla falta"
ok "si a una tabla le faltan filas, dice cuál"
# Un parámetro que nadie esperaba: la copia igual se abre, y si algo falta se ve el mensaje.
fake_restore "sed 's/^CREATE TABLE levanta\.survey (/CREATE TABLE levanta.survey (nada tipo_raro,/'"
if PG_BIN="$top/bin" backup || ! same_good; then bad "sin una tabla pasó por buena"; fi
grep -q 'type "tipo_raro" does not exist' "$top/out" || bad "no mostró el mensaje de PostgreSQL"
ok "si una tabla no se puede crear, muestra el mensaje de PostgreSQL"
fake_dump "'$real/pg_dump' \"\$@\" --section=pre-data --section=data"
if PG_BIN="$top/bin" backup || ! same_good; then bad "sin reglas de acceso pasó por buena"; fi
ok "si faltan reglas de acceso o índices, no pasa"
fake_dump "'$real/pg_dump' \"\$@\" --no-privileges"
if PG_BIN="$top/bin" backup || ! same_good; then bad "sin permisos pasó por buena"; fi
grep -q "permisos" "$top/out" || bad "no dijo que faltan permisos"
ok "si faltan permisos, no pasa"
if backup otra-clave || ! same_good; then bad "aceptó una contraseña mala"; fi
grep -q "No pude conectarme" "$top/out" || bad "no explicó la contraseña mala"
if printf 'postgresql://postgres@127.0.0.1:%s/postgres\n\n' "$PORT" | bash "$HERE/backup-db.sh" >"$top/out" 2>&1; then bad "aceptó seguir sin contraseña"; fi
grep -q "Falta la contraseña" "$top/out" || bad "no dijo que falta la contraseña"
ok "con la contraseña mala lo dice y no deja nada"
fake_dump 'echo medio >"$out"; sleep 30'
address >"$top/typed"
# Con su propio grupo de procesos, como en una ventana de Terminal: Ctrl+C les llega a todos.
set -m
PG_BIN="$top/bin" bash "$HERE/backup-db.sh" <"$top/typed" >"$top/out" 2>&1 &
running=$!
set +m
for _ in $(seq 60); do [ -n "$(only '*.parcial')" ] && break; sleep 0.25; done
[ -n "$(only '*.parcial')" ] || bad "no alcanzó a partir"
kill -INT -- "-$running"
if wait "$running" || ! same_good; then bad "al interrumpirla quedó algo"; fi
ok "interrumpida a la mitad, no queda nada"

# 3. Volver atrás.
prints >"$top/after-writes"
grep -E '^(public|private|levanta)\.' "${good%.dump}.huella" >"$top/then"
quiet as postgres -c "insert into public.revision (org_id, project_id, kind, seq, doc) values ('$ORG', '$PROJECT', 'plan', 41, '{}')" \
  -c "update public.project set name = 'Cambiado'" \
  -c "create table public.after_backup (id int primary key)" -c "insert into public.after_backup values (7)"
prints >"$top/changed"
if restore "$good" "no"; then bad "restauró sin confirmar"; fi
prints | diff "$top/changed" - >/dev/null || bad "cambió la base sin confirmar"
ok "sin escribir RESTAURAR no cambia nada"
restore "$good" RESTAURAR || bad "no pudo restaurar"
prints | grep -v '^public.after_backup' | diff "$top/then" - >"$top/out" || bad "no quedó como el respaldo"
[ "$(as postgres -c 'select id from public.after_backup')" = 7 ] || bad "tocó una tabla posterior"
ok "restaura: todas las tablas quedan idénticas y la tabla posterior sigue ahí"
quiet as postgres -c "insert into public.revision (org_id, project_id, kind, seq, doc, created_by) values ('$ORG', '$PROJECT', 'plan', 41, '{}', '$PERSON')"
ok "después de restaurar se puede seguir trabajando"
quiet as supabase_admin -c "set session_replication_role = replica" -c "delete from auth.users" -c "update public.revision set created_by = null" -c "update public.project set name = 'Otro'" -c "insert into levanta.\"Pieza Rara\" (n) select 'x' from generate_series(1, 5)"
prints >"$top/changed"
counters >"$top/counted"
if restore "$good" RESTAURAR; then bad "dejó filas que apuntan a una cuenta que no existe"; fi
prints | diff "$top/changed" - >/dev/null || bad "falló, pero igual cambió la base"
counters | diff "$top/counted" - >/dev/null || bad "falló, pero movió los contadores"
grep -q "La base quedó como estaba" "$top/out" || bad "no explicó que no cambió nada"
ok "si algo no calza, la base queda como estaba"
if restore "$(only '*.sin-comprobar' | head -1)" RESTAURAR; then bad "restauró una copia sin comprobar"; fi
ok "no acepta una copia sin comprobar"
echo "LISTO: $count pruebas."
