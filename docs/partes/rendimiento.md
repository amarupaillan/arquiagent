# Rendimiento con planos grandes

Rama `planos-grandes`, 2026-12-24. Parte de `labels-rapidas` (PR #33), que ya está en `main`.

**Resultado:** un plano real de 200 a 250 equipos se ve en 1 a 1,4 s y responde a los 5 s (antes 24 a 38 s), y acercar y mover dejaron de congelarse. **No se logró** la meta de menos de 500 MB en la pestaña, y 30 cuadros por segundo se alcanzan solo a veces. **No se probó en un iPad ni en el Mac de Amaru.**

## Antes y después

Plano ya aceptado. "Antes" es `labels-rapidas`; "después", esta rama. Promedio de dos corridas. Chromium 1180 × 820 a doble densidad, procesador frenado 4 veces, build de producción, dibujando por software (sin tarjeta gráfica).

| | Plano A (248 equipos) antes | después | Plano B (206 equipos) antes | después |
|---|---|---|---|---|
| Se ve el plano (s) | 4,0 | 1,4 | 5,8 | 1,1 |
| Responde al toque (s) | 25 | 5,7 | 38 | 4,7 |
| Acercar con dos dedos (cuadros/s) | 0,6 | 28 | 0,6 | 21 |
| Alejar (cuadros/s) | 1 | 34 | 0,5 | 38 |
| Mover (cuadros/s) | 3,4 | 29 | 2,4 | 27 |
| Peor congelamiento al acercar o alejar (s) | 9 | 0,3 | 10 | 0,45 |
| Elegir una pieza (s) | 1 a 5 | 0,1 a 0,6 | 5 a 8 | 0,3 a 0,9 |
| Memoria del navegador entero, máximo (MB) | 820 a 1.000 | 930 | 910 a 960 | 940 |
| Memoria del proceso de la pestaña, con el plano (MB) | 340 a 500 | 520 a 565 | 450 a 500 | 525 a 545 |
| Abrir la maqueta (s) | 8,8 | 7,5 | 9,8 | 7,3 |
| Girar la maqueta (cuadros/s, por software) | 6 | 6,7 | 6,5 | 9 |
| `next-server`, máximo (MB) | 455 | 450 | 440 | 385 |

- En este contenedor un plano de ejemplo chico da 35 cuadros al mover y 39 a 45 al acercar: ese es el techo de la medición.
- El 3D por software no representa al iPad. Lo que sí vale: la maqueta pasó de unas 4.000 órdenes de dibujo por cuadro a 120–220, y el trabajo del programa por cuadro de 70–90 ms a 22–28 ms.
- El código y los datos del 3D **no se cargan** hasta que se abre la maqueta (comprobado: el paquete de three.js no se pide con solo el plano).
- **Lector al importar** (proceso aparte): Plano A 30 s de procesador y 557 MB; Plano B 30 s y 295 MB. Se suma a `next-server`: cerca de 1 GB en el momento de importar.
- "Crear el plano" ya no vuelve a leer el archivo: se ahorran esos 30 s.
- En `main` (5831cd3), la versión que Amaru abrió, además `planDrawing` tardaba 34 a 70 s.

## Qué se cambió

- Al acercar con dos dedos o con la rueda se agranda la imagen ya dibujada, y se redibuja una vez al soltar.
- Mover no vuelve a dibujar el plano, la selección ni los avisos.
- Recintos, datos supuestos y ficha de cada pieza se calculan una vez por versión del plano.
- En planos de más de 80 equipos, los nombres y "Revíselo" se calculan en otro hilo. Los nombres aparecen con la letra del papel y uno o dos segundos después con la de pantalla.
- La norma de pasillos ya no mide pares de piezas que están lejos.
- La maqueta dibuja juntas por terminación las piezas quietas.
- La lectura de un archivo CAD se guarda 15 minutos en memoria.

## Comprobado

- Dibujo del plano idéntico a la versión anterior en 100 %, 150 % y 225 %, y los números de aviso en el mismo lugar (Plano A y Plano B).
- Mouse, dedo y lápiz eligen lo mismo que antes. Prueba nueva: `apps/web/e2e/pick.spec.ts`. Se corrió en modo demostración; contra la base local de Supabase la corre GitHub.
- Imagen de la maqueta del Plano A sin diferencias al juntar piezas.
- Pruebas de `apps/web`, `plan-core` (normas) y `scene-view`, tipos, lint, Prettier y semgrep de los archivos cambiados. La batería completa de GitHub corre cuando se abra el PR.

Las medidas usan una copia temporal de la app que permite el modo demostración en producción; ese cambio no está en el repo.

## Qué sigue

1. **Memoria de la pestaña bajo 500 MB** (el Mac tiene 8 GB). Primero medir qué pesa: DOM del SVG, números de aviso (338 a 372 botones), lista de piezas para el teclado y las versiones del plano que se guardan para "Ver antes" e historial. Candidatos: pedir las versiones solo al mirarlas y no dibujar lo que queda fuera de la vista.
2. **Responde al toque en menos de 3 s:** falta sacar `planDrawing` del arranque (otro hilo o calculado en el servidor).
3. **Cuadros al acercar** en Plano B (21) y el tirón de 0,3 a 0,5 s al soltar.
4. Probar en el iPad de verdad: es lo que manda.
5. El lector: 30 s y hasta 557 MB por plano.

## Diseño: proyecto de varios pisos conectados (sin construir)

Prueba de tamaño: 5 pisos de 290 equipos (1.450), unidos por pasillos y escaleras.

**Regla:** completo solo lo que está a la vista o elegido.

| Momento | Qué se pide al servidor | Qué queda en memoria |
|---|---|---|
| Abrir el proyecto | Índice: nombre, orden y contorno de cada piso, y sus conexiones | El índice (pocos kB) |
| Entrar a un piso | Su plano completo | Ese piso completo |
| Mirar los vecinos o el conjunto | Versión mínima: contorno de recintos y piezas con nombre, sin cotas ni fichas | Las mínimas pedidas |
| Acercarse a otro piso | Su plano completo | El nuevo; el anterior vuelve a mínimo |
| Tocar un equipo | Ficha, foto y archivo 3D de ese equipo | Los últimos usados, con tope |
| Abrir la maqueta | 3D del piso activo; los otros como volumen simple | Se suelta al cerrar la maqueta |

- **Se suelta:** dibujo, nombres, revisión y 3D de todo piso que no está activo. Se guarda a lo más un piso anterior, para volver sin esperar.
- **El servidor** entrega la versión mínima ya calculada al guardar cada revisión, para que el iPad no tenga que bajar el plano entero para resumirlo.
- **Conexiones:** cada pasillo o escalera dice qué puntos de qué pisos une. Viven en el índice y se dibujan en los dos pisos.
- **Los cambios** siguen siendo por piso, con revisiones inmutables. La cotización y la revisión de todo el proyecto se calculan en el servidor.
- **Por decidir antes de construir:** hoy un proyecto es un solo plano. Varios pisos cambia el modelo de datos y necesita una decisión en `docs/DECISIONS.md`.
