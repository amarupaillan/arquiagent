# F · Dónde corre la reconstrucción sin arrendar GPU por uso

Pedido de Amaru, 2026-12-22 22:20: «que podamos usar algún otro servidor que no sea Modal o alguna manera de que sea más eficiente para no tener que estar arrendando Modal cada vez que se use la app. Quizás en el mismo celular […] o quizás en puro VPS simple».

Investigación con fuentes oficiales y **una** recomendación. No escribe código, no instala ni contrata nada. Queda en `docs/levanta-v2/donde-corre.md`.

- **AC-F1** En el teléfono: qué se puede de verdad con ARKit y ARCore (posiciones en vez de COLMAP), profundidad de una sola foto con Core ML o TFLite, memoria, batería, y qué exige eso de Expo Go.
- **AC-F2** En el Mac de Amaru (M2, 8 GB): COLMAP en CPU y modelos de profundidad con MPS o Core ML.
- **AC-F3** En un VPS de solo CPU con costo mensual fijo: COLMAP con 60 a 150 fotos, y si MapAnything u otro modelo con licencia comercial corre sin GPU.
- **AC-F4** Si algo pide GPU sí o sí: la opción fija más barata frente a pagar por uso, con el número de escaneos al mes en que conviene cada una.
- **AC-F5** Licencia de uso comercial de cada pieza, código y pesos por separado, con su enlace.
- **AC-F6** Cada tiempo dice si es medido por otro, con qué máquina, o si es una estimación.
