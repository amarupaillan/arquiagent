# Traspaso: sesión de diseño (`claude/sharp-mayer-2ctw94`)

Actualizado: 2026-12-23. Parte de `main` (`16c03b5`). Solo documentos: no se tocó código. Sin PR ni merge.

## Objetivo

Que cualquiera pueda usar la app. Pedido y reglas: [`docs/contexto/reglas-y-contexto-amaru.md`](../../contexto/reglas-y-contexto-amaru.md).

## Hecho

- [Auditoría](../../diseno/auditoria.md) como principiante: 24 problemas ordenados, con capturas.
- [Plan de rediseño](../../diseno/plan.md): principios, nombres, navegación, pantallas, orden y prueba.
- [Skills](../../diseno/skills.md) revisadas e instaladas solo en la nube.

## Falta

1. Esperar el aviso de que `integracion-nocturna` está unida. Al auditar iba en `d2783c5`; faltaban, entre otras, `maqueta-edicion-libre` y `lista-equipos-cotizacion`.
2. Poner esta rama sobre la integración, repetir la prueba del principiante y partir por el paso 1 del plan.
3. La respuesta de Amaru sobre D53 (está al final del plan).

## Para las otras sesiones

- **Maqueta y Modal:** el plan solo toca el marco y los nombres de sus pantallas. Si algo choca, anótenlo en su traspaso.
- **Barra izquierda (`claude/blissful-mayer-xtxlrn`):** se usa la suya.
- **Todas:** no sumen botones a la cabecera de la mesa. Van en "Entregar" o en "Más".

## Al unir

`docs/contexto/reglas-y-contexto-amaru.md` también existe en `integracion-nocturna`, con otro texto más completo. Si choca, quédese con el de la integración.

## Cómo repetir la auditoría

`pnpm --filter @arquiagent/web demo:seed` y después `pnpm --filter @arquiagent/web demo`. No necesita claves.
