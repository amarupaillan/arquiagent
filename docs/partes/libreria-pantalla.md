# Parte: pantallas de la librería y del buscador de equipos

Área: app. Encargo de Amaru del 2026-12-22 (tres chats, tres ramas). El servidor ya existía:
[contrato](libreria-contrato.md). Sin migraciones.

## Pantallas

| Ruta                | Qué hace                                                                                                               |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `/libreria`         | Lo guardado y las piezas genéricas: buscar por texto, filtrar por familia o por confirmar                               |
| `/libreria/[id]`    | Ficha: foto o dibujo, origen y licencia, medidas (corregir y confirmar), en qué planos está, ponerlo en uno, quitarlo   |
| `/libreria/buscar`  | Buscador: por nombre, hablando o con una foto. `?q=` llena la caja sin buscar; `?plano=` recuerda a qué plano volver    |
| `/planos/[id]`      | Botón **Equipos**: lista al lado del plano o de la maqueta. `?equipo=<producto>` llega con ese producto listo para poner |

## Criterios

1. Sin `FIRECRAWL_API_KEY`, el buscador dice qué clave falta y dónde se pone, y sigue sirviendo con Poly
   Haven, la librería y las piezas genéricas.
2. Nada se guarda sin que la persona elija, revise nombre y medidas, y apriete Guardar. Queda «por
   confirmar».
3. Un sitio nuevo no se lee hasta que la persona lo permite. Abrir el buscador con `?q=` no gasta.
4. Lo que no es foto del producto dice «Dibujo, sin foto». Las medidas genéricas dicen «supuestas».
5. Un equipo se pone arrastrándolo, o tocándolo y después tocando dónde va; con teclado, «Al medio». Se
   ve su sombra: azul si cabe, roja si no, y por qué.
6. Lo puesto queda como propuesta azul. El servidor busca el producto y calcula las órdenes de nuevo: de
   la pantalla solo recibe producto, lugar e id de la pieza.
7. Quien solo mira ve la librería y las fichas, pero no busca, no cambia ni pone equipos.

## Quién no puede

Las rutas del servidor ya exigen `withDrawer`. La pantalla además esconde los botones y manda
`/libreria/buscar` a `/libreria`.

## Detalles que conviene saber

- Los dibujos de `public/equipos/` se hacen con `scripts/equipment-thumbs.ts` (scene-render, sin GPU).
- Los resultados de una búsqueda viven en memoria de la página: ir a una ficha y volver no los pierde;
  recargar, sí.
- Una pieza que queda entera dentro de otra se acepta (regla de `plan-core`, para el lavaplatos en el
  mesón). Por eso dos equipos iguales pueden quedar uno justo encima del otro.
- La conversación del plano muestra «Puse: …» por cada equipo.

## Probado y no probado

Probado: pruebas de `tests/library-ui`, y en Chromium con los datos de demostración (computador, tamaño
iPad y teléfono), con y sin la clave. **No probado:** Firecrawl de verdad, reconocer una foto con la IA
real, y arrastrar con el dedo o el lápiz en un iPad real.
