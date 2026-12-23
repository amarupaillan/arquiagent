# Instalaciones y pisos con desnivel

Parte E del plan nocturno. Rama `claude/gallant-johnson-5ts552`, desde `main` en `16c03b5`.

Pedido de Amaru: "yo también estoy pensando ventilación o desagüe, no están esas cosas actualmente en la plataforma".

## Instalaciones

- **Seis tipos:** agua fría, agua caliente, desagüe (con canaletas), gas, electricidad y extracción. Son `water_cold`, `water_hot`, `drain`, `gas`, `power` y `exhaust`.
- **Punto (`services` del plano, ids `p1`, `p2`…):** va en un muro, en el piso o en el cielo, y dice a qué equipos sirve. Una canaleta es un punto de desagüe con largo y ancho (`run`).
- **Un solo dato.** Un desagüe o una ventilación es siempre un punto, venga de la voz, del panel o de la IA que edita por partes (`set_component` con `drain_1` o `vent_1` se convierte). Los planos que ya lo guardaron como parte se leen, y se puede sacar; no se agregan más así.
- **Ficha del muro:** Propiedades → Instalaciones muestra los puntos que están en ese muro (`pointsOn`), con su altura, y agrega cualquiera de los tipos. "Ventilación" es un punto de extracción con ese nombre. El diámetro que se dicta queda en el nombre ("desagüe de 50 mm").
- **Lo que necesita un equipo (`needs`):** tipo, si lo necesita o no, valor y fuente. Sin fuente queda provisional. Si nadie lo dijo, se supone por el tipo de equipo y se muestra con «≈ Supuesto».
- **Lo que falta se avisa y no bloquea:** "La freidora no tiene gas ni electricidad", en "Revíselo" y en Propiedades.
- **Mover** un equipo conserva la conexión. **Borrarlo** deja el punto suelto y lo avisa.
- **Un muro que se corre** no arrastra los puntos de los muros vecinos. Si se demuele, sus puntos se van con él y se avisa.
- **No se calculan diámetros ni caudales.**

## Desniveles

- **`floor_levels` del plano (ids `f1`, `f2`…):** un polígono con su forma: parejo, rampa, gradas o caída a una canaleta. Las alturas se cuentan desde el piso del recinto; si el recinto sube, sube todo.
- Los equipos se apoyan en su piso. Uno que queda a caballo entre dos pisos se pregunta: arriba, abajo o con patas niveladoras.
- El piso con desnivel toma la terminación de la zona donde está, también en el frente de la plataforma o la grada. Una elegida para ese desnivel manda sobre la zona.
- Una pendiente o una grada fuera de rango se rechaza y se dice por qué. Los límites son caída a canaleta de 0,1 a 10 %, rampa de hasta 25 % y grada de hasta 40 cm (`ops-schema/src/limits.ts` y `plan-core/src/levels/zones.ts`): son topes para atajar errores de dictado, no una norma.

## Dónde se ve

| | Instalaciones | Desniveles |
|---|---|---|
| Plano y PDF | círculo con letras: AF, AC, D, G, E, X, y línea a su equipo | borde de trazo y punto, altura y flecha |
| DXF | `I-AGUA-FRIA`, `I-AGUA-CALIENTE`, `I-DESAGUE`, `I-GAS`, `I-ELECTRICIDAD`, `I-EXTRACCION` | `A-NIVEL` |
| Maqueta | marcas de color; no salen en las fotos | pisos, rampas y gradas de verdad; los muros bajan hasta el piso más bajo |

El botón "Instalaciones" muestra y esconde cada tipo en el plano y la maqueta. Es de la pantalla: no cambia el plano, sirve también a quien solo mira, y el PDF y el DXF salen siempre con todo. Aparece solo si el plano tiene alguna. Si hay un cambio por aceptar en una capa apagada, esa capa se muestra igual.

## Frases que entiende sin IA

- "Ponle gas a la freidora", "agrega un desagüe al lavaplatos", "pon un enchufe a 40 cm del piso" con el equipo elegido.
- Con un muro elegido: "ponle un desagüe de 50 mm a 40 cm del piso", "agrégale una ventilación", "sácale el desagüe".
- "La campana no necesita extracción", "la cocina 4 platos necesita gas".
- "Conecta el gas a la plancha", "corre el punto de gas 20 cm a la derecha", "borra la canaleta".
- "Ese sector está 15 cm más arriba", "sube el piso 15 cm", "pon una rampa de 1 metro de largo a la izquierda que suba 10 cm".

A la IA que lee las frases no previstas todavía no se le enseñaron estas órdenes: lo que las reglas no entienden pasa al lector grande, que puede devolver las operaciones nuevas pero no tiene instrucciones sobre ellas. No se midió, porque habría que pagar llamadas.

"Sube 5 cm ese sector" cuenta desde donde está y conserva la rampa, las gradas o la caída. "Ese sector está 5 cm más arriba" cuenta desde el resto del recinto.

## Compatibilidad

Un plano sin instalaciones ni desniveles se guarda byte a byte como antes: las dos colecciones aparecen con la primera pieza y se van con la última. No hay migraciones; la reservada `20261222164000` queda libre.
