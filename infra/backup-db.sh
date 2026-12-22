#!/bin/bash
# Copia completa de la base real en este Mac. Solo lee: no cambia nada en Supabase.
#
#   infra/backup-db.sh
#
# Pide dos cosas, y no guarda ni muestra ninguna:
#   1. La dirección "Session pooler" (Supabase, botón Connect, Connection string). Puede traer [YOUR-PASSWORD].
#   2. La contraseña de la base (no se ve al escribirla).
#
# Después restaura la copia en una base temporal de este Mac y cuenta los planos: una copia que no se
# puede abrir no sirve. No incluye los archivos de Storage (fotos de croquis), solo su lista.
set -euo pipefail
umask 077

BIN="${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}"
DIR="${BACKUP_DIR:-$HOME/.local/share/arquiagent/backups}"
SCHEMAS=(public private levanta auth storage supabase_migrations)

[ -x "$BIN/pg_dump" ] || { echo "Falta PostgreSQL 17 en $BIN" >&2; exit 1; }

read -r -p "Dirección del Session pooler: " url
read -r -s -p "Contraseña de la base: " password
echo
# postgresql://usuario[:clave]@servidor:puerto/base
if [[ ! "$url" =~ ^postgres(ql)?://([^:@/]+)(:[^@]*)?@([^:/@]+):([0-9]+)/([A-Za-z0-9_]+) ]]; then
  echo "Esa dirección no tiene la forma esperada. Cópiela completa, desde postgresql://" >&2
  exit 1
fi
export PGUSER="${BASH_REMATCH[2]}" PGHOST="${BASH_REMATCH[4]}" PGPORT="${BASH_REMATCH[5]}"
export PGDATABASE="${BASH_REMATCH[6]}" PGPASSWORD="$password" PGCONNECT_TIMEOUT=20
export PGSSLMODE="${PGSSLMODE:-require}"

COUNTS="select (select count(*) from public.project) || ' planos, '
  || (select count(*) from public.revision) || ' versiones, '
  || (select count(*) from public.proposal) || ' propuestas, '
  || (select count(*) from auth.users) || ' cuentas'"

mkdir -p "$DIR"
file="$DIR/arquiagent-$(date +%Y%m%d-%H%M%S).dump"
work="$(mktemp -d)"
finish() {
  "$BIN/pg_ctl" -D "$work/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap finish EXIT

original="$("$BIN/psql" -XAtc "$COUNTS")"
echo "En la base real: $original. Copiando..."
args=()
for schema in "${SCHEMAS[@]}"; do args+=(--schema "$schema"); done
"$BIN/pg_dump" --format=custom --file "$file.parcial" "${args[@]}"

# Desde aquí todo es local.
unset PGUSER PGHOST PGPORT PGDATABASE PGPASSWORD PGSSLMODE
"$BIN/initdb" -D "$work/data" -U postgres --auth=trust --encoding=UTF8 --locale=C >/dev/null
"$BIN/pg_ctl" -D "$work/data" -w -l "$work/log" \
  -o "-c listen_addresses='' -k '$work'" start >/dev/null
"$BIN/psql" -h "$work" -U postgres -Xq -c "create database copia" >/dev/null
# Los datos bastan para comprobar: roles, permisos y extensiones los pone Supabase.
"$BIN/pg_restore" -h "$work" -U postgres -d copia --no-owner --no-privileges "$file.parcial" \
  >"$work/restore.log" 2>&1 || true
restored="$("$BIN/psql" -h "$work" -U postgres -d copia -XAtc "$COUNTS" 2>/dev/null || true)"
if [ "$restored" != "$original" ]; then
  echo "La copia no quedó igual (restaurado: ${restored:-nada}). No publique. Detalle:" >&2
  grep -i error "$work/restore.log" | head -5 >&2 || true
  exit 1
fi
mv "$file.parcial" "$file"
echo "LISTO: copia restaurada y comparada, $restored."
echo "$file"
