# B · Motor de escala

Rama `levanta-v2-escala`. Área: `packages/scale-engine/**`. TypeScript puro: sin IA, sin red, sin reloj propio (la fecha y los ids entran como datos). Corre igual en el teléfono, en el navegador y en Node: nada de `node:`.

**Objetivo.** De `ScanGeometry` y unas `ScaleReference` a milímetros con su error, y todo lo que la app necesita para contarlo.

## Criterios

- **AC-B1 Ponderar.** Cada referencia activa da una escala `real_mm / distancia` y un error relativo que junta el de la medida real y el del escaneo. La escala es el promedio ponderado por el inverso de la varianza. Una sola referencia de 900 mm con 5 mm de error deja unos 28 mm en 5 m; una de 2.400, unos 10.
- **AC-B2 Contradicción.** Dos referencias que difieren más de lo que explican sus errores se informan con sus ids, cuánto difieren y cuál conviene medir de nuevo. No se promedian: el resultado queda en estado de conflicto, con la escala anterior si la hay. El umbral es una constante con su motivo.
- **AC-B3 Típicas y cielo.** `typical` solo se usa si no hay ninguna real, y el resultado es `provisional`. `ceiling` nunca da escala: confirma o avisa.
- **AC-B4 Recalcular es multiplicar.** Cambiar la referencia no toca la geometría: se multiplica. Probado con propiedades: aplicar una escala y después otra es igual que aplicar la última; las proporciones y los ángulos no cambian.
- **AC-B5 Historial.** Cada cambio crea una versión nueva, inmutable, con su número, las referencias que usó, la escala, el error y qué cambió. Se puede volver a una anterior, y eso también es una versión nueva. Se puede guardar en JSON y leer de vuelta con validación.
- **AC-B6 Proporciones.** Compara ancho, alto y fondo de un bulto con los de una ficha sin usar la escala; prueba también con ancho y fondo cambiados. Dice si calza, si no, o si no se puede saber porque el error del escaneo es muy grande.
- **AC-B7 Elegir la referencia.** Ordena las candidatas por el error que dejarían en la pieza, no por su nombre, y dice el motivo en datos (la app pone las palabras). Con ninguna, dice qué pedir: una medida larga, una placa o la hoja carta.
- **AC-B8 A milímetros.** Convierte la geometría a la parte medible de `SurveyResultV2` (puntos, muros, altura, vanos, bultos), cada medida con `estimada`, su error total (escala y posición) y la referencia. Valida contra el esquema.
- **AC-B9 Medida verificada.** Una medida de láser o huincha sobre un muro completo se guarda como `con` en ese muro, y las demás siguen siendo estimadas.
- **AC-B10** Entradas imposibles (una distancia de cero, NaN, ids repetidos) dan un error con código, no un número raro.

**Fuera:** pantallas, frases, base de datos.
