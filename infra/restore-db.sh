#!/bin/bash
# Vuelve los datos de ArquiAgent y Levanta a como estaban en un respaldo comprobado.
#
#   infra/restore-db.sh ~/.local/share/arquiagent/backups/arquiagent-AAAAMMDD-HHMMSS.dump
#
# BORRA lo que se haya hecho después de ese respaldo. Antes de usarlo: cerrar la app y sacar otro
# respaldo con backup-db.sh. Pide la dirección, la contraseña y escribir RESTAURAR.
#
# Todo pasa de una vez: si algo falla o no calza, la base queda como estaba.
# No toca las cuentas (auth) ni los archivos de Storage, y no deshace migraciones.
set -euo pipefail
umask 077
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/db-common.sh"

OURS="'public', 'private', 'levanta'"
file="${1:-}"
case "$file" in
  *.dump) ;;
  *) fail "Diga qué respaldo: infra/restore-db.sh <archivo.dump>. Solo sirven los comprobados, que terminan en .dump." ;;
esac
prints="${file%.dump}.huella"
[ -f "$file" ] || fail "No existe $file"
[ -f "$prints" ] || fail "Falta $prints, que se guarda junto al respaldo: sin él no puedo comprobar el resultado."

prepare
grep -E '^(public|private|levanta)\.' "$prints" >"$work/expected"
"$BIN/pg_restore" --data-only --schema public --schema private --schema levanta \
  -f "$work/all.sql" "$file" || fail "Ese respaldo no se puede leer."
# Los contadores van aparte y al final: PostgreSQL no los devuelve si algo falla.
awk -v counters="$work/counters.sql" -v data="$work/data.sql" '
  BEGIN { printf "" > counters }
  copying { print > data; if ($0 == "\\.") copying = 0; next }
  /^COPY .* FROM stdin;$/ { copying = 1 }
  /^SELECT pg_catalog\.setval\(/ { print > counters; next }
  { print > data }' "$work/all.sql"

ask_address
fingerprint "$OURS" >"$work/now" || fail "No pude leer la base. Revise la dirección y la contraseña."
echo
echo "Hoy en la base (tabla, filas) y lo que quedaría:"
awk -F'|' 'NR == FNR { will[$1] = $2; next }
  !($1 in will) { printf "  %-32s %6d -> se deja igual: es posterior al respaldo\n", $1, $2; next }
  will[$1] != $2 { printf "  %-32s %6d -> %d\n", $1, $2, will[$1] }' "$work/expected" "$work/now"
echo "Lo demás tiene la misma cantidad de filas, aunque su contenido puede haber cambiado."
echo "Servidor: $PGHOST, base: $PGDATABASE"
read -r -p "Se borra lo hecho después del respaldo. Escriba RESTAURAR para seguir: " answer
[ "$answer" = RESTAURAR ] || fail "No cambié nada."

{
  echo "\\set ON_ERROR_STOP on"
  echo "begin;"
  echo "set local lock_timeout = '15s';"
  # Sin esto, los disparadores volverían a escribir historial y contadores al cargar.
  echo "set local session_replication_role = replica;"
  echo "create temp table expected (name text primary key, rows bigint) on commit drop;"
  awk -F'|' '{ printf "insert into pg_temp.expected values ('\''%s'\'', %d);\n", $1, $2 }' "$work/expected"
  cat <<'SQL'
do $$
declare missing text; tables text;
begin
  select string_agg(name, ', ') into missing from pg_temp.expected where to_regclass(name) is null;
  if missing is not null then
    raise exception 'La base no tiene estas tablas del respaldo: %', missing;
  end if;
  select string_agg(to_regclass(name)::text, ', ') into tables from pg_temp.expected;
  -- Sin cascade: si una tabla posterior al respaldo depende de estas, se detiene en vez de vaciarla.
  execute 'truncate ' || tables;
end $$;
SQL
  cat "$work/data.sql"
  cat <<'SQL'
do $$
declare item record; found bigint; orphan bigint;
begin
  for item in select * from pg_temp.expected loop
    execute format('select count(*) from %s', item.name::regclass) into found;
    if found <> item.rows then
      raise exception '% quedó con % filas y debían ser %', item.name, found, item.rows;
    end if;
  end loop;
  -- Las llaves no se revisaron al cargar: se revisan ahora, también contra las cuentas de hoy.
  for item in
    select c.conrelid::regclass as child, c.confrelid::regclass as parent, c.conname,
      string_agg(format('a.%I = b.%I', x.attname, y.attname), ' and ') as same,
      string_agg(format('a.%I is not null', x.attname), ' and ') as filled
    from pg_constraint c
    cross join lateral unnest(c.conkey, c.confkey) as k(child, parent)
    join pg_attribute x on x.attrelid = c.conrelid and x.attnum = k.child
    join pg_attribute y on y.attrelid = c.confrelid and y.attnum = k.parent
    where c.contype = 'f' and c.connamespace::regnamespace::text in ('public', 'private', 'levanta')
    group by c.oid, c.conrelid, c.confrelid, c.conname
  loop
    execute format('select count(*) from %s a where %s and not exists (select 1 from %s b where %s)',
      item.child, item.filled, item.parent, item.same) into orphan;
    if orphan > 0 then
      raise exception '% filas de % apuntan a algo que ya no está en % (%)',
        orphan, item.child, item.parent, item.conname;
    end if;
  end loop;
end $$;
SQL
  cat "$work/counters.sql"
  echo "commit;"
} >"$work/restore.sql"

if ! "$BIN/psql" -wXq -f "$work/restore.sql" >"$work/restore.log" 2>&1; then
  grep -i 'error' "$work/restore.log" | head -5 >&2 || true
  fail "No se pudo restaurar. La base quedó como estaba."
fi
echo "LISTO: datos restaurados desde $(basename "$file")."
if ! fingerprint "$OURS" >"$work/after" 2>/dev/null; then
  echo "Los datos ya cambiaron, pero se cortó la conexión y no pude leerlos otra vez para compararlos."
  exit 0
fi
if grep -vxFf "$work/after" "$work/expected" >"$work/differ"; then
  echo "Estas tablas tienen las mismas filas, pero su forma cambió desde el respaldo:"
  cut -d'|' -f1 "$work/differ" | sed 's/^/  /'
fi
