# Traspaso: `maqueta-materiales-pisos`

Actualizado: 2026-12-23. Parte de `main` en 16c03b5. Sin PR ni merge: eso lo decide Amaru.

## Objetivo

Que en la maqueta se pueda cambiar el material de los pisos, los muros y las piezas hablando o escribiendo, con mucho detalle, y que quede guardado en el plano. La otra mitad (componentes editables por partes) va en la rama `maqueta-edicion-libre`.

## Pedidos citados de Amaru

- "Y también, por ejemplo, piso, poner distintas cosas..."
- "que pueda editar todos los componentes de la maqueta cuando estén en modo maqueta, y lo más importante es que los componentes no sean cosas estáticas... los lavamanos de acero inoxidable o los lavamanos de cobre, si quiero... que sea a un nivel de detalle muy grande."
- "No supo entender que estábamos intentando ponerle un porcelanato de palmetas 20 por 20 de gris claro... identifícalo"

Caso de prueba obligatorio, dicho por el papá en el iPad: "Gris claro, pero con palmetas de 20x20", "No aparece", "Puedes poner un pavimento porcelanato gris oscuro con palmeta 20x20.", "No, que sea el formato 20x20", "Ok". Está completo en `apps/web/tests/desk/finishes.test.ts`.

Coordinación transmitida por T3 Code: un equipo "certificado de marca" no se edita ni cambia de material; el asistente lo dice y ofrece otro modelo o una copia propia. Pisos, muros y superficies no se ven afectados.

## Hecho

- Terminaciones y zonas del piso dentro del plano, sin migraciones.
- Catálogo de 59 materiales, con color, palmeta, junta y colocación libres.
- Asistente con memoria, opciones para tocar y sin aplicar a medias.
- Bloqueo de equipos de marca en la pantalla y en el servidor.
- Luces corregidas: los pisos claros se veían blancos y sin palmetas.
- Revisión independiente: 13 fallas, todas corregidas y con prueba, salvo la de las terminaciones antiguas del navegador, que se comprobó a mano en la demostración.

El contrato, los ids y el costo están en `docs/partes/materiales-y-pisos.md`.

## Falta

1. Probarlo en el iPad de verdad: que se vean las palmetas claras y que sea fluido.
2. Unir con `maqueta-edicion-libre`. Los choques probables son `packages/scene-core/src/talk/parts.ts` (nombres de las partes), `isLocked` en `apps/web/lib/library/locked.ts` (cambiarlo por la etiqueta de la librería), `packages/scene-view/src/viewer.ts` y `apps/web/components/plan/workspace.tsx`.
3. Mirar el plano real "Croquis 22 dic 22:52": no se pudo leer desde aquí y se usó uno inventado.
4. Los puntos débiles anotados en "Lo que falta" de `docs/partes/materiales-y-pisos.md`.

## Decisiones

- El material es una familia, no una lista de combinaciones: "porcelanato", y aparte color y medida.
- Las reglas en código leen primero; Claude Haiku 5.5 lee solo lo que ellas no entienden (cerca de USD 0,0014 por frase).
- "Gracias", "ya" y "claro" solos no aprueban una propuesta.
- Un producto de la librería que reemplaza una pieza llega con sus propios materiales: se sacan los que tenía la anterior.
- Una zona sin medida se propone de 2 × 2 m, con la medida a la vista.

## Cómo probar

```bash
pnpm install --frozen-lockfile
(cd packages/scene-core && npx vitest run)
(cd apps/web && npx vitest run)
```

Para verlo en la demostración, siga `docs/partes/` y `apps/web/README.md` (`pnpm demo:seed` y el modo demostración), abra un plano, pase a Maqueta y diga las frases del caso de prueba. La demostración usa una IA simulada: lo que no leen las reglas recibe una respuesta de ejemplo.

Últimos resultados: web 2112 pruebas, scene-core 746, plan-core 464, ops-schema 165, scene-view 71, scene-render 33, plan-contract 11 y Python 53, todas en verde (web tiene 1 omitida). semgrep sin hallazgos en el código de la app y de `scene-core`. No se corrieron los recorridos de Playwright.
