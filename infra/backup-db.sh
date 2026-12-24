#!/bin/bash
# Copia completa de la base real en este Mac. Solo lee: no cambia nada en Supabase.
#
#   infra/backup-db.sh
#
# Pide dos cosas, y no guarda ni muestra ninguna:
#   1. La dirección "Session pooler" (Supabase, botón Connect, Connection string). Puede traer [YOUR-PASSWORD].
#   2. La contraseña de la base (no se ve al escribirla).
#
# Después restaura la copia en una base temporal de este Mac y compara todas las tablas, fila por fila:
# una copia que no se puede abrir no sirve. Solo entonces queda con el nombre definitivo, .dump.
# No incluye los archivos de Storage (fotos de croquis), solo su lista.
set -euo pipefail
umask 077
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/db-common.sh"

SCHEMAS=(public private levanta auth storage supabase_migrations)
ALL="'public', 'private', 'levanta', 'auth', 'storage', 'supabase_migrations'"

prepare
ask_address

mkdir -p "$DIR"
name="arquiagent-$(date +%Y%m%d-%H%M%S)"
partial="$DIR/$name.parcial"
trap 'rm -f "$partial"; finish' EXIT

# Una foto fija: aunque alguien use la app mientras tanto, lo contado y lo copiado son lo mismo.
mkfifo "$work/orders"
"$BIN/psql" -wXAtq -v ON_ERROR_STOP=1 <"$work/orders" >"$work/snapshot" 2>"$work/connect.log" &
holder=$!
exec 3>"$work/orders"
echo "set idle_in_transaction_session_timeout = 0;
begin isolation level repeatable read, read only;
select pg_export_snapshot();" >&3
waited=0
while [ ! -s "$work/snapshot" ]; do
  if ! kill -0 "$holder" 2>/dev/null || [ "$waited" -ge 60 ]; then
    cat "$work/connect.log" >&2
    fail "No pude conectarme a la base. Revise la dirección y la contraseña."
  fi
  sleep 0.5
  waited=$((waited + 1))
done
snapshot="$(head -1 "$work/snapshot")"
use="set transaction snapshot '$snapshot';"

fingerprint "$ALL" "$use" >"$work/original" ||
  fail "No pude leer todas las tablas de la base. No quedó respaldo."
structure "$ALL" "$use" >"$work/original.piezas"
[ -s "$work/original" ] || fail "No encontré tablas en esa base. ¿Es la dirección correcta?"
query -c "select quote_ident(rolname) from pg_roles where rolname !~ '^pg_'" >"$work/roles"
query -c "select quote_ident(e.extname) || '|' || quote_ident(n.nspname) from pg_extension e
  join pg_namespace n on n.oid = e.extnamespace where e.extname <> 'plpgsql'" >"$work/extensions"
echo "En la base real: $(summary "$work/original"). Copiando..."

args=()
for schema in "${SCHEMAS[@]}"; do args+=(--schema "$schema"); done
"$BIN/pg_dump" -w --format=custom --snapshot "$snapshot" --file "$partial" "${args[@]}" ||
  fail "La copia se cortó y la boté. No quedó respaldo: vuelva a intentarlo."
exec 3>&-
wait "$holder" 2>/dev/null || true
holder=""

# Desde aquí todo es local. Si algo falla, la copia queda guardada con otro nombre y no como buena.
forget_address
unproven="$DIR/$name.sin-comprobar"
keep_aside() {
  [ -f "$partial" ] || return 0
  mv "$partial" "$unproven"
  # Con las huellas de la base real y los mensajes, la copia se puede comprobar después.
  cp "$work/original" "$unproven.huella"
  cp "$work/original.piezas" "$unproven.piezas"
  cat "$work/start.log" "$work/restore.log" "$work/diff" >"$unproven.log" 2>/dev/null || true
  echo "NO es un respaldo comprobado: no publique. La copia quedó en $unproven, con sus huellas y el detalle (.log) al lado" >&2
}
trap 'keep_aside; finish' EXIT
not_proven() {
  echo "$1" >&2
  exit 1
}
export LC_ALL=C
# Que entienda la ñ y las tildes como la base real: hay reglas y columnas que dependen de eso.
letters=(--lc-ctype=C.UTF-8)
if grep -q builtin-locale <<<"$("$BIN/initdb" --help)"; then
  letters=(--locale-provider=builtin --builtin-locale=C.UTF-8)
fi
{
  "$BIN/initdb" -D "$work/data" -U postgres --auth=trust --encoding=UTF8 --locale=C "${letters[@]}" &&
    "$BIN/pg_ctl" -D "$work/data" -w -l "$work/server.log" \
      -o "-c listen_addresses='' -c fsync=off -k '$work'" start
} >"$work/start.log" 2>&1 || {
  tail -5 "$work/start.log" "$work/server.log" >&2 2>/dev/null || true
  not_proven "No pude encender la base temporal de este Mac."
}
export PGHOST="$work" PGUSER=postgres PGDATABASE=copia
query -d postgres -c "create database copia"

# Lo que Supabase trae puesto y la copia necesita para abrirse: roles y extensiones.
while read -r role; do
  [ "$role" = postgres ] || query -c "create role $role"
done <"$work/roles"
query -c "drop schema public"
while IFS='|' read -r extension schema; do
  query -c "create schema if not exists $schema" -c "create extension if not exists $extension schema $schema" \
    2>>"$work/extensions.log" || echo "$extension" >>"$work/missing"
done <"$work/extensions"
# Las tablas pasan como texto, para sacar una marca interna que Supabase anota en cada columna y que un
# PostgreSQL anterior al suyo rechaza, junto con la tabla entera. Los datos y lo demás van directo.
# Un error no detiene nada aquí: lo que decide es la comparación de abajo.
{
  "$BIN/pg_restore" --no-owner --section=pre-data -f - "$partial" | without_marks |
    "$BIN/psql" -wXq -d copia -f - || true
  "$BIN/pg_restore" -d copia --no-owner --section=data "$partial" || true
  "$BIN/pg_restore" -d copia --no-owner --section=post-data "$partial" || true
} >"$work/restore.log" 2>&1
fingerprint "$ALL" >"$work/restored" 2>>"$work/restore.log" || true
structure "$ALL" >"$work/restored.piezas" 2>>"$work/restore.log" || true

if ! diff "$work/original" "$work/restored" >"$work/diff" ||
  ! diff "$work/original.piezas" "$work/restored.piezas" >>"$work/diff"; then
  echo "La copia no quedó igual. Lo que cambia (< base real, > copia restaurada):" >&2
  grep '^[<>]' "$work/diff" | head -20 >&2 || true
  if [ -s "$work/missing" ]; then
    echo "Extensiones que este Mac no tiene: $(tr '\n' ' ' <"$work/missing")" >&2
  fi
  # En orden: el primero suele ser la causa, y los demás, su consecuencia.
  echo "Mensajes de PostgreSQL:" >&2
  grep -E 'error:|ERROR:' "$work/restore.log" | grep -v 'already exists' | sed 's/^.*ERROR: */  /' |
    awk '!seen[$0]++' | head -8 >&2 || true
  not_proven "La restauración de prueba falló."
fi

cp "$work/original" "$DIR/$name.huella"
mv "$partial" "$DIR/$name.dump"
echo "LISTO: copia restaurada y comparada, $(summary "$work/restored")."
echo "$DIR/$name.dump"
