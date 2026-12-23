# Asistente general (diseño, sin construir)

Fecha: 2026-12-23. Lo pidió Amaru: un modelo que siempre tenga presente el plano y el objetivo, entienda hacia dónde va el arquitecto y reparta el trabajo a modelos rápidos. "Lo importante es tener rapidez."

## Propuesta

**Una sola decisión y una sola llamada por frase.** Primero reglas. Si no alcanzan, un modelo chico recibe siempre el mismo contexto y elige: hacerlo, preguntar o pasarlo al grande. Hoy cada paso de IA lee solo su parte y, si no puede, llama al siguiente.

## Qué pasa hoy

Medido sin IA con las 30 frases de `apps/web/evals/resolver.json`, el 2026-12-23:

- **11 no necesitan IA** y se entienden en 3 ms (la más lenta, 22 ms). Falta sumar la red, guardar y dibujar.
- **19 llegan a la IA.** Con la IA caída, 14 terminan en el lector grande, que está hecho para croquis (entre 10 y 30 segundos con cuatro croquis de prueba, D55). Con la IA prendida deberían ser menos: falta medirlo.
- **Las llamadas van en fila.** Una frase que nadie resuelve hace hasta 3 antes de contestar, sin contar reintentos.
- El modelo chico demoró cerca de 10 segundos por frase con terminaciones (`materiales-y-pisos.md`), sobre la meta de 6.

## Contexto que va siempre

| Parte | Qué lleva | Tope |
|---|---|---|
| Objetivo | Qué cocina es, para quién y qué falta. Lo escribe la app y él lo puede corregir | 5 líneas |
| Plano | Piezas con id, nombre, medida y lugar; recintos; pasos libres y puertas, ya calculados | 150 piezas; el resto, resumido por recinto |
| Dónde está | Plano, maqueta o render; lo elegido; lo tocado; hacia dónde mira | Completo |
| Conversación | Últimas 6 vueltas y la propuesta en azul | 6 vueltas |
| Hacia dónde va | Una línea que el modelo actualiza con cada pedido: "está dejando espacio para el carro" | 1 línea |

Las instrucciones y las órdenes posibles van primero, iguales en cada llamada, para que el proveedor las reutilice. El plano va después. Las distancias las calcula el código, no el modelo.

"Objetivo" y "hacia dónde va" son nuevos. Pueden vivir en la pantalla mientras no haya dónde guardarlos: la base no se toca en esta etapa.

## Quién hace qué

| Camino | Qué atiende | Meta, hasta ver lo azul |
|---|---|---|
| **1. Reglas** | Medidas, mover, botar, terminaciones completas, "ok", "no aparece" | Menos de 2 s |
| **2. Modelo chico** | Lo que las reglas no leen enteras. Decide y propone en la misma llamada: plano, terminación o pregunta con opciones | Menos de 6 s |
| **3. Modelo grande** | Intención con varias salidas ("no entra por la puerta, ¿qué hacemos?") o cuando el chico duda | Menos de 6 s para decir qué está viendo; menos de 15 s para las opciones |
| **4. Lector de croquis** | Solo fotos y trazos. Nunca una frase sola | Como hoy |

- El código comprueba todo: si no cabe, se calcula lo más que cabe y se ofrece. La IA nunca aprueba, publica ni gasta.
- A los 6 segundos la pantalla ofrece lo que se puede sin IA. Si la respuesta llega después, se muestra como otra opción y no reemplaza lo que él ya eligió.
- Un pedido nuevo cancela al anterior.

La meta de 15 segundos la agrego yo; las otras dos vienen del encargo.

## Orden para construirlo

1. Medir las 30 frases con IA en el Mac: `node --conditions=react-server apps/web/evals/resolver.ts --ia` (usa la suscripción, tope de 40 llamadas).
2. Mandar las frases sin foto al paso que busca cómo resolver, y no al lector de croquis. Es lo que más debería bajar la espera.
3. Juntar los tres lectores chicos (orden, terminación, resolver) en uno. El de piezas por dentro queda aparte.
4. Agregar el objetivo y la línea "hacia dónde va".

Cada paso se queda solo si mejora las 30 frases en aciertos o en tiempo, sin empeorar lo otro.

## Por decidir

- **¿Suscripción o API?** Abrir la CLI suma espera en cada frase. Si con ella el modelo chico no baja de 6 segundos, la meta exige la API, que se paga por uso. Se decide después de medir.
- Las 30 frases las inventó un agente, salvo 4. Hay que cambiarlas por frases reales del papá.
