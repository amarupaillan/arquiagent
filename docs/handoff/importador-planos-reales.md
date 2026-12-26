# Importador: los dos planos reales, a hoja completa

2026-12-23. Rama `claude/focused-shannon-ujd3jr`, sobre `claude/nifty-sagan-v4eh6o`. Solo toca `services/cad-worker` (`plan_import`) y sus pruebas.

| Hoja completa, sin elegir zona         | Antes (612c550)             | Ahora                                                                                        |
| -------------------------------------- | --------------------------- | -------------------------------------------------------------------------------------------- |
| Plano A                                | Pedía la escala             | 1:75 (12 de 15 cotas); 93 muros, 30 puertas, 19 ventanas, 12 pasos, 18 pilares, 248 equipos  |
| Plano B                                | 1:75, solo el ala izquierda | 1:75 (52 de 60 cotas); 138 muros, 28 puertas, 37 ventanas, 18 pasos, 18 pilares, 206 equipos |
| Tiempo del proceso acotado, en la nube | Plano A 31 s                | 22 a 25 s cada uno (tope: 110 s)                                                             |

`proposedFrom` acepta las dos lecturas: el plano se puede crear. No se probó en el iPad ni contra Supabase.

## Qué se arregló

- **Recorte del PDF.** Plano A trae muros recortados que no se ven ni se imprimen; ya no se leen.
- **`SE CONSTRUYE` es muro.** Ahí dibuja la oficina los tabiques nuevos. La capa de estructura también puede ser cara de muro.
- **Escala con dos dibujos en la hoja.** Manda el que más mide sobre el papel; no cuentan los números de la grilla.
- **Alas separadas.** Un grupo de muros a menos de 2,5 m del plano, o dentro de su contorno, es del mismo plano.
- **Puertas con arco segmentado**, que salían como paso.
- **Pilares** dibujados en la capa de los muros.
- **Muros dibujados por tramos**, que se tomaban por línea segmentada.

## Puntaje contra lo que se ve en la hoja (encargo 02)

Se anotó a mano, mirando cada PDF, dónde hay muros, vanos y pilares. También los códigos de equipo, revisando a ojo que no quedara ningún globo sin contar: cada código debe quedar en una pieza a menos de 50 cm.

|         | Muros           | Vanos           | Pilares | Equipos con su código |
| ------- | --------------- | --------------- | ------- | --------------------- |
| Plano A | 58 de 62 (94 %) | 49 de 52 (94 %) | 9 de 9  | 239 de 263 (91 %)     |
| Plano B | 74 de 80 (92 %) | 32 de 35 (91 %) | 1 de 1  | 186 de 202 (92 %)     |

Lo que sobra (el lector lo puso y no está anotado): Plano A, 2 muros, 7 vanos y 1 código; Plano B, 5 muros, 13 vanos y 2 códigos. Además hay 26 y 31 equipos sin código, que pueden ser de verdad y no se juzgan.

Hasta el 23-12 los códigos se contaban con la misma función del lector (`find_codes`). Al contarlos aparte aparecieron tres que se saltaba por ir con letra más chica (L11 dos veces y L30); ya los lee.

Un muro deducido de las líneas de una ventana, o supuesto donde solo hay una puerta, sale `assumed` con su motivo, también si alarga uno dibujado: 19 en Plano A y 19 en Plano B.

Antes de los arreglos de vidrios, puertas y pasos: muros 85 % y 79 %, vanos 73 % y 58 %.

- Comando, desde `services/cad-worker`: `uv run python -m tests.plan_import_real_score plano.pdf verdad.json`. Dice por zona qué falta y qué sobra. Los dos `verdad.json` son de planos de clientes: no van a git.
- La lista cubre las zonas de cocina, no la hoja entera, y la anotó la misma sesión que escribió el lector. Al revisar los fallos contra la hoja se corrigieron tres anotaciones: una ventana tapiada, una puerta anotada dos veces y dos ventanas anotadas como una.
- "Equipo bien" es que el código está en su pieza. El **tipo** no se sabe: ninguna de las dos hojas trae el listado, y un mismo número no es siempre lo mismo. Sale como "Equipo K23" y se pregunta. Al ponerle nombre a uno, lo toman los que llevan el mismo código.
- Lo escrito que no se pudo unir a una pieza sale en `questions` (35 en Plano A, 48 en Plano B), una vez por texto.

Nuevo en el lector: fachadas y mamparas de vidrio, muro con forro, muros diagonales cortos, puertas entre pilares, de hojas desiguales y correderas, pasos con cortina de aire, y escaleras y ascensores que ya no salen como equipos.

## Traba para usarlo: el dibujo tarda más de medio minuto

`planDrawing` (`packages/plan-core`) tarda 34 s con Plano B y unos 70 s con Plano A, en la nube. La pantalla de revisión lo llama en cada corrección. El 99 % se va en `placeLabels` (`labels.ts`, `cheapest` y `hits`), que compara todos los textos con todos. Leer el archivo toma 25 a 31 s; aplicar las piezas, 0,01 s. Pedido hecho en `coordinacion/pedidos.md`.

## Las preguntas se contestan en la misma pantalla

Lo escrito que el lector no pudo unir a una pieza sale de a una pregunta, bajo el plano. El plano se acerca al texto, lo encierra en un círculo y pinta el equipo que ofrece. Las respuestas posibles:

- **Es el equipo de al lado**, o **es otro equipo** y se toca en el plano. Un texto le da el nombre; un código se suma a sus pistas y el equipo sigue por revisar.
- **Es un equipo que falta.** Se pone en cada lugar donde está escrito, de 60 × 60 cm. Esa medida es inventada: queda por revisar.
- **Dejarlo escrito en el plano** (solo textos) o **no hace falta**.

Una respuesta vale para todas las veces que está ese texto. Lo que no se contesta queda en los avisos de la propuesta: nada se pierde. Las respuestas viajan en `Changes.answers` y las aplica `answered` (`lib/imports/answers.ts`), igual en la vista previa y en el servidor.

Los equipos con el mismo código aparecen una sola vez en la lista ("Equipo M5 · hay 8"), con nombres para elegir de un toque. Si ya nombró otro con el mismo número, ese nombre sale primero, pero no se pone solo.

## La ficha de equipos

El cuadro que dice qué equipo es cada número. Si viene dibujado en la misma hoja, fuera de la planta, el lector lo encuentra (`plan_import/table_in_plan.py`) y la pantalla ofrece usarlo; no lo aplica solo. Con su título de columna, trae también marca, modelo, cantidad y medidas, y la pantalla dice qué cantidades no cuadran con el plano (`lib/imports/sheet.ts`). La marca, el modelo y las medidas todavía no se usan: falta mostrar el calce con la librería (`matchRow`) y guardar la ficha con la revisión.

Si el plano trae códigos, la pantalla también deja subir la ficha aparte: PDF con texto, Excel (`.xlsx`), CSV o foto. Al leerlo nombra los equipos que calzan y dice tres cosas: qué códigos del plano no están en el listado, cuáles del listado no se encontraron en el plano y cuáles salen con dos nombres distintos.

- PDF, Excel y CSV se leen con código (`plan_import/code_list.py`) y esos nombres quedan resueltos. La foto la lee la IA (`lib/imports/code-list.ts`) y sus nombres quedan por revisar.
- La columna del nombre se reconoce por su título ("Descripción", "Equipo"…) o porque es la única con palabras. Si puede ser la marca o la zona, la pantalla pregunta cuál es, con ejemplos.
- Un segundo listado reemplaza los nombres que puso el primero. Nunca pisa uno que escribió la persona.
- Un código sin letra ("23") vale para todas las zonas; si está el completo ("K23"), manda ese. Con varios códigos juntos, el nombre se pone solo si se saben todos.
- Al leer otra página, zona o escala hay que subirlo de nuevo.
- Probado solo con listados inventados. No hemos visto uno real de Techline, y la foto se probó con una IA de mentira.

## Mobiliario, plantas y ventanales

El lector separa tres capas y las avisa en orden: muros y vanos, equipos, y mobiliario. No usa IA.

- **Sillas** (`plan_import/furniture.py`): por su forma. Un respaldo recto o curvo con los dos lados del asiento, o una estrella de cuatro patas o más.
- **Mesas:** un rectángulo o un círculo sin código ni nombre, con sillas que lo miran. Una de más de 5 m va en tramos.
- **Plantas:** solo por el nombre de la capa ("PAISAJISMO", "VEGETACIÓN"…). Un arbusto pegado a un árbol sale junto con él.
- **Ventanales** de más de 6 m: van en paños. El tramo del mismo muro donde no hay nada dibujado queda como paso por revisar.

En uno de los dos planos reales encuentra todas las sillas que anuncia la lámina del comedor. Las sillas y plantas no se cotizan, no cuentan como estorbo en los pasos de la cocina y no llevan nombre escrito en el plano. Falta probar cuánto pesan en el iPad y qué forma toman en la maqueta.

## Lo que falta en el lector

- Muros inclinados cortos con una puerta en la esquina, y algún tabique o paso corto entre dos recintos. Sobran tres muros delgados, que son el contorno de un mueble.
- Campanas (K200, K250, R200…) y máquinas chicas sobre un mesón: su código sale como pregunta.
- Dos plantas distintas a menos de 2,5 m una de la otra se leerían juntas: ahí sirve "Leer solo una parte".
- Los textos recortados del PDF se siguen leyendo.
- Sin probar: iPad y Supabase reales. La app sí acepta las dos lecturas completas (`Reading` y `proposedFrom`).

Los PDF son de clientes y no van en esta rama. Cada falla tiene su prueba con un dibujo inventado en `tests/test_plan_import_real.py` y `tests/test_plan_furniture.py`.
