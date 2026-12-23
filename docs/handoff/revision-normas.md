# Traspaso: rama `revision-normas`

Sale de `main` en `16c03b5`. Sin PR y sin merge. No hay migraciones.

## Objetivo

Un revisor con reglas fijas, sin IA, que mira el plano y avisa sin bloquear: pasillos, distancias, gas, campanas y espacio frente a puertas.

## Hecho

- **Reglas:** `packages/plan-core/rules/cocina.json`, 15 reglas. Cada una tiene su valor en milímetros, si está encendida, y su fuente (`norm` o `reference`). Una regla mal escrita no se usa; la prueba `norms.test.ts` dice cuál es y por qué.
- **Cálculo:** `packages/plan-core/src/norms/` (`reviewNorms`).
- **Pantalla:** los avisos se suman a "Revíselo", en el grupo "Normas y referencias", cada uno con su fuente. El botón muestra cuántos hay sin tener que tocarlo. En el plano hay un número por aviso, el mismo de la lista; tocar la lista o el número lleva al problema.
- **Caso de prueba:** `packages/plan-contract/fixtures/casino-isla.json`, el plano original del casino. Avisa que la campana de la isla deja 30 cm de la primera cocina afuera por la izquierda, y que por la derecha sobresale solo 10 cm.
- Ese plano también está en la demostración, como "PRUEBA Casino con isla".

## Falta

- `apps/web/tests/costs-shared.test.ts`: fallan 5 pruebas. Pasaban antes de la medianoche del 22 de diciembre y la prueba usa esa fecha fija. Ni la prueba ni `lib/costs` cambiaron en esta rama. Hay que corregirla aparte.
- Probar a mano "Ver antes" y un equipo de la librería en la mano mientras se toca la lista: el código los suelta, pero no se vio en el navegador. Tampoco se probó en un iPad real; el lápiz se simuló.
- Un paso en diagonal entre dos esquinas se avisa como pasillo aunque detrás haya un rincón sin salida.
- Que el arquitecto confirme los valores de referencia.
- Releer los numerales 77.5.2, 77.5.3 y 77.5.5 del Decreto 66: desde Claude Code Cloud no se abre Ley Chile, así que no se pudieron comprobar de nuevo. Un resumen de terceros habla de 76 cm sobre los quemadores, rebajable a 60 con campana metálica, y de 10 cm a un muro combustible, rebajable a 5.
- El plano no guarda si un equipo es a gas o eléctrico: se supone a gas, salvo que el nombre diga eléctrico, inducción o vitrocerámica. Tampoco guarda cilindros, medidores ni de qué es el muro.

## Revisión independiente

Encontró 12 cosas; 11 están corregidas y la del paso en diagonal quedó anotada arriba. Lo principal:

- Los números van dentro del contenedor del lápiz: un trazo o un zoom que parte sobre un número funciona igual, y un toque de lápiz lo abre.
- `hood_cover` es norma solo para el ancho de lo que es a gas. El fondo, los hornos y lo eléctrico pasaron a `hood_short`, que es referencia.
- Un pasillo angosto entre dos máquinas nombra también los 1,50 m del Decreto 594.
- Un pilar en medio ya no esconde el pasillo, y las campanas traslapadas o de distinto fondo cuentan como una.

Se probó en el navegador con el casino: números, lista, lista con el lápiz puesto, trazo y toque de lápiz sobre un número, y zoom.

Una segunda revisión, ya en Claude Code Cloud (2026-12-23), miró esos arreglos y encontró dos cosas, corregidas y con prueba: dos campanas unidas con una diferencia mínima de giro daban un aviso falso lejos del origen, y el aviso elegido se soltaba al ir corrigiéndolo.

## Decisiones

- Solo es `norm` lo que se leyó en su texto oficial vigente (Ley Chile, 2026-12-22): Decreto 594, artículo 8, y Decreto 66 de 2007, artículo 77. Lo demás dice "a confirmar por el arquitecto".
- El 0,5 m entre artefactos del Decreto 66 (104.1.3) quedó fuera: es de instalaciones industriales o con un artefacto de más de 70 kW, y el plano no guarda la potencia.
- La saliente de la campana (15 cm) y la separación entre freidora y llama (41 cm) vienen de códigos de Estados Unidos y se muestran como referencia.
- Un aviso por pasillo y uno solo para "entre máquinas" y para "gas y muro", para no llenar la lista.
- `knowledge/cocina-industrial` sigue diciendo que la IA no sugiera medidas de pasillo ni de campana. No se cambió: estas reglas no pasan por la IA.

## Cómo probar

```
pnpm install --frozen-lockfile
cd packages/plan-core && npx vitest run tests/norms.test.ts
cd ../../apps/web && npx vitest run tests/plan-norms.test.ts tests/desk
pnpm --filter @arquiagent/web demo:seed
cd apps/web && ARQUIAGENT_DEMO=1 npx next dev -H 127.0.0.1 -p 3478
```

Abrir `http://127.0.0.1:3478/planos`, entrar a "PRUEBA Casino con isla" y tocar "Revíselo".

## Pedidos citados

Llegaron por las herramientas de T3 Code, a nombre de Amaru:

> Amaru (dueño) aprobó (23:48 Chile) una "revisión automática de normas".

> Objetivo: un revisor basado en reglas (sin IA) que corre sobre el plano y avisa, sin bloquear: anchos mínimos de pasillo y circulación, distancias entre equipos calientes y lavaderos/refrigeración, separación de gas, campana que cubra los equipos de cocción con su saliente (en el plano de ejemplo del casino la campana de la isla deja ~30 cm sin cubrir: úsalo como caso de prueba), alturas de campana, espacio frente a puertas de hornos y refrigeradores. Valores en un archivo de reglas editable, con la fuente o "valor de referencia, a confirmar por el arquitecto" (no inventes normas chilenas: si no tienes la fuente, márcalo como referencia). Avisos visibles en el plano y en una lista; clic lleva al problema.

> Reglas: trabaja en tu rama, commitea, no hagas push ni merge a main, no apliques migraciones.

> Amaru decidió mover el trabajo a Claude Code Cloud y pidió conservar ramas y cambios pendientes, sin merges. [...] haz push de TU rama a origin (nunca a main, sin PR, sin merge).
