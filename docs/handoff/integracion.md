# Traspaso: integración

Rama `claude/nifty-sagan-v4eh6o`, desde `integracion-nocturna` (`d2783c5`). **No está en `main`:** falta que el plano SANAGUS importe completo.

## Unido

arreglos-main, materiales y pisos, render realista, lápiz, comparar versiones, cortes y elevaciones, normas, importar PDF y CAD, lista de equipos y cotización, edición de piezas por partes, y equipos nuevos con tipos de puerta. También el arreglo del importador para planos reales (`30eb275`).

## Decisiones al unir

- **Material de una pieza.** Lo guardan dos partes: `plan.finishes` (terminaciones) y `component` (edición por partes). Se ve la terminación. Pedir un material por partes saca la terminación que lo taparía, así siempre se ve lo último que se pidió.
- **Pieza de marca** (`catalog_id`): no se le cambian partes ni material. La única excepción es un 3D subido sin marca, que acepta una terminación entera.
- **Puertas.** Los tipos de hoja (corredera, vaivén, lamas, cámara) también se editan por partes.
- **Rejillas.** Sus niveles se cuentan y se les cambia el material, pero no la superficie: son de varillas.
- **Migración renombrada:** `library_tags` pasó a `20261222170000`, porque chocaba con `quote_line`.

## Migraciones escritas y sin aplicar

En este orden: `20261222160000_quote_line`, `20261222170000_library_tags`, `20261223120000_sources_dwfx_svg`. Papelera va antes si todavía falta (`supabase/README.md`).

## Los dos planos reales

Leídos con el lector de esta rama y armados con `proposedFrom`, el código de la app. No se subieron por la pantalla.

| Plano | Escala | Resultado |
|---|---|---|
| FVDM, zona de cocina `[840,500,1412,1560]` | 1:75, 10 de 11 cotas | 21 muros, 27 vanos, 6 pilares, 122 equipos. Calza a la vista; las puertas batientes salen como paso y casi ningún equipo trae nombre |
| FVDM, hoja completa | No la encuentra | Pide la escala |
| SANAGUS, hoja completa | 1:75, 52 de 82 cotas | 35 muros, 39 vanos, 50 equipos. **Solo el ala izquierda:** faltan cocina caliente, autoservicio y sala de lavado |

Los PDF son de clientes y no están en esta rama, sino en `claude/focused-gates-4lw8ev`.

## Falta

- Que SANAGUS importe completo (sesión B).
- El sí del dueño a D60: el render realista usa Blender. Está apagado: sin `RENDER_ENGINE` no manda nada.
- Los recorridos de Playwright: necesitan Supabase local con Docker.
- Probar en el iPad y con la IA real.
