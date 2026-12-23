# Levanta: reconocer equipos y cruzar con el plano real

Diseño de L3 y L4 del plan maestro. 2026-12-23. **Los pasos 1 y 2 están construidos** en `packages/plan-match` (rama `plan-match`), sin pantalla y probados solo con cocinas inventadas. Lo demás es diseño. Los números marcados **[P]** son un punto de partida y se fijan con piezas reales.

**En tres frases.** El modelo exacto de un equipo lo da su placa; la forma y el tamaño solo sirven para descartar. El plano de Levanta se pone sobre el real girándolo y corriéndolo, nunca estirándolo. De cada diferencia se dice cuánto es y qué tan segura es, y el arquitecto decide una por una.

## Qué hay y qué falta

| Ya existe | Dónde | Falta |
|---|---|---|
| Opus nombra cada equipo, y tiene orden de no escribir marca ni modelo si no los lee | `scan-model/src/prompt.ts` | Una foto de cerca de la placa: las fotos al caminar son para la forma |
| Comparar las proporciones de un equipo con las de su ficha, sin saber la escala | `scale-engine/src/proportions.ts` | Buscar en toda la librería, no contra un solo producto |
| Marca, modelo, producto de la librería y quién lo confirmó | tabla `levanta.item` y `confirm_item` (migración sin aplicar); `EquipmentV2` | La pantalla para confirmar. Año, número de serie y fuente ya tienen columna, apagada |
| Levanta pasa a plano, con el error de cada medida | `apps/web/lib/surveys/convert.ts` | Ponerlo sobre un plano que ya existe |
| Comparar dos versiones de un mismo plano, en palabras | `plan-core/src/compare.ts` | Empareja por número de pieza. Entre Levanta y un plano ajeno no calza ninguno: hay que emparejar por posición |

# Parte 1 · Reconocer equipos (L3)

## Cuánto se puede afirmar

| Nivel | Qué se vio | Qué dice la app | Queda como |
|---|---|---|---|
| **1. Exacto** | La placa, con marca y modelo que están en la librería | «Es un Rational iCombi Pro 10-1/1. Lo leí en la placa.» | Propuesto, con su ficha y su 3D |
| **2. Exacto, sin ficha** | La placa, pero no está en la librería | «Es un Unox … No tengo su ficha. ¿La busco?» | Marca y modelo, con el tamaño escaneado |
| **3. Entre varios** | El logo, el tipo y el tamaño | «Es un horno Rational. Puede ser uno de estos dos.» | Elige la persona, o saca la placa |
| **4. Solo el tipo** | Forma y tamaño | «Es un horno combinado de unos 85 cm de ancho.» | Genérico, con el tamaño escaneado y `provisional` |

**La regla:** sin placa, nunca se afirma un modelo. Muchos equipos de marcas distintas comparten el mismo tamaño, porque siguen el de las bandejas. El tamaño descarta; no identifica.

## Los pasos

1. **Pedir la placa.** Al terminar la vuelta, la app muestra los equipos que vio y pide una foto de cerca de cada placa. Se puede saltar.
2. **Leerla.** Haiku, y Sonnet si Haiku no está seguro, como ya dice el plan. Devuelve marca, modelo, serie y fecha **tal como están escritos**, o nada.
3. **Buscar en la librería, con código.** Primero marca y modelo iguales, sin contar mayúsculas, espacios ni guiones. Si no hay, los parecidos se ofrecen, pero no se eligen solos: una letra de más puede ser otro equipo.
4. **Descartar por tamaño.** Se comparan las proporciones y, si la escala es real, también las medidas. Se descarta lo que se aleja más de 3 veces el error del escaneo **[P]**.
5. **Buscar contradicciones.** Si la placa dice un modelo y el tamaño no calza, se pregunta: puede ser la placa del equipo de al lado, o dos equipos juntos en un mismo bulto.
6. **La persona confirma.** Recién ahí se guarda el producto en `levanta.item`.

**Una trampa que hay que evitar.** Si el horno dio la escala, su tamaño no puede servir después para confirmar que es ese horno: siempre va a calzar. En ese caso valen solo las proporciones y las medidas de otra referencia.

## El año

Sale de un solo lugar seguro: **la fecha escrita en la placa**. Si solo hay número de serie, se guarda y el año queda «sin dato», salvo que el fabricante publique cómo leerlo y esa página quede anotada como fuente. Por la forma no se calcula nunca. Lo más que se puede decir sin placa es desde y hasta cuándo se vendió el modelo, si la ficha lo trae.

## Los 120 de la lista

El cruce sirve recién cuando los equipos de las cocinas que se visitan estén en la librería, y la lista de 120 todavía es una propuesta: en 112 «de los más usados» es criterio nuestro. **Levanta la corrige:** cada placa que no se encuentra queda anotada, y esa cuenta dice qué modelos hay de verdad en las cocinas de Techline.

# Parte 2 · Cruzar con el plano real (L4)

## Cómo se pone uno sobre otro

Todo con código, sin IA.

1. **Mismas reglas.** Levanta mide por dentro de los muros; el plano guarda el eje. Se comparan **caras interiores**, con los recintos que ya calcula `interiorRooms`.
2. **Elegir el recinto.** El plano puede tener treinta. La persona toca cuál recorrió, o la app propone los que se parecen en forma y superficie.
3. **Probar calces.** Se toma cada muro largo de Levanta con cada muro largo del recinto, y de cada pareja sale un giro y un corrimiento.
4. **Quedarse con el que mejor calza,** mirando muros, puertas, ventanas y pilares. Los equipos pesan menos, porque se mueven.
5. **Afinar** con los muros que calzaron. Los que no, quedan fuera de la cuenta: son justo las diferencias que se buscan.

**Nunca se estira ni se da vuelta como espejo.** Si Levanta sale parejo 4% más grande, eso es un problema de escala y se dice: «Todo me da 4% más grande que el plano. ¿Reviso la medida que usamos?» Estirarlo escondería el error.

**Cuando hay más de una respuesta.** Una pieza rectangular calza igual de bien girada media vuelta, y una cuadrada, en cuatro posiciones. Deciden las puertas y ventanas. Si aun así dos calces quedan parejos, se muestran los dos y la persona toca el correcto.

## Qué cuenta como diferencia

Depende de lo segura que sea cada medida:

- **Hasta 2 veces el error de las dos juntas:** calza. No se muestra.
- **Entre 2 y 3 veces:** «puede ser». Va en una lista aparte, con la medida que conviene tomar con huincha.
- **Más de 3 veces [P]:** diferencia.

| Diferencia | Cómo se dice | Qué propone |
|---|---|---|
| Muro corrido | «Este muro está 12 cm más adentro que en el plano.» | Moverlo |
| Vano que no está, o en otro lugar | «En el plano no está esta puerta.» | Agregarlo o correrlo |
| Equipo que no está en el plano | «Hay un refrigerador que el plano no tiene.» | Agregarlo, con lo que se sepa de él |
| Está en el plano y no se vio | «El plano muestra una campana y no la vi.» | **Nada solo.** Pregunta si no está o si quedó tapada |
| Alto, instalaciones | «El plano no dice el alto. Medí unos 2,60 m.» | Completarlo, con su error |

**«No lo vi» no es «no está».** Un muro o equipo que ninguna foto miró no cuenta como diferencia. Se sabe con `sees`, que ya guarda qué se ve en cada foto.

## Quién gana

1. **Láser o huincha** le gana a todo.
2. **La cámara no le gana a una cota escrita en el plano:** se muestran las dos y decide el arquitecto.
3. **Lo que el plano no dice** se completa con Levanta y queda como supuesto, con su error.

Un plano puede ser de lo que se **va a construir**, no de lo que hay. Ahí una diferencia no es un error. Por eso se pregunta una sola vez, al empezar: «¿Este plano muestra lo que hay hoy o lo que se va a hacer?»

## Cómo sale el plano completo

Cada diferencia aceptada se vuelve una operación que ya existe (`wall.move`, `opening.add`, `equipment.place`, `fact.set`…). `plan-core` las valida y salen como **una propuesta en azul** sobre una versión nueva. El original no se toca. Se acepta de a una o todas las de un mismo tipo, y cada pieza agregada recuerda de qué escaneo vino.

# Para construirlo

| Paso | Qué | Terminado cuando |
|---|---|---|
| **1** | Calzar dos plantas, con código | En piezas inventadas y giradas al azar, encuentra la posición, y **avisa** en todas las que tienen más de una respuesta |
| **2** | Lista de diferencias y propuesta | Se borra una puerta, se corre un muro y se agrega un equipo a propósito: salen esas tres diferencias y ninguna más |
| **3** | Foto y lectura de la placa | De 30 placas reales, ninguna marca o modelo equivocado se da por seguro. No leerla está permitido |
| **4** | Buscar en la librería y confirmar | Cada equipo de una cocina real queda en su nivel correcto, y ninguno sin placa dice un modelo |

**Los pasos 1 y 2 no dependen de nadie:** ni de la librería, ni de fotos, ni de permisos, y se prueban con planos inventados. El 3 necesita permiso para mandar fotos a la IA. El 4 necesita la librería con equipos.

**Dónde iría.** Los pasos 1 y 2, en un paquete nuevo, `packages/plan-match`, que usa `plan-core` sin cambiarlo. La pantalla, en Levantamientos. **Base y formato:** `levanta.item` ya tiene año, serie y fuente del año en la migración, que todavía no se aplica. Están apagados: la app no puede escribirlos hasta que Amaru decida. Un año sin fuente no entra. Falta sumarlos a `EquipmentV2`.

# Lo que decide Amaru

1. **Mandar fotos de placas a la IA.** Es parte del permiso de fotos que sigue abierto. Una placa trae el número de serie del equipo del cliente.
2. **Guardar el número de serie.** Sirve para garantía y repuestos. Propuesta: sí, visible solo para Techline y nunca en lo que se entrega al cliente.

# Lo que puede salir mal

- **El error del escaneo real todavía no se conoce.** Probado con cocinas inventadas y un muro corrido 20 cm: con hasta 2,5 cm de error lo encuentra siempre; con 5 cm, seguro en dos de cada tres; con 10 cm, en uno de cada cinco. Por eso la prueba con un celular ([`prueba-real.md`](prueba-real.md)) va antes que construir los pasos 3 y 4.
- **Un equipo tapado o pegado a otro** sale como un solo bulto. Opus puede partirlo, pero eso se probó una sola vez, con la cocina inventada.
- **Placas atrás o abajo del equipo,** donde no se llega con el celular. Quedan en el nivel 3 o 4, y está bien.
- **Un plano mal leído** (de un PDF) se parece a una diferencia de verdad. Antes de cruzar se muestra qué quedó dudoso al importarlo.
