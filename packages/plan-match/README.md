# packages/plan-match

Pone el plano que sacó Levanta sobre el plano real y lista las diferencias (L4 del plan maestro). Es geometría pura, sin IA. **Nunca cambia el plano:** devuelve operaciones que el arquitecto acepta.

Diseño: `docs/levanta-v2/equipos-y-cruce.md` en la rama `levanta-v2-integracion`.

## Cómo se usa

```ts
const fit = fitSurvey(survey, plan, { room }); // los dos son planos; `room` es opcional
if (fit.status === "placed") {
  const list = differencesOf(survey, plan, fit.placement);
  const done = propose(plan, list, [{ id: list[0].id, choice: 0 }]);
  // done.ops: se guardan como propuesta. `plan` queda igual.
}
```

`survey` es el plano que entrega `planFromSurvey` (`apps/web/lib/surveys/convert.ts`).

| Estado | Qué pasó |
|---|---|
| `placed` | Hay una sola posición |
| `ask` | Calza igual de bien en varias (una pieza rectangular sin puertas, girada media vuelta): la persona elige |
| `scale` | La forma calza, pero todo mide más o menos por igual: hay que revisar la medida de referencia |
| `none` | No se parece a ningún recinto |

## Reglas

- **Se gira y se corre. No se estira ni se da vuelta como espejo.** Estirarlo escondería el error.
- **Cada diferencia lleva su error.** Hasta 2 veces el error de las dos medidas juntas, calza y no se muestra. Entre 2 y 3 veces es `maybe`: pide medir con huincha y no propone nada. Sobre 3 veces es `clear`.
- **«No lo vi» no es «no está».** Lo que falta en el levantamiento es una pregunta (`missing`) y nunca propone borrar.
- **Si no se sabe cuál muro está corrido, lo dice** y ofrece las opciones.
- **Una puerta de la que nadie habló se queda en su lugar** cuando se corre el muro de al lado.
- Los equipos ayudan poco a ubicar el plano, porque se mueven.
- `against_measured`: alguien midió ese dato en el plano y el levantamiento es solo de cámara. La pantalla debe mostrar los dos.

Los números marcados **[P]** en el código son un punto de partida: se fijan con piezas reales.

## Qué se probó

Con cocinas inventadas, giradas al azar y con ruido. En 500 cocinas en L por fila, con un muro corrido 20 cm:

| Error del levantamiento | Lo encontró seguro | Con duda | No lo vio |
|---:|---:|---:|---:|
| 1 y 2,5 cm | 100% | 0 | 0 |
| 5 cm | 66% | 31% | 1% |
| 10 cm | 19% | 51% | 29% |

Los demás casos piden revisar la escala o elegir la posición. **Con 5 cm de error o más, el cruce sirve para diferencias grandes, no para 20 cm.** El error real de Levanta todavía no se ha medido.

También pasó por `planFromSurvey` la cocina inventada de `scan-contract`, con un muro corrido 20 a 30 cm, una puerta y un horno menos: salieron esas tres diferencias, y aceptarlas dejó el plano igual al levantamiento. Fue una comprobación a mano; no quedó como prueba.

## Lo que no hace todavía

- Dibujar un pilar o un quiebre nuevo: lo avisa y se dibuja a mano.
- Correr un muro partido en varios tramos: lo avisa, sin propuesta.
- Preguntar si el plano muestra lo que hay o lo que se va a construir. Eso va en la pantalla. Lo marcado como nuevo en el plano no se reclama.
- Instalaciones: el plano todavía no las dibuja.
- No hay pantalla ni nada conectado.
