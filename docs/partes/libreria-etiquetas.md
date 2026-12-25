# Librería: etiquetas y componentes propios

Rama `maqueta-edicion-libre`. Pedido de Amaru del 2026-12-22. Las partes de una pieza están en `docs/partes/componentes-editables.md`; las rutas, en `docs/partes/libreria-contrato.md`.

## Etiquetas

La etiqueta sale del origen del producto. Nadie la elige en la pantalla.

| Etiqueta    | Se ve                      | Regla                                                                              | Qué se le cambia en la librería                                                      |
| ----------- | -------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `certified` | Original Unox, con candado | `source_key` parte con `web:`, tiene marca y su dirección es la de ese mismo sitio | nada; si la página no decía las medidas, se completan una vez                        |
| `file`      | Modelo 3D                  | cualquier otro producto guardado: Poly Haven, o una página que no dice la marca    | nada si dice una marca o no se sabe de quién es; nombre y medidas si es de uso libre |
| `own`       | Propio                     | `source_key` parte con `own:` y lo hizo una orden de una persona                   | el nombre                                                                            |
| `ai`        | Generado por la IA         | `source_key` parte con `own:` y salió de una lectura de la IA                      | el nombre                                                                            |
| `base`      | Genérico                   | piezas de muestra; están en el código y no en la base                              | nada                                                                                 |

- La regla está dos veces, igual: `tagFor` en `apps/web/lib/library/tags.ts` y `private.catalog_tag` en la migración. Si cambia una, cambia la otra.
- En el plano, `certified` y `file` llevan `catalog_id` y quedan bloqueados. `own` y `ai` llevan `library_id` y siguen como dato por confirmar.
- **Lo que la etiqueta no garantiza:** la marca es la que dice la página, en un sitio que la persona permitió. Una tienda permitida que declare la marca también queda como certificada.

## Qué se puede editar

Pedido de Amaru del 2026-12-24: un equipo de marca es un original y no se modifica. Lo decide `standingOf` (`lib/library/tags.ts`) con la etiqueta, la marca y el nombre. No hay columna nueva en la base.

| Se ve                                        | Cuándo                                                                                          | ¿Se edita?                            |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------- |
| Original Rational, con candado               | tiene marca, venga su ficha del fabricante (verde) o de un distribuidor (gris)                  | no                                    |
| Origen por confirmar, con candado            | un archivo que no dice de quién es, o algo "propio" que nombra una marca conocida (`brands.ts`) | no                                    |
| Propio, editable · Hecho por la IA, editable | lo demás de `own` y `ai`                                                                        | sí, en el plano                       |
| Modelo libre                                 | formas CC0 de Poly Haven                                                                        | nombre y medidas; el material, entero |
| Genérico, editable                           | piezas de muestra                                                                               | sí, en el plano                       |

- **En la librería** no se le cambia el nombre ni las medidas. Si la ficha no las traía, se completan una vez.
- **En el plano** no se le cambia forma, partes, medidas ni material. Se mueve, se gira, se quita, se cambia por otro modelo o se copia. La copia pierde la marca (`halfOriginal`): nada puede llamarse Rational sin serlo.
- **Un equipo de marca leído de un plano** ("Horno Rational", sin producto detrás) no se guarda como pieza propia. En el plano se corrige su medida, porque se leyó y puede estar mal; su forma y su material no se cambian.
- La base cuida sola lo que viene del sitio del fabricante. Lo de distribuidores lo cuida la app.

Antes, los equipos con ficha de distribuidor (44 de los 120 más usados) se podían cambiar.

## Cuándo dos componentes son el mismo

Mismo tipo, mismas medidas al milímetro, mismo montaje y mismas partes. `componentKey` (`lib/library/own.ts`) lo resume en una huella que se guarda en `source_key` como `own:<huella>`. Esa columna es única por organización: dos guardados a la vez dejan uno.

- No cuentan: el nombre de las partes, las notas (`approx`), lo vacío, el orden ni el lugar en el plano.
- Cuentan también los quemadores, tazas y puertas que dice el nombre, porque de ahí sale el dibujo.
- De algo sin forma conocida cuenta además cómo se llama.

## Cuándo se guarda solo

Al **aceptar** una propuesta: con "Está bien", al seguir corrigiendo o al exportar. No al proponer ni al deshacer. Se guarda cada equipo que la propuesta agregó o cambió, si tiene forma conocida o partes propias, y no hay uno igual. No se guarda un producto de verdad, algo que solo se movió, una genérica tal cual, ni lo que se puso desde la librería sin cambiarlo.

- Otra medida u otra parte es un producto **nuevo**. El anterior no se toca: puede estar en otro plano.
- `own` si la propuesta viene de una orden (`details.order`: un botón o una frase); `ai` si la leyó la IA de un croquis o un mensaje. El primero que lo guarda le pone la etiqueta.
- Si la librería falla, el plano se acepta igual y queda en consola `library_keep_failed`.
- Solo guardan `architect` y `admin`, que son quienes dibujan.

## Primero la librería

`matchLibrary` (`lib/library/match.ts`) mira la librería antes de dejar una propuesta de la IA, y "agrega un…" usa la misma búsqueda. Calza lo que es del mismo tipo y mide lo mismo con ±20 mm; el alto, si se dijo.

1. El propio idéntico. 2. El propio que ya está en este plano. 3. El propio guardado más recientemente. 4. El original de marca, si es el único; con dos, queda genérica.

- No se guarda cuándo se usó cada uno: "el más reciente" es el que está en el plano o el último guardado.
- Un propio toma la medida que dijo o dibujó la persona. Si era supuesta, la del componente.
- Uno de marca va con las medidas de su ficha. Si con ellas algo deja de caber, la pieza queda como venía.
- "Un mesón" a secas es el de siempre, no el último de 3 m.
- La propuesta lo dice: "Usé «X» de su librería".

## Bloqueo

`lockedAnswer` (`lib/library/locked.ts`) da el aviso y las salidas: hasta dos modelos del mismo tipo que caben en ese lugar, y "Hacer una copia propia editable", con el cambio pedido ya hecho si se puede.

## Migración pendiente

`20261222170000_library_tags.sql` agrega `tag`, `component` y `build` a `catalog_item`, pone la etiqueta a lo guardado y hace que la base cuide el bloqueo. **No está aplicada.** Sin ella la app funciona: la etiqueta se calcula, y los componentes propios no se guardan (en consola, `library_not_migrated`).

1. Tiene que estar aplicada la papelera (`20261222140000`).
2. Abrir el SQL Editor de Supabase, pegar entero `supabase/paquete/etapa-0-aplicar.sql` y tocar **Run**. Trae también la cotización.
3. Tiene que responder `LISTO: 17 migraciones aplicadas`.

Es todo o nada. Para volver atrás, `supabase/paquete/etiquetas-deshacer.sql`; se niega si ya hay componentes guardados.

**Cuentas de proveedores:** su fecha reservada, `20261222150000`, es anterior a esta. Si las etiquetas se aplican primero, esa migración necesita una fecha posterior a `20261222170000`. Antes de las etiquetas va `cotizacion-aplicar.sql`.
