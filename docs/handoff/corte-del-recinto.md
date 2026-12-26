# Corte del recinto

En Propiedades, cada recinto tiene «Corte: nombre»: el cielo visto de lado.

- Formas: plano, inclinado, dos aguas y bóveda. Las alturas se arrastran o se escriben.
- Se ven las cenefas (cuánto bajan) y las vigas (desde qué altura), y se corrigen ahí.
- Todo sale como operaciones que ya existían; no cambia el modelo ni la base.
- Si el recinto no tiene nombre (planos leídos de un croquis), toma el de su nota al cambiar el cielo.
- Las alturas que nadie dio van con «≈» y línea cortada.

No hace todavía: dibujar un perfil libre, agregar o quitar quiebres, correr un quiebre de lado, ni leer el corte desde una foto. No se probó en un iPad.

## Leer un corte dibujado (DXF)

En el corte, «Leer un corte dibujado (DXF)»: se leen las cotas verticales que parten del piso y se propone plano, inclinado, dos aguas o bóveda, en azul. Todo con código (`cad_worker/section_read.py` y `lib/section/proposal.ts`), sin IA y sin guardar el archivo.

- Sin cota no hay altura: se pregunta. También si hay dos alturas para el mismo lado, o dos alturas sin una línea de cielo que vaya de una a otra.
- El archivo se analiza en un proceso aparte con tope de memoria y de tiempo.
- Izquierda y derecha son las del dibujo; la propuesta va de izquierda a derecha del plano.
- No lee cenefas ni vigas del corte, ni DWG.
- Probado con cortes dibujados por nosotros, no con uno de la oficina.

Falta: leer una foto o PDF del corte con IA (parte aparte).

## Leer la foto de un corte (apagado)

- Con `NEXT_PUBLIC_AI_SECTION_PHOTO=1` en `.env.local`, y la app levantada de nuevo, el botón acepta también una foto o un PDF (solo la primera página). La pantalla la endereza, la achica y la vuelve a dibujar en JPEG, sin la ubicación ni otros datos del teléfono; va solo al proveedor de IA y no se guarda. El gasto queda en el registro, como `section-photo`.
- La IA solo copia las cotas como están escritas y dice qué forma tiene la línea del cielo. Los números los convierte el código y la propuesta sale de la misma regla que el DXF.
- **Sin medir.** Antes de encenderla: fotografiar los casos de `knowledge/leer-corte/casos.md` en el Mac y comparar.
