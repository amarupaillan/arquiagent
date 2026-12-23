# Traspaso: equipos nuevos y puertas

Rama `equipos-nuevos`, desde `main` (`16c03b5`). Sin PR y sin merge. No tiene migración.

## Hecho

- **Piezas nuevas:** abatidor, ablandador de agua, filtro de agua, repisa de rejilla (muro) y estantería de rejilla (de pie). La repisa lisa de muro y la estantería ya existían; ahora también se piden como "repisa lisa", "repisa mural" y "repisa de pie".
- **Sinónimos sin IA:** "descalcificador", "suavizador", "abatidor de temperatura", "congelador rápido" y "purificador", entre otros. Están en `ALIASES` (`apps/web/lib/library/kinds.ts`) y en `packages/plan-core/src/kinds.ts`.
- **Puertas:** batiente, vaivén, corredera, cortina de lamas y de cámara de frío. Van en un muro, así que son un dato del vano (`leaf`) y no un equipo. Se dibujan en plano y maqueta. El PDF y el DXF usan el mismo dibujo del plano, pero no se abrió uno con estas puertas.
- **Pedirlas hablando, sin IA:** "pon una puerta corredera de 1,20 en el muro de la derecha", "que la puerta sea de vaivén", "cambia la puerta por una cortina de lamas". Si no dice el muro o hay varias puertas, pregunta.

## Decisiones

- Sin `leaf`, una puerta es batiente: los planos guardados quedan igual, y volver a batiente borra el dato.
- Las medidas de muestra son supuestas, no salen de una ficha, y quedan marcadas. Una puerta sin ancho parte en 0,90 m (1,40 m con dos hojas).
- "Filtro" a secas no se adivina: puede ser de campana o de aceite.

## Falta

- Un botón en Propiedades para cambiar el tipo de puerta. Hoy solo hablando.
- El lápiz dibuja puertas batientes; el tipo se cambia después.
- Una corredera no revisa si al abrir topa con un equipo pegado al muro.
- Al pedir una puerta en un muro con un equipo pegado, puede quedar detrás de él. El plano avisa que está bloqueada, pero no busca otro lugar.
- Nadie lo ha probado en el iPad, y la lectura de croquis con el dato nuevo no se ha medido con la IA real.

## Al unir con otras ramas

- **`maqueta-edicion-libre`** movió `openingParts` a `scene-core/src/openings.ts`: hay que llevar allá las dos líneas que llaman a `doorParts`. Su mapa de partes por tipo de equipo va a pedir los cinco tipos nuevos.
- Los esquemas y `models.py` se regeneran con `export:schema`; no se arreglan a mano.
- Un plano con `leaf` no lo abre la versión publicada.

## Pruebas

```sh
pnpm install --frozen-lockfile
pnpm --filter @arquiagent/plan-core test     # 455 pasan
pnpm --filter @arquiagent/scene-core test    # 577 pasan, con SCULTA_BIN
pnpm --filter @arquiagent/web test           # 2075 pasan; fallan las 5 de fecha que ya fallan en main
```

Tipos, lint, prettier y las pruebas de Python del esquema: en verde.

Otra sesión revisó el código y encontró 10 fallas. Se corrigieron con pruebas, salvo la puerta detrás de un equipo, anotada arriba.
