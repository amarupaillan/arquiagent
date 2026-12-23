# Traspaso: respaldo de la base

Rama `respaldo-base`, desde `main` (`16c03b5`). Sin PR y sin merge. **No se tocó la base real.**

## Hecho

- `infra/backup-db.sh`: saca la copia, la restaura en una base temporal y compara todas las tablas fila por fila, más columnas, reglas de acceso, funciones, disparadores, restricciones, permisos e índices.
- `infra/restore-db.sh` (nuevo): vuelve los datos a un respaldo comprobado, todo de una vez o nada.
- `infra/test-backup.sh` (nuevo): 14 pruebas contra un Supabase falso.

## Por qué fallaba

El error exacto que dio en el Mac no quedó escrito, así que **esa causa no está confirmada**. Con la base falsa se reprodujeron estas, y todas están corregidas:

1. Una tabla que usa algo de una extensión de Supabase no se podía crear, y sus datos se perdían.
2. Alguien usaba la app entre la cuenta y la copia, y los números no calzaban.
3. Una carpeta temporal de ruta muy larga: la base de prueba no encendía.

Además solo comparaba 4 tablas: podía dar por buena una copia sin catálogo o sin levantamientos.

## Falta

- **Que Amaru lo corra en su Mac con la base real.** Si falla, ahora dice qué tabla y por qué: basta con copiar ese mensaje.
- Probarlo con PostgreSQL 17 y el bash del Mac. Aquí se probó con PostgreSQL 16 y Linux.
- Confirmar en un Supabase de verdad que `restore-db.sh` puede apagar los disparadores al cargar (`session_replication_role`). Si no puede, falla sin cambiar nada.
- Los archivos de Storage no se respaldan, solo su lista.
- `servicio-24-7` no se hizo: el iMac ya no está.

Otra sesión revisó el código y encontró 8 fallas. Todas quedaron corregidas, con prueba para las que tocan los datos: la más seria movía los contadores de la base aunque la restauración fallara.

## Cómo probar

```sh
PG_BIN=/opt/homebrew/opt/postgresql@17/bin infra/test-backup.sh   # 14 pruebas, menos de 1 minuto
```
