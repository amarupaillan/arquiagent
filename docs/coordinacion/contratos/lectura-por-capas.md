# Contrato · Leer el plano por capas, con progreso

Lector ↔ Rendimiento. Encargo 12, parte A. **Acordado por los dos.** Rendimiento dijo que sí el 2026-12-24 con tres puntos, ya incluidos aquí.

## Lo que se midió antes de decidir (`main` e38a0a3, hoja completa, en la nube)

| Plano | Total | Abrir el PDF | Buscar piezas | Muros | Memoria máxima |
|---|---|---|---|---|---|
| Plano A | 24 s | 10 s | 5 s | 3 s | 545 MB |
| Plano B | 20 s | 4 s | 13 s | 1 s | la misma corrida |

- Leer un PDF o un CAD **no usa IA**: son reglas sobre las líneas y las capas del archivo. Costo por plano: 0. Lo que no sabe se corrige con reglas; las guías sirven para los pasos que sí usan IA.
- El archivo se abre entero una sola vez: un PDF no se puede abrir por zonas. Los recortes sirven desde ahí en adelante.
- Los muros se buscan en la hoja completa: un muro cortado en dos zonas es lo que más errores trae y son 1 a 3 s. **Las zonas son para equipos y mobiliario.**

## Pasadas, en orden

| `step` | Qué deja | Por zonas |
|---|---|---|
| `open` | El dibujo y la escala | no |
| `structure` | Muros, puertas, ventanas, pasos, pilares | no |
| `equipment` | Equipos con sus códigos | sí |
| `furniture` | Sillas, mesas, plantas; al final, recintos y preguntas | sí |

Cada pasada recibe lo que dejaron las anteriores y no lo cambia.

## Zonas (Rendimiento)

- `zones(extent) -> list[Zone]`, en `plan_import/zones.py`; máximo 16, con el rectángulo propio (`core`) y el rectángulo con borde (`reach`), en mm. Los `core` cubren la planta sin pisarse.
- El borde es de **5 m**, el lado máximo de una pieza. Así una pieza siempre cabe entera en el `reach` de su zona.
- **Una pieza es de la zona cuyo `core` tiene su centro** (`Zone.owns(point)`). Con esa regla no hay repetidas ni hay que unir nada después.
- El resultado tiene que ser el mismo que leyendo todo junto. Es la prueba del contrato.

## Progreso

El lector llama `tell(event)`; cómo viaja hasta la pantalla es de Rendimiento. `answer(request, tell=None)` sin `tell` hace lo de hoy.

```json
{"step": "equipment", "zone": 3, "zones": 8, "found": {"walls": 42, "openings": 31, "equipment": 57, "furniture": 0}, "ops": [], "pieces": []}
```

- El evento de `open` lleva además `sheet`, el tamaño de la hoja.
- Cada evento sale cuando termina esa pasada o esa zona, no antes.
- Hasta el navegador viaja como NDJSON, una línea por evento (`apps/web/lib/imports/progress.ts`).
- `zone` y `zones` son `null` en las pasadas sin zonas. `found` es el total hasta ahí.
- `ops` y `pieces` traen **solo lo nuevo** y ya vienen en mm, para ir dibujándolo. Es un adelanto: los `id` definitivos y lo que se guarda salen de la respuesta final.
- No lleva porcentaje inventado. Mientras se abre el archivo se dice eso, sin barra.

## Tipos nuevos

- En el esquema: `equipment.place` y `Equipment` suman `group?: "furniture" | "plant"`. Sin `group` es un equipo, como hoy; los planos guardados no cambian.
- En la respuesta: `pieces[].kind` suma `furniture` y `plant`.
- Lo que tenga `group` no es equipo de cocina: no va a la lista de equipos ni a la cotización.
- Lo que no se reconoce no cae en ninguno de los dos por descarte: queda por revisar.

## Quién toca qué

| | Lector | Rendimiento |
|---|---|---|
| Python | `plan_import/read.py`, `pieces.py`, `names.py`, `furniture.py`, los eventos | `plan_import/zones.py`, `child.py`, `__main__.py`, `pdf_import/sandbox.py`, la velocidad de `pdf_source.py` |
| Web | `contract.ts`, `changes.ts`, la revisión | `read-file.ts`, `slow.ts`, la ruta `leer`, la pantalla de carga |
| Esquema | `group` | no |

Orden: Lector sube `tell`, las pasadas y `group` en `lector-por-capas`; Rendimiento parte de ahí.
