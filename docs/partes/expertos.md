# Modelos expertos: qué guía recibe cada llamada a la IA

Encargo 12, parte B (2026-12-24), sobre `main` e38a0a3.

**Cómo se mide y se enciende ahora:** [`medir-expertos.md`](medir-expertos.md).

**Estado:** el mapa está construido y todas las llamadas pasan por él. Ningún modelo recibe hoy algo distinto de antes. `leer-croquis` y `cocina-industrial` quedaron conectadas solo para medir: se encienden cuando la medición lo apruebe. No se ha llamado a ninguna IA.

## Lo principal

1. **De las 8 llamadas a la IA que hoy usa la app, solo una recibe guías:** la orden corta. Las otras 7 trabajan con su instrucción fija y nada más. Hay una novena en camino, en la rama de la mesa, y tampoco recibe.
2. **Dos guías están escritas y no llegan a nadie.** `leer-croquis` y `cocina-industrial` son para leer la foto de un croquis, y `pickSkills` las elige bien, pero el lector del croquis nunca las pide.
3. **Leer un plano de CAD o PDF no usa IA.** `services/cad-worker` (`plan_import`) es puro cálculo con reglas. La IA entra después, solo para nombrar equipos por su texto, y no ve el dibujo. Por eso las sillas leídas como equipos, la isla leída como muro, la ventana y las plantas **no se arreglan con una guía**. Primero hace falta mejorar las reglas o agregar una llamada que mire recortes del plano (parte A del encargo). Esa llamada sí recibiría `leer-plano-*`.

## Llamada → modelo → guías

Modelo: el que trae el código. Las variables del Mac pueden cambiarlo; desde aquí no se ven.

| # | Llamada | Dónde | Modelo (variable) | Guías hoy | Le faltan |
|---|---|---|---|---|---|
| 1 | Leer la foto de un croquis, y las frases que no son cortas | `lib/sketch/read.ts` | Opus 5.5 (`AI_MODEL_SKETCH`); si llega al límite, Sonnet 5.5 | ninguna | `leer-croquis` y `cocina-industrial` con foto; `corregir-plano` sin foto; `cielos-y-cenefas` si los nombra |
| 2 | Segunda mirada a los números del croquis | `lib/sketch/second-look.ts` | Sonnet 5.6 (`AI_MODEL_SKETCH_CHECK`) | ninguna | ninguna: solo copia cifras, y tiene que hacerlo sin saber qué esperar |
| 3 | Orden corta: "córrela 50" | `lib/understand/interpret.ts` | Haiku 5.5 (`AI_MODEL_COMMAND`) | `corregir-plano`; `cielos-y-cenefas` si toca o nombra uno | `maqueta`, si mira la maqueta |
| 4 | Cambiar cómo está hecha una pieza | `lib/understand/component.ts` | Haiku 5.5; el reintento, `AI_MODEL_COMMAND_RETRY` | ninguna | `componentes` |
| 5 | Terminaciones: "el piso gris 20x20" | `lib/finishes/model.ts` | Haiku 5.5 (`AI_MODEL_COMMAND`) | ninguna | `maqueta` |
| 6 | Reconocer un equipo por su foto | `lib/library/identify.ts` | Sonnet 5.6 (`AI_MODEL_LIBRARY`) | ninguna | `equipos-de-cocina`, `equipos-familias` |
| 7 | Nombrar equipos de un plano importado, solo con sus textos | `lib/imports/names.ts` | Haiku 5.5 (`AI_MODEL_COMMAND`) | ninguna | `equipos-de-cocina`, `equipos-familias` |
| 8 | Copiar la foto de un listado de equipos | `lib/imports/code-list.ts` | Sonnet 5.6 (`AI_MODEL_LIBRARY`) | ninguna | ninguna: copia sin interpretar |
| 9 | Resolver lo que nadie entendió | `lib/understand/solve/` (rama de la mesa, aún no en `main`) | escalera: chico y después grande | ninguna | `corregir-plano`; `cielos-y-cenefas` si aplica; `maqueta` |

Además:

- `lib/interpret/` (el lápiz antiguo, Haiku 5.5 y Sonnet 5.5) sigue detrás de `/api/interpret`, pero ninguna pantalla lo llama. No se le pone guía.
- La voz a texto no recibe vocabulario del oficio. El contrato `VoiceProvider` no tiene dónde ponerlo.
- La foto final no usa un modelo de lenguaje. `foto-final` está escrita y espera en el mapa a `photo_review`: una llamada que mire la foto terminada y diga qué se ve falso. No existe todavía.
- `instalaciones` y sus temas esperan a `services`, que tampoco existe. Los temas llegan además a la llamada 4 cuando nombra un desagüe, gas o electricidad.
- Mirar recortes de un plano importado (`plan_crops`, `lib/imports/crops.ts`) ya existe, apagada, con `leer-plano-*`.

## Revisión de los prompts generales

Tamaño aproximado: letras dividido por 4.

| Llamada | Tamaño | Está bien | Qué revisar |
|---|---|---|---|
| 1 Croquis | 2.240 | Medidas, dudas y supuestos muy claros | Repite parte de `leer-croquis` (símbolos, unidades). Al sumar la guía, cada regla queda en un solo lugar. No sabe qué cosas NO son un muro: mesones, barras, islas |
| 2 Segunda mirada | 450 | Una sola tarea | Nada |
| 3 Orden corta | 1.690 | Es el más probado | "Botar" y "borrar" están en el prompt y en la guía: dejar uno |
| 4 Pieza | 1.300 | Ejemplos concretos | Trae medidas supuestas para desagües y ventilaciones sin fuente. Tienen que ir a una guía, con fuente o "por confirmar con el arquitecto" |
| 5 Terminaciones | 1.150 | La lista de materiales sale del código | Nada sobre qué se usa en una cocina industrial |
| 6 Foto de equipo | corto | No adivina la marca | No conoce las familias de equipos: no tiene cómo distinguir una marmita de una olla grande |
| 7 Nombres | corto | Prefiere "no sé" a equivocarse | No conoce los códigos ni las abreviaturas de la oficina. Tampoco puede decir "esto es una silla, no un equipo" |
| 8 Listado | corto | Prefiere saltar una fila | Nada |

Todos los que leen textos de otra persona dicen que son datos y no instrucciones. Eso se conserva.

## El mecanismo

Está en `apps/web/lib/understand/guides.ts`.

- **Un solo mapa**, `GUIDES`, con una entrada por llamada. `now` son las guías que recibe hoy; `trial`, las escritas y sin medir, que solo usan las mediciones; `why`, lo que le falta o por qué no lleva.
- **Una función**, `systemFor`, arma la instrucción: la general primero, siempre igual, y las guías después.
- **El hueco para Lector** es `plan_crops`: la llamada que mirará recortes del plano, con `leer-plano-*`. Ya existe: `lib/imports/crops.ts`.
- **Pruebas que no dejan olvidos** (`tests/understand/guides.test.ts`). Fallan si una llamada a la IA no está en el mapa, si una instrucción sale sin pasar por él, si una carpeta de `knowledge/` no tiene destino o si las guías de una llamada pasan de su tope (`GUIDE_LETTERS`).
- Si falta el archivo de una guía, se avisa en el registro y la app sigue, como antes.

Cómo conectar una guía nueva: `knowledge/INDEX.md`. Falta anotar qué guías y qué versión recibió cada llamada.

## Cómo se mide que una guía sirve

Se compara **la misma llamada, con los mismos casos y el mismo modelo, con la guía y sin ella**. Nada más cambia.

**Casos que trae cada guía nueva, puestos por su dueño:**

- Al menos 6 que hoy fallan y que la guía debería arreglar. Los fallos reales de Amaru van primero.
- Al menos 4 que hoy salen bien y se parecen: así se ve si la guía rompe algo.
- La respuesta correcta se escribe **antes** de medir, y la revisa quien no escribió la guía.
- Un tercio queda en reserva: no se mira mientras se ajusta la guía.

**Cómo se corre:** 3 veces cada caso con guía y 3 sin ella, porque el modelo no contesta siempre igual. Un caso está bien si acierta 2 de 3.

**La guía entra solo si cumple todo:**

1. Arregla al menos la mitad de los casos que fallaban, también en la reserva.
2. No rompe ninguno de los que salían bien.
3. Las respuestas **equivocadas** no suben. Preguntar de más es una falla menor; poner algo que no era, no se acepta.
4. Se informa lo que agrega en tokens, tiempo y costo.

Con tan pocos casos esto detecta mejoras grandes, no diferencias finas. Si queda en duda, se agregan casos; no se repite hasta que dé bien.

**Con qué se mide cada llamada:**

| Llamada | Ya existe | Falta |
|---|---|---|
| 1 Croquis | `evals/sketch/measure.ts`: 24 croquis dibujados con respuesta conocida; `--guides` agrega las guías y `--take` repite | Croquis reales del arquitecto; casos con mesones e islas |
| 3 Orden corta | `evals/ordenes.ts`: 205 frases, con reserva; `--no-guides` corre sin guías | Frases dichas mirando la maqueta, para `maqueta` |
| 5 Terminaciones | `evals/finishes.ts`: 16 frases; `--guides` agrega `maqueta` | Más frases, y una reserva |
| 9 Resolver | `evals/resolver.ts` (rama de la mesa): 30 frases | Correrlo con IA de verdad |
| 4 Pieza | `evals/componentes.ts`: 18 frases, 6 en reserva; corre sin y con `componentes` y dice si entra | Frases reales del arquitecto |
| 6 Foto, 7 Nombres | nada | Todo. Para 7 sirven los textos de Plano A y Plano B, con el nombre correcto puesto por una persona |

Se mide en el Mac de Amaru, con su suscripción: en la nube no hay claves. No tiene costo de API, pero ocupa parte de su límite de uso. La primera medición sería la llamada 1 con `leer-croquis`: 24 croquis, 3 veces, con y sin guía. Son 144 lecturas y a veces una corrección más por lectura; conviene partir con 9 croquis (54 lecturas):

```
node apps/web/evals/sketch/make.ts <fotos>
node apps/web/evals/sketch/measure.ts <fotos> --only a0 --name sin-1
node apps/web/evals/sketch/measure.ts <fotos> --only a0 --name con-1 --guides
```

Después, lo mismo con `--take 2` y `--take 3`, y otros nombres.

## Orden propuesto

1. **El mapa, la función y la prueba.** Hecho.
2. **Conectar `leer-croquis` y `cocina-industrial`** al croquis, apagadas hasta medir. Hecho.
3. **Medir** esas dos en el Mac.
4. **`equipos-de-cocina`** (Catálogo) en las llamadas 6 y 7.
5. **`maqueta` y `componentes`** en 3, 4, 5 y 9: en el mapa, apagadas. Falta que entren las guías corregidas (PR #42) y medir.
6. **`leer-plano-*`**, cuando Lector tenga una llamada que mire el plano.

## `maqueta` y `componentes`: qué revisar antes de medir

Las dos están en el mapa, sin encender: `maqueta` en terminaciones y en la orden corta sobre la maqueta; `componentes` en cambiar una pieza. Al compararlas con los prompts aparecieron estas contradicciones. Maqueta y componentes las corrigió en el PR #42: manda el prompt. **No medir antes de que ese PR esté en `main`:** con dos reglas opuestas el modelo elige cualquiera. Lo que se encontró:

| Guía | Dice | El prompt dice |
|---|---|---|
| `maqueta` | Un material que no está se dice y no se cambia por el parecido | Terminaciones: usa el más parecido y lo dice |
| `maqueta` | `finish.set`, `finish.clear`, `up_to_z` | Terminaciones responde con `changes`, `clear` y `up_to_mm`: nombrar otros campos invita a respuestas inválidas |
| `maqueta` | Repite la lista de materiales | Ya sale del catálogo, siempre al día: conviene borrarla de la guía |
| `componentes` | "La primera" repisa: preguntar si es arriba o abajo | Sin más señas, la primera es la de arriba |
| `componentes` | "Sácale las patas": preguntar de qué se sostiene | Lo más probable se hace, no se pregunta |
| `componentes` | Inclinado o curvo: se dice que no se puede | Un pedido raro se intenta parecido y se avisa en `approx` |

Para medir `componentes`, ya corregida, en el Mac (108 llamadas al modelo chico, más los reintentos):

```
node apps/web/evals/componentes.ts --quiet --out componentes.json
```

**Qué llega a esa IA.** Con un equipo elegido, va primero ahí lo que nombra una parte ("baranda", "panel"), un orden ("la segunda", "la del medio") o dividir la pieza. Mover, girar, borrar y dar medidas siguen por las reglas y la orden corta. Dividir algo que nombra un recinto ("divide el comedor") es un muro. Una palabra que no está en `component-talk.ts` todavía puede perderse: se agrega con su prueba.

## Qué necesita cada chat

- **Lector:** el coordinador decidió usar las dos cosas: reglas para muros y vanos, y una IA que mire recortes para lo que las reglas no saben. Al crear esa llamada, poner su archivo en `plan_crops`. Las palabras de "silla" ya están en las reglas del lector (`plan_import/names.py`): convendría ver primero por qué no actuaron en Plano A.
- **Catálogo:** `equipos-de-cocina` es la que más rinde al principio, porque ya hay dos llamadas esperándola.
- **Maqueta y componentes:** resolver la tabla de arriba y, en `componentes`, traer con fuente las medidas supuestas que hoy están en el prompt de la pieza.
- **Render e Instalaciones:** sus guías no tienen todavía quién las reciba. Conviene definir la llamada antes de escribirlas.

## Sin comprobar

- Qué modelos están puestos en el Mac.
- Cuánto mejora cada guía: no hay ninguna medición hecha.
- Las ramas que no están en `main`, salvo la de la mesa.
