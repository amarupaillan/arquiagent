# Pruebas de instalaciones en la maqueta: agua y ventilación

**Solo diseño: nada de esto está construido.** Pedido de Amaru del 2026-12-23: modos para probar la maqueta, como el del agua, y ver la ventilación en 3D. Decidir si se construye, y cuándo, es de él.

## 1. Prueba del agua: ¿para dónde corre?

**Qué se ve.** En la maqueta, botón "Probar agua". El piso se pinta entero: lo que llega a un desagüe, lo que se empoza y lo que sale por una puerta. Si se toca un punto, una gota baja desde ahí hasta donde termina.

**Con qué datos.** Todo está ya en el plano: contornos de los recintos, `floor_z`, `floor_levels` (parejo, rampa, gradas, caída a canaleta), muros, puertas y puntos de desagüe del piso con su canaleta. Un desagüe de muro o bajo un equipo recibe el agua de ese equipo, no la del piso: no cuenta.

**Cómo se calcula, sin IA y siempre igual:**

1. El piso se divide en cuadros de 5 cm. Cada cuadro toma su altura de la misma función que dibuja la maqueta (`heightAt`).
2. Los muros cierran el paso y las puertas lo dejan. Los equipos con patas no cierran; una base cerrada, sí.
3. Los desagües son salidas. Desde ellas se recorre el piso hacia arriba, siempre por el cuadro más bajo pendiente (*priority-flood*). Así cada cuadro sabe a qué salida llega y cuánta agua se junta antes de rebalsar.
4. Desde el punto tocado se baja por la pendiente de cada cuadro hasta la salida o el pozo. Ese camino es la animación.

**Qué responde:**

| Resultado | Cómo se dice |
|---|---|
| Llega | "Corre a la canaleta" |
| Se empoza | "Aquí se junta agua: queda 8 mm más bajo que el desagüe" |
| Piso parejo | "Este piso no tiene caída: el agua no corre a ningún lado" |
| Sale | "Se va hacia el comedor por la puerta" |
| No hay desagüe | "Este recinto no tiene desagüe en el piso" |

El piso parejo va a ser lo más común, porque casi ningún plano trae caídas. La respuesta ofrece el arreglo que ya existe: "¿Le doy caída hacia la canaleta?".

**Lo que no dice.** Ni caudal, ni litros por minuto, ni si el diámetro alcanza, ni si cumple una norma. Muestra pendientes y nada más. Si una altura es supuesta, el resultado también.

**Casos para la prueba:** caída a canaleta, plataforma sin desagüe, dos desagües, rampa que manda el agua a una puerta, grada, recinto en L y piso parejo. Con cada uno: el agua nunca sube, todo cuadro termina en una sola respuesta y el resultado no cambia al girar el plano.

**Dónde iría.** `scene-core/src/flow/` calcula; `scene-view` dibuja el camino. Una cocina de 100 m² son 40.000 cuadros. El tiempo en el iPad hay que medirlo.

## 2. Ventilación en 3D

**Hoy.** Un punto de extracción es una marca: un cilindro en el cielo o una placa en el muro. La campana trae un tramo de ducto propio. No hay nada entre los dos.

**Qué se vería.** Con la capa Extracción encendida, el ducto sale de arriba de la campana, sube, corre bajo el cielo y termina en su punto. En un muro, la rejilla por dentro y la salida por fuera.

**Cómo se arma el recorrido:**

1. Parte en el centro de arriba de cada equipo que el punto sirve.
2. Sube hasta quedar bajo el cielo, corre en tramos rectos paralelos a los muros y llega al punto con el menor número de codos.
3. Si cruza una viga, un pilar o un muro, prueba el otro orden de tramos. Si ninguno libra, se dibuja igual y se avisa el choque.
4. Varias campanas a un mismo punto comparten el tramo final.

**Lo supuesto se nota.** El recorrido y el tamaño del ducto no están en el plano: se dibujan translúcidos y con «≈ supuesto» hasta que alguien los confirme. Nunca se deduce el diámetro de la campana.

**Dato que faltaría.** Para confirmar un recorrido, el punto necesita guardarlo: `route` (puntos con altura) y `section` (medida del ducto con su fuente), los dos opcionales. Es un cambio del esquema: se agrega primero en `ops-schema`, con sus pruebas. No necesita migración.

**Prueba de ventilación, más simple que la del agua:** qué equipos con extracción quedan sin punto, qué campanas no cubren el equipo que tienen debajo, y por dónde entra el aire que sale (rejilla, ventana o puerta). Las tres son geometría. Simular humo o caudal no: sin datos del ventilador sería inventado.

## 3. Orden propuesto

1. **Agua**, camino y pintado: usa solo lo que hay y sirve para revisar una caída antes de construirla.
2. **Ducto supuesto** entre campana y punto: se ve mucho y no cambia el esquema.
3. **Guardar el recorrido** confirmado.
4. **Prueba de ventilación.**

## 4. Decidido por ahora

Lo decidió el coordinador el 2026-12-23; Amaru todavía puede cambiarlo.

- **El agua se prueba en todo el piso**, con colores hacia dónde corre y dónde se junta. Además se puede tocar un punto para seguir una gota.
- **Ventilación y extracción van en capas separadas.** Hoy comparten la capa y "ventilación" es solo un nombre del punto. Separarlas pide un séptimo tipo, `vent`, en `ops-schema`, con su letra, color y capa del DXF. Los puntos de extracción que se llaman "ventilación" pasan al tipo nuevo. Antes hay que revisar los requisitos del catálogo, que usan los mismos nombres.
