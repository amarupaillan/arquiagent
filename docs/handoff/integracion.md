# Traspaso: integración

Rama `claude/nifty-sagan-v4eh6o`, desde `integracion-nocturna` (`d2783c5`). Va a `main` por PR.

## Unido

arreglos-main, materiales y pisos, render realista, lápiz, comparar versiones, cortes y elevaciones, normas, importar PDF y CAD, lista de equipos y cotización, edición de piezas por partes, y equipos nuevos con tipos de puerta. También el arreglo del importador para planos reales (`30eb275`).

## Decisiones al unir

- **Material de una pieza.** Lo guardan dos partes: `plan.finishes` (terminaciones) y `component` (edición por partes). Se ve la terminación. Pedir un material por partes saca la terminación que lo taparía, así se ve lo último que se pidió para esa pieza. **Falla conocida:** un muro con material propio no cambia si después se pide lo mismo para todo el recinto o para todos los muros. Se arregla al juntar los dos lugares en uno (rama `material-unico`).
- **Pieza de marca** (`catalog_id`): no se le cambian partes ni material. La única excepción es un 3D subido sin marca, que acepta una terminación entera.
- **Puertas.** Los tipos de hoja (corredera, vaivén, lamas, cámara) también se editan por partes.
- **Rejillas.** Sus niveles se cuentan y se les cambia el material, pero no la superficie: son de varillas.
- **Migración renombrada:** `library_tags` pasó a `20261222170000`, porque chocaba con `quote_line`.

## Migraciones escritas y sin aplicar

Las tres van juntas en `supabase/paquete/etapa-0-aplicar.sql`, que se puede pegar dos veces; se deshacen con `etapa-0-deshacer.sql`. Son `20261222160000_quote_line`, `20261222170000_library_tags`, `20261223120000_sources_dwfx_svg`. Papelera va antes si todavía falta (`supabase/README.md`).

## Los dos planos reales

Leídos con el lector de esta rama. No se subieron por la pantalla.

| Plano, a hoja completa | Escala | Resultado |
|---|---|---|
| Plano A | 1:75, 12 de 15 cotas | 93 muros, 30 puertas, 19 ventanas, 18 pilares, 248 equipos |
| Plano B | 1:75, 52 de 60 cotas | 138 muros, 28 puertas, 37 ventanas, 18 pilares, 206 equipos |

Se dibujó lo leído encima de cada hoja y calza. Lo que el lector todavía no toma está en `docs/handoff/importador-planos-reales.md`.

Los PDF son de clientes y no están en esta rama, sino en `claude/focused-gates-4lw8ev`.

## Falta

- El sí del dueño a D60: el render realista usa Blender. Está apagado: sin `RENDER_ENGINE` no manda nada.
- Los recorridos de Playwright se corren en GitHub: en la nube no hay Docker.
- Probar en el iPad y con la IA real.
