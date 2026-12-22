# Objetos: agarrar, citar y pedir

Rama `objetos-libres`, desde `maqueta-y-render`. Pedido del dueño del 2026-12-22. Estado: construida y revisada. Falta probarla en un iPad real y que el dueño la apruebe.

## Qué se pidió

1. Agarrar cualquier objeto y arrastrarlo, sin depender de las flechas. Lo preciso (flechas, giro, medidas) sigue estando. Con lápiz y con dedo.
2. Lo que se toca queda citado en el chat: "sácale las patas" se entiende de ese objeto.
3. Agregar, cambiar y quitar objetos describiéndolos, por texto o voz.
4. Cada pedido lo atiende el modelo más barato que lo haga bien.

## Lo que ya existe y se aprovecha

- Un solo plano para 2D y 3D, órdenes que calcula `plan-core` y propuesta en azul con "Está bien" y "Deshacer".
- `/orden` ya recibe lo elegido. Al lector grande (`/mensajes`) no le llega: hay que mandárselo.
- La escalera de lectura: reglas fijas (gratis), `claude-haiku-5-5`, y el lector grande.
- Mover, girar, medir, reemplazar y borrar ya son órdenes. Faltan arrastrar, agregar un equipo y quitarle una parte.

## Partes, en orden

**1. Arrastrar.** Orden nueva `move_to` en `plan-contract`, calculada en `plan-core`: la misma función corre en cada cuadro del arrastre y en el servidor.
- Equipos, cenefas y pilares van libres por el piso. Un muro corre de lado, con lo que tiene unido. Una puerta o ventana corre por su muro.
- Imán suave a muros y a piezas vecinas, que se puede apagar. Al arrastrar se ven las distancias a lo más cercano.
- Lápiz y mouse agarran un objeto directo en la maqueta. El dedo agarra lo que ya está elegido; en cualquier otra parte gira la vista. Los muros se agarran solo si están elegidos, para no correrlos sin querer.
- En el plano, el lápiz arrastra lo elegido; sin nada elegido sigue dibujando.
- Al soltar queda una sola propuesta en azul. Un segundo dedo o Escape cancela.

**2. Preciso.** Manillas para mover en un solo eje y para girar, y casillas con la distancia exacta a cada lado, el giro y las medidas. Las flechas quedan.

**3. Cita.** Al elegir algo aparece como cita sobre la caja de texto, con nombre y medidas, y una equis para soltarlo. Vale para voz y texto, en plano y maqueta, y queda guardada junto al mensaje. Con varias piezas elegidas, se citan todas.

**4. Agregar, cambiar y quitar hablando.** Órdenes nuevas `add_piece` y `set_part`.
- "Pon una freidora al lado de la cocina": busca primero en la librería guardada; si no está, pone la pieza genérica con medidas supuestas y lo dice.
- "Sácale las patas": campo opcional nuevo en el equipo (`ops-schema`). Si el mesón no está contra un muro, pregunta de qué se sostiene en vez de dejarlo flotando.
- Lo que no se puede dibujar con las formas de hoy se dice; no se inventa.

**5. Librería.** Se mezcla `libreria-equipos` y sus modelos 3D se cargan en maqueta, render y foto. Se eligen y se arrastran igual que el resto, porque son equipos del mismo plano.

## Modelo por pedido

| Pedido | Quién lo atiende | Costo por frase |
|---|---|---|
| Arrastrar, flechas, medidas | código | 0 |
| "Córrelo 20 a la derecha", "bórralo", "pon una freidora de 60 al lado" | reglas | 0 |
| Descripción de un objeto que las reglas no entienden | Haiku 5.5, esfuerzo bajo | USD 0,002 |
| Lo que Haiku no logra, foto o plano completo | lector grande, como hoy | según el plano |

Medido el 2026-12-22 con `apps/web/evals/ordenes.ts --set objetos`, 30 frases sintéticas para agregar, cambiar y quitar:

| Modelo (esfuerzo bajo) | Correctas | Equivocadas | USD por frase | Mediana |
|---|---|---|---|---|
| Haiku 5.5 | 29 | 0 | 0,0019 | 4 s |
| Sonnet 5.6 | 29 | 0 | 0,028 | 3,7 s |
| Opus 5.6 | 29 | 0 | 0,055 | 3,4 s |

Los tres dejan la misma frase sin hacer: pide un congelador y un estante contra un muro donde no caben los dos. Sonnet acierta lo mismo y cuesta 15 veces más, así que no entra como paso intermedio. Son frases inventadas: con frases reales del arquitecto hay que medir de nuevo.

## Criterios

- AC-1 Arrastrar un mesón en la maqueta lo deja donde se soltó, en azul; el plano muestra lo mismo. Deshacer lo devuelve exacto.
- AC-2 Cerca de un muro se apoya en él; con el imán apagado queda donde se soltó.
- AC-3 Con el dedo, partir sobre algo que no está elegido gira la vista y no mueve nada.
- AC-4 La palma apoyada mientras se usa el lápiz no mueve ni gira nada.
- AC-5 Donde no cabe, no se guarda: vuelve a su lugar y se dice por qué.
- AC-6 "1,20 del muro izquierdo" en la casilla deja exactamente 1200 mm.
- AC-7 Con un mesón citado, "sácale las patas" cambia ese y ningún otro. Sin nada citado y con dos mesones, pregunta cuál.
- AC-8 Soltar la cita hace que la frase siguiente ya no se refiera a esa pieza.
- AC-9 "Agrega una freidora de 40 al lado de la cocina" la propone ahí, provisional si no viene de la librería.
- AC-10 Una pieza de la librería se elige, se cita, se arrastra y se borra igual que una genérica.
- AC-11 Lo que resuelven las reglas no llama a la IA.
- AC-12 Una pieza de un plano ajeno no se puede mover ni citar: 404, como hoy.

## Fuera de esta parte

Rediseño visual (lo lleva `redesign-ui`), aplicar migraciones, buscar productos en internet desde el chat, y dibujar formas nuevas que la librería no tenga.

## Cómo quedó

- Revisión independiente: 12 hallazgos, y otros 8 al revisar los arreglos. Todos corregidos, los de comportamiento con su prueba. Los últimos 8 arreglos no tuvieron una tercera revisión.
- Los pilares ahora cuentan como obstáculo en todo el plano, no solo al arrastrar. En un plano ya guardado con un equipo encima de un pilar, "Revíselo" lo va a decir.
- Las palabras del modelo chico se contrastan con la frase: lado del muro, pieza, cantidad y medida. Si no calzan, se le pide otra vez; si sigue mal, pasa al lector grande.
- La foto espera hasta 15 segundos los 3D de la librería. Si uno no llega, sale con la forma simple y lo dice.

Probado en Chrome sin pantalla, con la demostración: arrastrar con mouse, dedo y lápiz simulados, la mano apoyada en una manilla, citar, agregar, borrar, "sácale las patas", y una silla real de Poly Haven en maqueta, render y foto.

Sin probar: iPad real, base de datos real (la migración de la librería no está aplicada), Playwright del repo, semgrep, y agregar con la IA desde el navegador (la IA se midió aparte, con las frases).

## Cómo probarlo

Desde `apps/web`, la primera vez `pnpm --filter @arquiagent/web demo:seed`, y después `ARQUIAGENT_DEMO=1 npx next dev -H 127.0.0.1 -p 3474`. Abrir `http://127.0.0.1:3474/planos`.
