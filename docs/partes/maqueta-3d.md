# Maqueta 3D: encargo por partes

Rama `orq-3d-render`. Arquitectura: `~/Desktop/AgentLine/arquiagent-arquitectura/` (00, 10, 11 y 12). Contratos internos: `packages/scene-core/src/types.ts` y `scene.ts`. El plano es `PlanDoc` de `packages/plan-contract`, del Orquestador A: no se edita aquí.

## Reglas de todas las partes

- TypeScript puro que corre directo en Node 22 (sin enums, sin parameter properties, importaciones con `.ts`). Sin dependencias nuevas.
- Milímetros, `y` hacia abajo, `z` hacia arriba. Los ejes cambian solo al exportar.
- Sculta corre como proceso aparte. Ningún archivo importa `sculta-3d` ni su `.wasm`.
- Primero la prueba que falla, después el código. `pnpm lint`, `pnpm typecheck` y `pnpm test` en verde dentro del paquete, y `pnpm exec prettier --check`.
- Código y commits en inglés. Textos que lee la persona, en español de Chile, de usted.
- Sin `push`, sin PR, sin tocar `main`, la base alojada, `apps/web/.env.local` ni la app en uso.

## Partes

| Parte | Entrega | Archivos |
|---|---|---|
| P1 sólidos | `planSolids(plan, { phase })`, `meshSolid(solid)` | `scene-core/src/solids.ts`, `mesh.ts`, `profile.ts`, `polygon.ts` |
| P2 motor | `buildModel(plan, scene, { out })`, línea de comandos | `scene-core/src/engine/*`, `cli.ts` |
| P3 visor | `createViewer(...)` y página de laboratorio | `scene-view/*` |
| P4 terminaciones | catálogo, dibujos por código, reparto de textura, operaciones de escena | `scene-core/src/materials.ts`, `patterns.ts`, `uv.ts`, `scene-ops.ts` |
| P5 equipos | piezas paramétricas por tipo de equipo | `scene-core/src/equipment.ts` |
| P6 hablar | frase, pieza tocada y vista a una orden | `scene-core/src/talk/*` |
| P7 foto | trazado de rayos en procesador, sin instalar nada | `scene-render/*` |

## Criterios

- AC-1 Un recinto en L con la puerta a un solo lado sale igual que en el 2D, no espejado.
- AC-2 Cada pieza calza a 1 mm con el plano y su volumen con el cálculo. La malla propia y la de Sculta dan el mismo volumen (0,1 %).
- AC-3 Si falta una pieza en el archivo, falla con un aviso que la nombra.
- AC-4 Tocar una pieza en pantalla entrega su id. Tocar una puerta entrega la puerta.
- AC-5 Una frase sobre una cenefa la mueve, o pregunta si hay más de una lectura. Nunca cambia algo sin que se acepte.
- AC-6 Cambiar una terminación se ve sin render y una palmeta de 30 × 60 cm mide eso.
- AC-7 Una foto fija sale con luz, sombra y la terminación elegida.
- AC-8 Las tres vistas (Hoy, Obra, Diseño) muestran solo lo que corresponde.
