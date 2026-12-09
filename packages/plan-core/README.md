# packages/plan-core

Modelo semántico del plano y motor de operaciones (W10, A3). Es la fuente de verdad: el SVG se deriva de aquí, y en el futuro también el DXF y el GLB. Puro, determinista y sin dependencias gráficas. Todo en mm.

## API pública

| Función | Qué hace |
|---|---|
| `apply(doc, ops, options?) → Result<Doc>` | Aplica un lote de operaciones. Puro, atómico, valida cada operación. |
| `invert(before, ops, options?) → Result<Op[]>` | Operaciones que deshacen `ops` aplicadas sobre `before`. |
| `validate(doc, options?) → ValidationWarning[]` | Advertencias deterministas. No modifica el documento. |
| `detectRooms(doc, options?) → DetectedRoom[]` | Recintos derivados de los muros (no se guardan). |
| `render(doc) → string` | SVG por capas: calco, muros, vanos, cenefas, equipos, cotas, notas. |
| `canonicalJson`, `canonicalEntities`, `docsEqual`, `entitiesOf`, `emptyDoc`, `cloneDoc`, `allocId` | Utilidades del documento. |

`Result<T>` es `{ ok: true, value }` o `{ ok: false, error: { code, message, opIndex? } }`. Los errores tienen códigos estables (`ZERO_LENGTH`, `OPENING_OUT_OF_WALL`, `OPENING_OVERLAP`, `REF_IN_USE`, `NOT_FOUND`, `ID_EXISTS`, `INVALID_OP`, `INVALID_ENTITY`, `DIM_DEGENERATE`, `DIM_REF_FIXED`, `DIM_CANNOT_CLOSE`, `SOFFIT_DEGENERATE`) y un mensaje en español.

## Decisiones de diseño

### Firma de `invert`

A3 escribe `invert(ops)`. Para deshacer `wall.delete` o `wall.set` hace falta el estado anterior, así que la firma es `invert(before, ops, options?)`. Devuelve `Result<Op[]>` (no lanza) porque `ops` puede ser inválido.

**Cómo se calcula.** En vez de invertir cada operación, `invert` aplica `ops` a `before` y compara entidad por entidad:

1. Se conserva una entidad si es idéntica en ambos estados. Un vano se conserva solo si también se conserva su muro; una cota solo si se conservan los elementos a los que apunta.
2. Se emiten `*.delete` / `*.remove` para lo que no se conserva (cotas, vanos, muros, equipos, cenefas, notas).
3. Se emiten `*.add` / `equipment.place` con el **mismo id** y los valores de `before` para lo que falta, en orden de dependencias (muros, vanos, equipos, cenefas, notas, cotas).

Por eso `apply(apply(doc, ops), invert(doc, ops))` es **equivalente canónicamente** a `doc`: las siete colecciones de entidades, serializadas con claves ordenadas (`canonicalEntities`). Es la propiedad que prueban los tests por tipo y las propiedades aleatorias.

**Matiz deliberado (no es "byte a byte"):** el contador de ids `seq` sí avanza con la aplicación y `invert` no lo rebobina. Un id asignado y deshecho no se reutiliza (ID estable), así que el documento restaurado tiene las mismas entidades pero un contador más alto.

### Unión de extremos (snap)

- Tolerancia por defecto **20 mm** (`snapToleranceMm`).
- En `wall.add` y `wall.move`: cada extremo nuevo se mueve al extremo ajeno más cercano dentro de la tolerancia. En empate gana el primero en orden de id (luego `a` antes que `b`). Solo se unen extremos entre sí; no hay unión a mitad de muro.
- En `wall.move`: los extremos de otros muros que estaban a menos de la tolerancia de un extremo original se mueven con él. Los candidatos a unión excluyen esos extremos arrastrados.
- Con **id explícito** no se aplica unión. Es una restauración exacta, que usa `invert`. Una operación nueva sin `id` sí se une.
- **Uniones en L:** cubiertas por la unión de extremos. **Uniones en T: no resueltas en W10** (un muro que termina sobre el centro de otro no crea nodo). Quedan para una etapa posterior; `detectRooms` no cierra recintos en T.

### Vanos

- `offset` se mide desde `a` del muro. Debe cumplir `0 ≤ offset` y `offset + width ≤ largo` (tolerancia 1e-6 mm).
- Dos vanos del mismo muro no se solapan; tocarse por el borde sí se permite.
- Al mover un muro, sus vanos viajan con él. Si acortar un muro conectado deja un vano fuera, falla con `OPENING_OUT_OF_WALL`.

### `dim.set`

Cambia la distancia real entre `from` y `to` a `value` (mm):

| `anchor` | Qué queda fijo | Qué se mueve |
|---|---|---|
| `from` | `from` | `to`, a lo largo de la línea from→to |
| `to` | `to` | `from`, a lo largo de la línea from→to |
| `center` | El punto medio | Ambos, cada uno la mitad de la diferencia |

- Se mueve una referencia `wall_end` (con sus extremos conectados, igual que `wall.move`) o `equipment` (su centro).
- Las referencias `point` y `opening_edge` son fijas. Si el anclaje exige moverlas, falla con `DIM_REF_FIXED`.
- Postcondición: tras mover, se recalcula la distancia real. Si difiere de `value` (p. ej. extremos unidos a menos de la tolerancia que se arrastran juntos), falla con `DIM_CANNOT_CLOSE` y no aplica nada.
- Si la cota no cierra (ambas referencias en el mismo punto, `DIM_DEGENERATE`; un muro que queda de largo cero, `ZERO_LENGTH`; un vano que queda fuera, `OPENING_OUT_OF_WALL`), falla y no aplica nada.

### Equipos

- `equipment.place` sin `footprint` usa **600 × 600 mm**.
- `provisional = (sin catalog_id)`. Un equipo sin catálogo es un dato sin confirmar. Invariante del documento: `provisional === (catalog_id === undefined)`.
- `position` es el centro del footprint. `rotation` gira alrededor de ese centro.

### Muros demolish

Se dibujan con trazos en `render` (`stroke-dasharray`). No se exportan a 3D (el 3D no existe aún: regla para A9). En `validate` no cuentan para choques ni pasillos. En `detectRooms` **no forman contorno**: un recinto que depende de un muro demolido desaparece.

### Ids y determinismo

Sin `id`, la creación asigna `prefijo + (contador + 1)` con el contador monótono `doc.seq[prefijo]` (`w`, `o`, `s`, `e`, `d`, `n`). El contador nunca retrocede, así que un id borrado **no se reutiliza** (CONTEXT.md: ID estable). Si hay ids explícitos por encima del contador, se salta por encima de ellos. `apply` valida la entrada con el esquema y devuelve `INVALID_OP` con el índice de la operación.

## Validación (`validate`)

Advertencias con código estable, ids ordenados y mensaje en español:

| Código | Qué detecta |
|---|---|
| `OPENING_OUT_OF_WALL` | Vano fuera de su muro (documento construido fuera de `apply`). |
| `OPENING_OVERLAP` | Dos vanos solapados en el mismo muro. |
| `REF_NOT_FOUND` | Vano apuntando a un muro inexistente, o cota con referencia rota. |
| `EQUIPMENT_WALL_CLASH` | Equipo que atraviesa un muro (rectángulo contra muro engrosado). |
| `EQUIPMENT_OVERLAP` | Dos equipos que se superponen. |
| `AISLE_TOO_NARROW` | Pasillo (distancia libre) menor que el mínimo, entre equipos o entre equipo y muro. Por defecto **900 mm**, configurable con `minAisleMm`. Distancia cero (pegado) no cuenta. |
| `DOOR_BLOCKED_BY_EQUIPMENT` | Puerta cuyo hueco se superpone con un equipo. Ventanas y pasos no. |

## Recintos (`detectRooms`)

Caras del grafo planar de los muros: nodos = extremos (agrupados dentro de la tolerancia), aristas = muros (sin `demolish`). Cada cara acotada es un recinto con polígono, muros de contorno, área en mm² y m². El área se mide **al eje de los muros**, no libre; es una cota superior. No se guarda en el documento.

- **Id:** `R:w1|w2|…`, derivado de los muros del contorno (no del orden de cálculo). El nombre (`Recinto N`) sí sigue el orden, que es determinista.
- **Limitación conocida (2026-12-09):** un muro que termina en T sobre otro no crea nodo, así que el recinto no se divide ni se cierra. El test "LIMITACIÓN W10" lo documenta. Se resuelve cuando haya uniones en T.

## Render (`render`)

SVG determinista, coordenadas en mm, eje Y hacia abajo. Capas en orden: `calco`, `muros`, `vanos`, `cenefas`, `equipos`, `cotas`, `notas`. Textos escapados. Números con 2 decimales y sin `-0`.

## Lo que queda fuera de W10

- Levantamiento (`level.set`, perfiles, pendientes) y escena 3D (`scene.*`): A7 y A10.
- Uniones en T y cruces de muros.
- Área libre de recintos (restar espesores).
- Exportación a DXF/GLB y cualquier salida 3D.

## Pruebas

```bash
pnpm --filter @arquiagent/plan-core test
```

Un test por regla. Las propiedades aleatorias usan `fast-check` con `{ seed: 20261209, numRuns: 200 }`. Así son reproducibles.
