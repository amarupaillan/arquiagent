# packages/ops-schema

Contrato de operaciones del plano (W10, A3). Define las entidades y la unión `Op` con Zod 4, exporta el JSON Schema y genera los modelos Pydantic para Python. Todo en mm.

## Qué contiene

- `src/limits.ts`: límites de validación (espesor 10–1000 mm, vano 300–6000 mm, coordenadas ±1 km, etc.). Cambiar un límite cambia el contrato.
- `src/primitives.ts`: `Id` (no vacío, máximo 64, nunca `__proto__`), `Pt`, `Vec`, `Size`, `Ref`, `WallKind`, `OpeningType`, `Swing`, `DimensionAnchor`.
- `src/entities.ts`: `Wall`, `Opening`, `Space`, `Ceiling`, `Soffit`, `Equipment`, `Element`, `Attach`, `Dimension`, `Note`, `Room`, `Underlay`, `Fact`.
- `src/ops.ts`: la unión `Op` (discriminador `op`, todas las variantes en modo estricto) y `OP_NAMES`.
- `src/json-schema.ts`: `buildOpJsonSchema()`, JSON Schema draft 2020-12 determinista.
- `schema/op.schema.json`: JSON Schema commiteado. Lo regenera el script.
- `python/`: paquete `arquiagent-ops` con `models.py` generado (Pydantic v2) y su test.
- `scripts/export-schema.ts`: escribe el JSON Schema y llama a `arquiagent_ops.codegen`.

## Operaciones

Las 15 de A3, más `soffit.delete`, `dim.delete` y `note.delete` (ver desviaciones): `wall.add`, `wall.delete`, `wall.mark_demolish`, `wall.move`, `wall.set`, `opening.add`, `opening.set`, `opening.delete`, `soffit.add`, `equipment.place`, `equipment.move`, `equipment.remove`, `dim.add`, `dim.set`, `note.add`.

Del plano v2 (2D y 3D con el mismo documento): `space.add/set/delete`, `ceiling.add/set/delete`, `element.add/set/delete`, `level.set`, `soffit.set`, `equipment.set`, `opening.move` y `fact.set`. Instalaciones y desniveles: `service.add/set/delete` y `floor_level.add/set/delete`; lo que necesita un equipo va en `equipment.set` (`needs`). `opening.add`, `soffit.add` y `equipment.place` aceptan los campos opcionales nuevos.

**Parches (`*.set`).** Un campo que no viene no cambia. Un campo opcional se borra con `null` explícito. Un campo obligatorio no acepta `null`. El parche vacío se rechaza. `equipment.set` no acepta `provisional`: sale de tener o no `catalog_id`.

### Desviaciones de A3 (para revisión)

A3 pide "exactamente estas operaciones". W10 necesitó cambiar tres cosas para que `invert` pueda deshacer cada operación:

1. **Tres operaciones de borrado nuevas: `soffit.delete`, `dim.delete` y `note.delete`.** Sin ellas no hay inversa de `soffit.add`, `dim.add` ni `note.add`, y el criterio de aceptación ("`apply` seguido de `invert` devuelve el documento original, para cada operación") no se cumple.
2. **`id` opcional en las operaciones de creación** (`wall.add`, `opening.add`, `soffit.add`, `equipment.place`, `dim.add`, `note.add`). Sin `id`, `apply` asigna `prefijo + (contador + 1)`, por ejemplo `w1`, `w2`; el contador no se reutiliza hacia adelante. Con `id` la entidad se crea con ese identificador exacto: así la inversa restaura lo borrado con el mismo id.
3. **Campos opcionales en la creación:** `offset` y `value_override` en `dim.add`, `stroke_ids` en `note.add`, `footprint` en `equipment.place`.
   Para revisión del dueño (no resueltas): las desviaciones 1 a 3, `Underlay.size` (`{w,h}` en mm, fuera de la tabla de A3) y la exclusión de muros `demolish` en el contorno de recintos (decisión de producto pendiente).

La decisión queda registrada aquí y no en `docs/DECISIONS.md` (solo lectura para W10). Conviene que el dueño la confirme y, si la acepta, la registre como D-nueva.

### Fuera de W10

- Operaciones de escena (`scene.*`): pendientes de A10.
- Operaciones de `underlay`: A3 no las define. Los calcos existen en el documento pero no los cambia ninguna operación.

## Generar y verificar

```bash
pnpm --filter @arquiagent/ops-schema export:schema   # regenera schema/ y python/arquiagent_ops/models.py
pnpm --filter @arquiagent/ops-schema test            # Vitest: esquemas, límites, JSON Schema commiteado
uv run pytest packages/ops-schema/python/tests       # Pydantic: validez, unidades, claves extra, models.py commiteado
```

Los tests de Vitest comparan `schema/op.schema.json` byte a byte con su regeneración. El test de Python compara `models.py` con `render_models()`. Si cambia el esquema y no se regenera, CI falla.

## Límites de Pydantic

Las reglas que el JSON Schema no expresa (coherencia entre campos, "parche no vacío" más allá de `minProperties`, longitud cero de un muro) viven en TypeScript (`plan-core`). Pydantic valida tipos, rangos, enumeraciones y claves extra.

## Versiones fijadas

Zod 4.6.7 (exacta). Ver `versions.lock.md`, sección W10.
