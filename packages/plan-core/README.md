# packages/plan-core

Modelo semántico del plano y motor de operaciones (W10, A3). Es la fuente de verdad: el SVG se deriva de aquí, y en el futuro también el DXF y el GLB. Puro, determinista y sin dependencias gráficas. Todo en mm.

## API pública

| Función                                                                                 | Qué hace                                                                                 |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `apply(doc, ops, options?) → Result<Doc>`                                               | Aplica un lote de operaciones. Puro, atómico, valida cada operación.                     |
| `invert(before, ops, options?) → Result<UndoToken>`                                     | Token opaco que deshace `ops` aplicadas sobre `before` (se usa con `apply(doc, token)`). |
| `validate(doc, options?) → ValidationWarning[]`                                         | Advertencias deterministas. No modifica el documento.                                    |
| `ceilingHeightAt(doc, punto) → mm \| undefined`                                         | Altura del cielo sobre un punto: plano, inclinado o curvo.                               |
| `detectRooms(doc, options?) → DetectedRoom[]`                                           | Recintos derivados de los muros (no se guardan).                                         |
| `render(doc) → string`                                                                  | SVG por capas: calco, muros, vanos, cenefas, equipos, cotas, notas.                      |
| `canonicalJson`, `canonicalEntities`, `docsEqual`, `entitiesOf`, `emptyDoc`, `cloneDoc` | Utilidades del documento.                                                                |

`Result<T>` es `{ ok: true, value, notices? }` o `{ ok: false, error: { code, message, opIndex? } }`. Los errores tienen códigos estables (`ZERO_LENGTH`, `OPENING_OUT_OF_WALL`, `OPENING_OVERLAP`, `REF_IN_USE`, `NOT_FOUND`, `ID_EXISTS`, `INVALID_OP`, `INVALID_ENTITY`, `DIM_DEGENERATE`, `DIM_REF_FIXED`, `DIM_CANNOT_CLOSE`, `SOFFIT_DEGENERATE`) y un mensaje en español.

## Decisiones de diseño

### Deshacer: `invert` y el `UndoToken`

**Firma pública:** `invert(before, ops, options?) → Result<UndoToken>` (PLAN A3 la abrevia como `invert(ops)`; la firma real incluye el documento anterior y no lanza) y `apply(doc, ops | token, options?) → Result<Doc>` (dos overloads). A3 escribe `invert(ops)`; la firma incluye `before` porque deshacer un `wall.delete` o un `wall.set` necesita el estado anterior. Devuelve `Result` (no lanza) porque `ops` puede ser inválido. El borrador original proponía devolver el token directamente; se mantiene `Result` para no lanzar por entradas inválidas.

**Uso del consumidor (solo la API pública):**

```ts
const after = apply(doc, ops); // Result<Doc>
const undo = invert(doc, ops); // Result<UndoToken>
const restored = apply(after.value, undo.value); // Result<Doc>, igual a doc
```

**El token es opaco y no es una operación.** Es un valor local de plan-core. No tiene forma JSON, no tiene constructor público y no se puede leer ni serializar. Solo `invert` lo crea. AGENTS.md exige que las operaciones nuevas vayan primero al esquema de `ops-schema`; el token **no** es una operación del plano: no lo emite ni lo consume la IA, no entra en `Op`, `OP_NAMES`, JSON Schema ni `models.py`. `apply(doc, token)` no genera ni ejecuta operaciones: escribe el estado previo guardado.

**Mecanismo: snapshot por id.** `invert` aplica `ops` a `before` y compara cada entidad de `before` con la de `apply(before, ops)`. Cada entidad que cambió (por snap, arrastre, referencia, creación o borrado) guarda su estado previo exacto. El token también guarda el estado previo de `seq` y la huella del documento posterior. Al deshacer se escriben esos estados tal cual: no se dispara snap, no se valida de nuevo y no se invierte ninguna operación (no hay delta negado). Por eso una cota de extremos iguales que ya estaba en el documento vuelve sin error al deshacer su borrado.

**Regla de ligadura (UNDO_STALE).** El token queda atado al documento posterior que vio `invert`. Guarda la huella canónica de ese documento (incluido `seq`). `apply(d, token)` falla con `UNDO_STALE` si `d` no coincide exactamente con ese estado; en ese caso no toca nada. Así no se restaura sobre un documento ajeno ni sobre uno que cambió después. El token se puede aplicar varias veces sobre ese mismo estado posterior, con el mismo resultado.

**Qué cubre el snapshot.** Muros (incluidos los vecinos cuyos extremos se movieron o se unieron), vanos, cotas, cenefas, equipos, notas y calcos. Sin cast, el consumidor no puede construir un token; en tiempo de ejecución, un valor que no es token ni lista de operaciones falla con `INVALID_OP`.

**Orden de claves.** El token guarda el orden original de las claves de primer nivel y de cada colección. Al deshacer, las colecciones se reconstruyen en ese orden, así que `JSON.stringify` del resultado coincide con el original (una entidad borrada y restaurada no vuelve al final del objeto).

**Restauración no revalida.** `apply(doc, token)` escribe el estado previo exacto y no vuelve a validar ni a comprobar invariantes. El estado restaurado es el que tenía el documento antes de aplicar `ops`: solo puede ser inválido si ya lo era antes. Cambiar esto requiere aprobación del dueño.

**Marca de tipo.** `UNDO_BRAND` es un brand nominal de tipo (`declare const`): no existe en runtime. Solo distingue `UndoToken` en TypeScript. El token real es un objeto congelado registrado en un `WeakMap` (`createUndoToken`).

**Pruebas de tipos.** Las `expectTypeOf` de `tests/public-api.test.ts` no corren en Vitest; se verifican con `tsc --noEmit`. `tsconfig.json` incluye `tests/**`, y `pnpm typecheck` (que también corre en CI) las cubre.

**Igualdad exacta (A3, línea 150).** Tras `apply(doc, ops)` y `apply(after, invert(doc, ops))`, el resultado es igual a `doc` byte a byte (`canonicalJson` del documento completo, incluido `seq`). Lo prueban `public-api.test.ts`, `exact-restore.test.ts`, `invert.test.ts` y la propiedad aleatoria con semilla fija.

**Política de `seq`:** es opcional y se conserva tal cual, sin normalizar la forma. Un documento sin `seq` vuelve sin `seq` tras deshacer; con `seq` (aunque sea `{}`) vuelve con el mismo valor. Los contadores solo se crean al asignar un id automático. Prefijos cerrados: `w` muro, `o` vano, `s` cenefa, `e` equipo, `d` cota, `n` nota, `r` recinto, `c` cielo, `k` elemento.

**Igualdad de planos:** `docsEqual` y `canonicalEntities` comparan todo lo que dice el plano: `level`, las diez colecciones de entidades y `facts` (sin `version` ni `seq`).

**Documento v2.** `Doc` es `PlanDoc` de `@arquiagent/plan-contract`. Un plano guardado antes de la versión 2 se acepta: `apply` le agrega las colecciones vacías (`completeDoc`) y deshacer lo devuelve sin ellas, byte a byte. Para leer planos guardados se usa `readPlan` del contrato.

**Ya no hay operación interna.** La versión anterior restauraba el contador con una operación interna `seq.restore`. Se retiró: el snapshot restaura `seq` directamente, así que no queda ninguna desviación pendiente por ese motivo.

### Unión de extremos (snap)

- Tolerancia por defecto **20 mm** (`snapToleranceMm`).
- En `wall.add` y `wall.move`: cada extremo nuevo se mueve al extremo ajeno más cercano dentro de la tolerancia. En empate gana el primero en orden de id (luego `a` antes que `b`). Solo se unen extremos entre sí; no hay unión a mitad de muro.
- En `wall.move`: los extremos de otros muros que estaban a menos de la tolerancia de un extremo original se mueven con él. Los candidatos a unión excluyen esos extremos arrastrados.
- Con **id explícito** no se aplica unión. Una operación nueva sin `id` sí se une.
- **wall.move:** los extremos de otros muros que estaban a menos de la tolerancia de un extremo original se desplazan con el **mismo desplazamiento** de ese extremo (no se fijan a su posición). Así mover +d y luego −d es identidad. Un desplazamiento de cero no hace nada (retorno temprano).
- **dim.set con el valor actual:** si la distancia ya es `value` (|actual − value| < EPS), no se mueve nada, aunque los extremos estén unidos.
- **Uniones en L:** cubiertas por la unión de extremos.
- **Uniones en T** (A3: "los cruces en T y en L se resuelven al dibujar"): en `wall.add` sin `id`, un extremo que no se une a ningún extremo pero queda a menos de la tolerancia del **interior** de un muro se proyecta sobre su eje (`snapToWallAxis`). Con `id` explícito no se proyecta. En `detectRooms` un extremo sobre el interior de otro muro es un nodo y ese muro se parte ahí, así que el recinto se divide.
- **Uniones en T al mover** (A3: "mover un muro arrastra … los muros conectados"): en `wall.move` el extremo en T de otro muro conserva su posición relativa sobre el muro movido, así que se traslada con él. En `dim.set` (un extremo fijo) el punto en T conserva su posición y se proyecta sobre el eje nuevo; si la proyección cae fuera del muro, no se mueve. Los extremos nuevos de `wall.move` también se proyectan sobre el interior de muros que no se mueven con él. Ningún extremo que se mueve con el muro sirve de destino de proyección.

### Vanos

- `offset` se mide desde `a` del muro. Debe cumplir `0 ≤ offset` y `offset + width ≤ largo` (tolerancia 1e-6 mm).
- Dos vanos del mismo muro no se solapan; tocarse por el borde sí se permite.
- Al mover un muro, sus vanos viajan con él. Si acortar un muro conectado deja un vano fuera, falla con `OPENING_OUT_OF_WALL`.

### `dim.set`

Cambia la distancia real entre `from` y `to` a `value` (mm):

| `anchor` | Qué queda fijo | Qué se mueve                              |
| -------- | -------------- | ----------------------------------------- |
| `from`   | `from`         | `to`, a lo largo de la línea from→to      |
| `to`     | `to`           | `from`, a lo largo de la línea from→to    |
| `center` | El punto medio | Ambos, cada uno la mitad de la diferencia |

- Se mueve una referencia `wall_end` (con sus extremos conectados, igual que `wall.move`) o `equipment` (su centro).
- Las referencias `point` y `opening_edge` son fijas. Si el anclaje exige moverlas, falla con `DIM_REF_FIXED`.
- Postcondición: tras mover, se recalcula la distancia real. Si difiere de `value` (p. ej. extremos unidos a menos de la tolerancia que se arrastran juntos), falla con `DIM_CANNOT_CLOSE` y no aplica nada.
- Si la cota no cierra (ambas referencias en el mismo punto, `DIM_DEGENERATE`; un muro que queda de largo cero, `ZERO_LENGTH`; un vano que queda fuera, `OPENING_OUT_OF_WALL`), falla y no aplica nada.

### Equipos

- `equipment.place` sin `footprint` usa **600 × 600 mm**.
- `provisional = (sin catalog_id)`. Un equipo sin catálogo es un dato sin confirmar. Invariante del documento: `provisional === (catalog_id === undefined)`.
- `position` es el centro del footprint. `rotation` gira alrededor de ese centro.

- `equipment.set` cambia todo menos el lugar; `provisional` se recalcula solo. `equipment.move` cambia el lugar.

### Apoyos (`attach`)

Un equipo o una cenefa puede estar apoyado en un muro, en una esquina o en otro equipo. Sirve para que se mueva junto con él.

- **Se mueve el muro** (`wall.move`, `wall.set`, `dim.set`): la pieza se corre lo mismo que la **cara** del muro de su lado, también si el muro cambia de espesor. A lo largo lo acompaña solo si el muro se movió entero; si se alargó o se acortó, la pieza se queda en su lugar. Si el muro gira, la pieza gira en torno al extremo que menos se movió.
- **Esquina:** la pieza se corre lo mismo que el cruce de las dos caras.
- **Varias operaciones de muro seguidas cuentan como un solo cambio**: los apoyos se resuelven al terminar la racha (o antes de la siguiente operación que toque piezas).
- **Se suelta y se queda donde estaba**, con un aviso `DETACHED` en `notices`, si el centro de la pieza queda fuera del largo del muro, o si la esquina se abrió o cambió de ángulo.
- **Se mueve la pieza:** sigue ligada, con el `gap` y el `angle` nuevos. Así, moverla y devolverla deja todo igual. Solo se suelta si queda metida en el muro. En una esquina `gap` no alcanza para describir el corrimiento y no cambia.
- **Se mueve un equipo que sostiene a otros** (la campana sobre la cocina): van con él, también al girar.

### Borrar

Borrar una entidad borra sus `facts` y retira su id. Además:

| Se borra                      | Qué pasa con lo que apuntaba a eso                                                      |
| ----------------------------- | --------------------------------------------------------------------------------------- |
| Muro                          | Se borran sus vanos (y sus datos). Lo apoyado se suelta y no se mueve.                  |
| Equipo                        | Lo apoyado en él se suelta y no se mueve.                                               |
| Recinto                       | Se borra el cielo que lo cubría entero. Un cielo con zona propia se queda, sin recinto. |
| Muro, vano o equipo con cotas | No se borra: `REF_IN_USE`. Primero se borran las cotas.                                 |

Un id retirado no vuelve a salir del contador, aunque la entidad viniera con id escrito en el documento.

### Cielo

`ceilingHeightAt` usa la zona más chica que cubre el punto; si no hay, el cielo de su recinto; si no, `level.ceiling_h`; si no, `undefined`. Un recinto llega hasta la cara interior de los muros que rodean su `anchor`. `bulge` es el de DXF con `u` a la derecha y `h` hacia arriba: negativo, el arco sube.

### Muros demolish

Se dibujan con trazos en `render` (`stroke-dasharray`). No se exportan a 3D (el 3D no existe aún: regla para A9). En `validate` no cuentan para choques ni pasillos. En `detectRooms` **no forman contorno**: un recinto que depende de un muro demolido desaparece.

### Ids y determinismo

Sin `id`, la creación asigna `prefijo + (contador + 1)` con el contador `doc.seq[prefijo]`. Hacia adelante el contador nunca retrocede, así que un id borrado **no se reutiliza** (CONTEXT.md: ID estable), y se prueba con muros y vanos borrados. Al deshacer, el token restaura el contador previo (`seq`). La asignación es interna a `apply` y no se exporta. Si hay ids explícitos por encima del contador, se salta por encima de ellos. `apply` valida la entrada con el esquema y devuelve `INVALID_OP` con el índice de la operación.

## Validación (`validate`)

Advertencias con código estable, ids ordenados y mensaje en español:

| Código                      | Qué detecta                                                                                                                                                                   |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OPENING_OUT_OF_WALL`       | Vano fuera de su muro (documento construido fuera de `apply`).                                                                                                                |
| `OPENING_OVERLAP`           | Dos vanos solapados en el mismo muro.                                                                                                                                         |
| `REF_NOT_FOUND`             | Vano, cota, apoyo, cielo o dato (`facts`) que apunta a algo que no existe.                                                                                                    |
| `EQUIPMENT_WALL_CLASH`      | Equipo que atraviesa un muro (rectángulo contra muro engrosado).                                                                                                              |
| `EQUIPMENT_OVERLAP`         | Dos equipos que se superponen. No cuenta si uno va colgado sobre el otro o si sus alturas no se tocan.                                                                        |
| `EQUIPMENT_ABOVE_CEILING`   | Equipo o campana más alto que el cielo que tiene encima.                                                                                                                      |
| `OPENING_ABOVE_CEILING`     | Vano cuyo dintel queda sobre el cielo de un recinto al que da.                                                                                                                |
| `OPENING_HEIGHTS`           | Vano con el antepecho a la altura del dintel o más arriba.                                                                                                                    |
| `SOFFIT_TOO_DEEP`           | Cenefa que baja tanto o más que la altura del cielo.                                                                                                                          |
| `AISLE_TOO_NARROW`          | Pasillo (distancia libre) menor que el mínimo, entre equipos o entre equipo y muro. Por defecto **900 mm**, configurable con `minAisleMm`. Distancia cero (pegado) no cuenta. |
| `DOOR_BLOCKED_BY_EQUIPMENT` | Puerta cuyo hueco se superpone con un equipo. Ventanas y pasos no.                                                                                                            |

Lo que no se sabe no se avisa: sin altura del equipo o del cielo no hay error. Los equipos `demolish` no cuentan. `BLOCKING_CODES` son los errores de verdad; los demás (pasillo, puerta tapada) son avisos.

## Recintos (`detectRooms`)

Caras del grafo planar de los muros: nodos = extremos (agrupados dentro de la tolerancia), aristas = muros (sin `demolish`). Cada cara acotada es un recinto con polígono, muros de contorno, área en mm² y m². El área se mide **al eje de los muros**, no libre; es una cota superior. No se guarda en el documento.

- **Id:** `R:w1|w2|…`, derivado de los muros del contorno (no del orden de cálculo). El nombre (`Recinto N`) sí sigue el orden, que es determinista.
- **Uniones en T:** un extremo sobre el interior de otro muro es un nodo y el muro se parte ahí (ver "Uniones en T" en el snap). Test: `rooms.test.ts` (2 recintos de 4,5 m²) y `junctions.test.ts`.
- **Muros demolish:** se excluyen del contorno, igual que en `validate`. **Decisión de producto pendiente de confirmación del dueño.**

## Render (`render`)

SVG determinista, coordenadas en mm, eje Y hacia abajo. Capas en orden: `calco`, `muros`, `vanos`, `cenefas`, `equipos`, `cotas`, `notas`. Textos escapados. Números con 2 decimales y sin `-0`.

## Órdenes relativas: `resolveCommand(doc, command, view)`

La IA, el lápiz o un botón dicen _qué_ se pidió (`Command`, sin coordenadas); esto calcula _dónde_ queda. Devuelve operaciones, una pregunta con opciones o un motivo para mostrarle a la persona. Nunca elige por ella cuando hay dos lecturas. Antes de responder prueba las operaciones en una copia: siempre se aplican y no agregan problemas de los que bloquean (`BLOCKING_CODES`). `ops: []` significa que ya estaba así.

| Tema                         | Regla                                                                                                                                                                                                                                                                                                                   |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Direcciones                  | Son las de la pantalla. En un plano se deshace `rotation_deg`. En 3D, derecha y fondo salen de la cámara y se toma el eje de la pieza más parecido; "arriba" es hacia el fondo. Solo para lo colgado (cenefas, ventanas, piezas con `base_z` mayor que 0), y si se mira con menos de 45° hacia abajo, es hacia el cielo |
| Mover un muro                | Corre de lado. Los que llegan a él se estiran por su propio eje, el que sigue en su línea corre con él y los vanos no cambian de lugar. A lo largo solo corre si está suelto                                                                                                                                            |
| Agregar un muro (`add_wall`) | Va de cara interior a cara interior del recinto. `beside`: paralelo a otro, a `gap` de su cara. `middle`: por la mitad, o pregunta el sentido. `point`: por donde se tocó. Si divide un recinto, el nuevo queda con nombre                                                                                              |
| Mover un vano                | A lo largo de su muro. Si no cabe, llega al tope y lo dice                                                                                                                                                                                                                                                              |
| Si choca                     | Se ofrece correrla hasta donde cabe. Una pieza no puede terminar fuera de los muros                                                                                                                                                                                                                                     |
| `move_to`                    | Arrastrada con la mano: `at` es el **centro** donde se soltó. A menos de 200 mm de un muro le da la espalda y se apoya; a menos de 80 mm calza con el canto del vecino. Un muro corre solo de lado y un vano solo por su muro. `magnet: false`: queda exacto donde se soltó                                             |
| `snap_to` muro o esquina     | La espalda queda plana contra la **cara interior**. Esquinas: las de los muros nombrados, la de `where`, la que se tocó en 3D o la más cercana; con otra a menos de 20 % más de distancia, pregunta                                                                                                                     |
| `snap_to` punto              | `at` es el **centro** que se quiere para la pieza (`pieceCenter`). Un vano se proyecta sobre su muro                                                                                                                                                                                                                    |
| `snap_to` pieza              | Al costado, espaldas en línea; por el lado más cercano donde quepa. A un vano: contra su muro y centrada en él. Una campana queda sobre su equipo y `gap` es la altura libre                                                                                                                                            |
| Ángulo sin `how`             | Si no es múltiplo de 90°, pregunta: girada, cruzando la esquina o (cenefas) solo el canto                                                                                                                                                                                                                               |
| `diagonal`                   | Equipo: centrado en la bisectriz, tocando con las esquinas de su espalda. Cenefa: triángulo de lados iguales por cada muro, con la misma área y redondeado al centímetro; si no cabe, hasta donde termina el muro más corto, y lo dice                                                                                  |
| `resize`                     | Se queda quieto el lado `keep`; si no, el que toca un muro; si no, el centro. Una cenefa triangular crece pareja desde la esquina. Muro: largo libre por dentro si está unido por las dos puntas (y pregunta cuál se corre)                                                                                             |
| `distribute`                 | Misma luz libre. Con `along`, también en las puntas del muro; sin él, la primera y la última no se mueven                                                                                                                                                                                                               |
| `set_ceiling`                | Sin recinto y plano: la altura general y todos los cielos. Inclinado: de cara a cara del recinto                                                                                                                                                                                                                        |

Pruebas: `tests/resolve.test.ts` (casos con números) y `tests/resolve.properties.test.ts` (resolver, aplicar y deshacer; ida y vuelta; pegar dos veces; plano girado).

## Puente CLI para Python (D38)

`plan-core` nunca se porta a Python. Los servicios en Python (`cad-worker` hoy; `arquiagent-mcp` para `plan.validate` y `revision.diff`) lo llaman por `bin/plan-core-cli.mts`: un proceso Node por llamada, un subcomando, JSON en UTF-8 por stdin y **una línea JSON** por stdout.

```sh
node --experimental-strip-types packages/plan-core/bin/plan-core-cli.mts <subcomando> < entrada.json
```

Requiere Node ≥ 22.6 (el repo fija 22.24.0 en `.nvmrc`) y `pnpm install --frozen-lockfile` (resuelve `@arquiagent/ops-schema` y `zod`). No necesita compilar.

| Subcomando | stdin                                                                             | stdout si sale bien (código 0)                  |
| ---------- | --------------------------------------------------------------------------------- | ----------------------------------------------- |
| `apply`    | `{"ops": Op[], "doc"?: Doc}`. Sin `doc`, parte de `emptyDoc()`                    | `{"ok": true, "doc": Doc}`                      |
| `validate` | `{"doc": Doc, "minAisleMm"?: número}`                                             | `{"ok": true, "warnings": ValidationWarning[]}` |
| `resolve`  | `{"doc": Doc, "command": Command, "view"?: View}`. Sin `view`, el plano sin girar | `{"ok": true, "resolved": Resolved}`            |
| `diff`     | `{"before": Doc, "after": Doc}`                                                   | `{"ok": true, "diff": DocDiff}`                 |

- `Op` es una operación de `@arquiagent/ops-schema`. `Doc` es el plano v2 (`PlanDoc`). Un `doc` sin `version` es de la versión 1: basta con sus siete colecciones y las nuevas se agregan vacías. `ValidationWarning` es `{code, message, ids}` (ver "Validación").
- `apply` es atómico: si una operación falla, no devuelve documento.
- `Command`, `View` y `Resolved` son de `@arquiagent/plan-contract`. Que haya que preguntar o que no se pueda es una respuesta (`resolved.kind` `question` o `error`, código 0), no una falla del puente.
- `DocDiff` es `{added, removed, changed, level, facts}`: piezas como `{collection, id}`, las cambiadas con sus `fields`, y los campos del nivel y las procedencias que cambiaron. No mira `seq`.

**Errores.** Siempre `{"ok": false, "error": {"code": string, "message_es": string, "message": string, "opIndex"?: number}}`. `message` repite `message_es` para los servicios que ya lo leían:

| Código de salida | `error.code`                                                          | Cuándo                                                                                                                                                  |
| ---------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1                | `PlanErrorCode` (`INVALID_OP`, `NOT_FOUND`, `OPENING_OUT_OF_WALL`, …) | `apply` rechaza una operación. `opIndex` dice cuál. Una op que no cumple el esquema es `INVALID_OP`                                                     |
| 1                | `INVALID_INPUT`                                                       | stdin no es JSON, falta `ops` o `doc`, a `doc` le falta una colección, `command` o `view` no cumplen el contrato, o `minAisleMm` no es un número finito |
| 1                | `INTERNAL`                                                            | plan-core lanzó una excepción (p. ej. una entidad con forma rota dentro de un `doc`). Es un error, no una advertencia                                   |
| 2                | `UNKNOWN_COMMAND`                                                     | Subcomando que no existe. No lee stdin                                                                                                                  |

**Ejemplo** (Python):

```python
run = subprocess.run(
    ["node", "--experimental-strip-types", "packages/plan-core/bin/plan-core-cli.mts", "validate"],
    input=json.dumps({"doc": doc}), capture_output=True, text=True, timeout=60, check=False,
)
body = json.loads(run.stdout)  # una línea JSON también cuando el código es 1 o 2
```

Pruebas: `tests/cli.test.ts` (por función, por proceso y por un enlace simbólico al archivo) y, del lado Python, `services/cad-worker/tests/test_contract_ops.py`, que aplica la propuesta de importación de PDF y la valida con este puente.

## Lo que queda fuera de W10

- Escena 3D (`scene.*`): A10.
- Cruces en X (un muro que atraviesa a otro sin extremo en el cruce) y uniones en T de `wall.move`/`wall.set`.
- Área libre de recintos (restar espesores).
- Exportación a DXF/GLB y cualquier salida 3D.

## Pruebas

```bash
pnpm --filter @arquiagent/plan-core test
```

Un test por regla. Las propiedades aleatorias usan `fast-check` con `{ seed: 20261209, numRuns: 200 }`. Así son reproducibles.
