# Traspaso: lista de equipos y cotización conectadas al plano

Rama `lista-equipos-cotizacion`, desde `main` (16c03b5). Sin PR y sin merge. Encargo con criterios: `docs/partes/lista-y-cotizacion.md`.

## Objetivo

Que un cambio de diseño no deje la cotización desactualizada: la lista de equipos y los precios salen siempre de la versión del plano.

## Pedidos de Amaru

Llegaron por mensajes de T3 Code, que los citaban así:

> "lista de equipos y cotización conectadas al plano: si se mueve o cambia un equipo, la lista y el precio se actualizan solos"

- Problema que contó: los cambios de diseño dejaban la cotización desactualizada.
- Separar equipos de marca (a comprar) de componentes propios (a fabricar), con cantidad, modelo, marca, precio o "sin precio" editable, subtotales y total; PDF y Excel; qué cambió desde la versión anterior.
- Extender Entregas en vez de duplicar. Commits en la rama, sin merge a `main`. Migraciones escritas, no aplicadas, y solo aditivas: la base de producción se comparte con Levanta.
- 2026-12-23: seguir el trabajo en Claude Code Cloud, conservando ramas y cambios, sin merges. Subir solo esta rama.

## Hecho

- `/entregas/[id]`: lista, precios editables, IVA, comparación entre versiones, PDF y Excel. Se abre desde cada tarjeta de Entregas y desde "Equipos" en la mesa.
- Cálculo en `apps/web/lib/quote/`; PDF en `services/cad-worker/src/cad_worker/quote_sheet.py`; descarga en `/api/planos/[id]/cotizacion`.
- Migración `20261222160000_quote_line.sql`, con su paquete para aplicar y deshacer en `supabase/paquete/`.
- Pruebas nuevas de cálculo, Excel, guardado, permisos de la base y PDF.

## Falta

- Revisión independiente del cambio (la fábrica en nivel 1 la pide) y corregir lo que encuentre.
- Repetir todas las pruebas juntas después de los últimos retoques. En la última corrida completa, `tests/costs-shared.test.ts` falló en 5 casos: usa la fecha fija 2026-12-22 y el reloj ya estaba en el 23. Esta rama no toca ese archivo ni el código de costos.
- Aplicar la migración, con el sí del dueño: `papelera-aplicar.sql` y después `cotizacion-aplicar.sql`. Sin ella la lista funciona con los precios de la librería, pero no se pueden escribir precios.
- Probar en el iPad y abrir el Excel en Excel de verdad.
- La librería todavía no tiene dónde escribir el precio de un producto: hoy casi todo se pone en cada plano.

## Decisiones tomadas al construir

- La lista no se guarda; solo se guarda lo que escribe una persona, en `quote_line`. No va en `project.settings` porque los agentes leen esa columna (D48).
- El precio sigue al producto, o al nombre con sus medidas. Si una pieza a fabricar cambia de medida queda "sin precio".
- Precios netos; el IVA (19%) se suma al final. Otra moneda se muestra y no se suma.
- Se supone que mesones, lavafondos, campanas, repisas y estanterías que no vienen de la librería se fabrican. Cada línea se puede pasar al otro grupo.
- Lo existente y lo que se retira no se cotiza.

## Cómo probar

```sh
pnpm install --frozen-lockfile && uv sync --frozen --all-packages
cd apps/web && pnpm demo:seed && pnpm demo
```

Abrir `http://127.0.0.1:3461/entregas` y tocar "Equipos y cotización". Poner un precio, cambiar o quitar ese equipo en el plano, aceptar y volver: la lista, el total y "Qué cambió" ya están al día.

Pruebas: `npx vitest run tests/quote` en `apps/web`; `npx vitest run tests/quote-line.test.ts` en `supabase`; `uv run pytest services/cad-worker/tests/test_quote_sheet.py`.
