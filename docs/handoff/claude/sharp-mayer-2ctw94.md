# Traspaso: Diseño (`claude/sharp-mayer-2ctw94`)

Actualizado: 2026-12-23. Al día con `claude/nifty-sagan-v4eh6o` (`a69a8d0`). Lo propio de esta rama son solo documentos: no cambia ninguna pantalla. Sin PR.

## Objetivo

Que cualquiera pueda usar la app. Pedido original: [`docs/diseno/encargo-original.md`](../../diseno/encargo-original.md). Encargo actual: `docs/coordinacion/encargos/10-diseno.md`, en la rama `coordinacion`.

## Hecho

- [Auditoría](../../diseno/auditoria.md): 25 problemas por gravedad, y los graves repetidos en la app integrada.
- [Plan](../../diseno/plan.md): reordenado por gravedad y revisado contra la meta nueva.
- [Skills](../../diseno/skills.md) revisadas e instaladas solo en la nube.

## Falta

1. Esperar el aviso del coordinador de que la segunda tanda está en `main`. Ahí se pone la rama al día, se repite la prueba y se parte por el paso 1.
2. La respuesta de Amaru sobre D53 (al final del plan).

## Para las otras sesiones

- **Componentes:** la ficha de la pieza está dibujada en el plan. Lo principal: una sola lista de partes, no dos.
- **Instalaciones:** agua, gas, electricidad y ventilación van en la ficha del muro.
- **Todas:** no sumen botones a la cabecera de la mesa.

## Al unir

En el choque de `docs/contexto/reglas-y-contexto-amaru.md` se dejó el texto de la integración. El que recibió esta sesión quedó en `docs/diseno/encargo-original.md`.

## Cómo repetir la auditoría

`pnpm --filter @arquiagent/web demo:seed` y después `pnpm --filter @arquiagent/web demo`. No necesita claves.
