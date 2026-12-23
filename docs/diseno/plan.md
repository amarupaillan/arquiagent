# Plan de rediseño: que la use cualquiera

Actualizado: 2026-12-23, tercera versión. Sale de la [auditoría](auditoria.md) y de la meta de Amaru (`docs/coordinacion/plan-maestro.md`, sección 1, en la rama `coordinacion`).

**Ninguna pantalla cambia todavía.** Se parte cuando el coordinador avise que la segunda tanda está en `main` (etapa 9 del plan maestro).

**Qué cambió desde la primera versión:** el centro ahora es elegir una pieza y ver sus partes a la derecha. Antes el plan dejaba las partes plegadas y el panel cerrado: era al revés. Y los pasos quedaron ordenados por gravedad.

## La idea en una línea

**Se toca una pieza y a la derecha está todo lo de esa pieza.** Se cambia a mano, hablando o escribiendo, en ese mismo lugar. Lo que no es de la pieza ni del paso siguiente aparece solo cuando hace falta.

## Principios

1. **Siempre se ve el paso siguiente.** Cada pantalla tiene un solo botón negro o azul.
2. **Nada cambia sin que la persona lo diga.** Tampoco al sacar un archivo.
3. **Se toca lo que se ve.** Si parece una puerta, tocarla elige la puerta.
4. **Una cosa, un nombre.** Ver la tabla de nombres.
5. **Primero lo que hace todo el mundo.** Lo de oficio queda a un toque, detrás de "Más", y nunca se pierde.
6. **Se puede tocar sin miedo.** Deshacer siempre está en el mismo lugar.
7. **Letra de 14 px como mínimo** y 16 px en lo que se lee o se escribe. Botones de 48 px.
8. **Ninguna función nueva trae su propio botón a la mesa.** Entra en uno de los lugares de abajo.
9. **Cada dato de la pieza vive en un solo lugar.** El material de la cubierta se cambia en "Cubierta" y en ninguna otra parte.
10. **Que no se vea hecha con IA.** Es lo que dice Amaru hoy. Fuera los fondos de colores con grano, los vidrios y las tarjetas que flotan. Fondo de papel liso, un solo color de acción, y el plano como lo más fuerte de la pantalla. En el dibujo sigue: azul propuesta, negro aceptado, rojo se borra.

## Nombres

| Hoy | Queda |
|---|---|
| Render, Renders, Renderizar | **Fotos** |
| Foto rápida / Render realista | **Foto de prueba** / **Foto final**, con cuánto demora y cuánto cuesta |
| Librería, piezas genéricas | **Equipos** |
| PDF | **Plano para imprimir (PDF)** |
| DXF | **Archivo para AutoCAD y otros CAD (DXF)** |
| Láminas, elevaciones, cortes | **Dibujos de cada muro**, **Cortes** |
| Preciso / Libre | **Pegar a los muros**: sí o no |
| 24, 28, 35 mm | **Se ve más / Normal / Más cerca** |
| Vano | **Paso** |
| Revíselo | **Buscar problemas** |
| Lo que aprendí | **Lo que la app recuerda** |
| Borrador, Propuesta | **Guardado**, **Falta su respuesta** |

El PDF y el DXF por dentro siguen con palabras de arquitecto. Los nombres se prueban con el papá: es él quien trabaja con ellos.

## Navegación

**El menú pasa de 8 secciones a 3:**

| Sección | Qué junta |
|---|---|
| **Planos** | Inicio y Mis planos. Arriba, lo que falta responder |
| **Equipos** | Librería y buscador |
| **Más** | Medidas en obra (Levanta), todas las fotos, todos los archivos, lo que la app recuerda, papelera y salir |

En el teléfono son tres botones abajo, en vez de un menú escondido. Las direcciones actuales siguen funcionando.

**Dentro de un plano hay 4 pasos, siempre arriba y en orden:**

`1 Plano` → `2 Maqueta` → `3 Fotos` → `4 Entregar`

Se puede saltar a cualquiera. "Entregar" reemplaza los botones PDF, DXF, Láminas, Cotizar y Comparar.

## Pantallas clave

### Planos

```
+------------------------------------------------+
|  Planos                       [ + Nuevo plano ] |
|  Falta su respuesta                             |
|  | Cocina Las Lomas: ¿dejo el mesón ahí?   > |  |
|  Sus planos                                     |
|  [dibujo] [dibujo] [dibujo]                     |
+------------------------------------------------+
```

Sin "Lo último que pidió" ni planos recientes repetidos. Borrar va dentro de "···" en cada plano.

### Nuevo plano

Una pregunta: **¿Con qué partimos?**

```
[ Foto de un croquis ]  [ Archivo PDF o CAD ]
[ Lo medido en obra  ]  [ Se lo cuento      ]
```

Después, una sola caja para explicar. El nombre se propone solo ("Cocina 5 × 4") y se cambia cuando quiera.

### La mesa, sin nada pendiente

```
< Planos   Cocina Las Lomas     1 Plano  2 Maqueta  3 Fotos  4 Entregar
|                                                     |
|                 (el dibujo, grande)                 |
|                                                     |
|     Toque una pieza para cambiarla, o diga qué quiere
|     Deshacer    [      Hablar      ]    Escribir    Más
```

- En el iPad el panel derecho está siempre en su lugar. Sin nada elegido muestra la lista de piezas del plano, para llegar a una sin apuntarle con el dedo. Con una pieza elegida, muestra esa pieza.
- La conversación queda debajo de la pieza, en el mismo panel: ya no hay que cambiar de pestaña para pedir algo.
- "Más": lápiz, equipos, buscar problemas, versiones anteriores, pegar a los muros.
- En el iPad, lápiz y equipos pueden quedar a la vista en la barra izquierda de la rama `claude/blissful-mayer-xtxlrn`. No se hace otra barra.

### La mesa, con una propuesta

La barra se convierte en la pregunta. Es el único lugar donde se responde:

```
|     Puse un mesón de 1,40 × 0,70 m. ¿Lo dejo así?
|     [ No, corregir ]   [ Ver cómo estaba ]   [ Sí, dejarlo ]
```

### Una pieza elegida: el centro de la app

Un mesón propio:

```
Mesón                      1,40 × 0,70 m    x
[ Mover ]   [ Cambiar por otro ]   [ Borrar ]

Partes
  Cubierta     acero inoxidable           >
  Repisas      2, lisas                   >
  Patas        4, tubo cuadrado           >
  + Agregar una parte

Medidas        140 × 70 × 90 cm           >
Dónde está     a 1,80 m del muro          >

¿Qué le hacemos?   [ hablar ]  [ escribir ]
```

Al tocar "Repisas" el panel entra a esa parte, y en el dibujo se destaca solo eso:

```
< Mesón     Repisas
Cuántas        [ - ]  2  [ + ]
Material       acero inoxidable           >
Tipo           [ Lisa ] [ Rejilla ] [ Ganchos ]
```

| Pieza | Qué se ve primero |
|---|---|
| **Componente propio** | Sus partes, todas editables, y "Agregar una parte" |
| **Muro** | Puertas y ventanas, agua y desagüe, electricidad, gas, ventilación, y el material de cada cara |
| **Puerta o ventana** | Tipo, hacia dónde abre, ancho y material |
| **Equipo de marca** | Foto, modelo, ficha y "Ver otros modelos". Sin botones de editar, y una línea que dice por qué |

Reglas del panel:

- **Mover, Cambiar y Borrar van arriba.** Hoy están al final, después de todo lo demás.
- **Una sola lista de partes.** Hoy hay dos, "Materiales" y "Partes", con las mismas partes y el material en ambas.
- **El material se elige con muestras de color**, primero 4 o 5 que tienen sentido para esa parte y después "Ver todos". Hoy una taza de lavaplatos ofrece más de 40, incluidos vidrio y piso flotante.
- **"Supuesto" se dice una vez arriba** ("4 datos son supuestos") y se marca en cada dato solo al entrar a él. Nunca se esconde.
- **Lo elegido, el panel y lo que se habla son lo mismo.** Si está en "Repisas" y dice "una más", es una repisa más.

### Fotos

Elegir desde dónde mirar, tocando vistas en miniatura. Después, **Sacar foto**. Debajo, las fotos ya sacadas de este plano. El lente queda en "Más".

### Entregar

```
¿Qué necesita?
[ Plano para imprimir      PDF        ]   Abrir   Compartir
[ Dibujos de cada muro     PDF        ]   Abrir   Compartir
[ Equipos y precios        PDF, Excel ]   Faltan 3 precios
[ Qué cambió               PDF        ]   Elegir versiones
[ Archivo para CAD         DXF        ]   Descargar
```

Si hay algo sin responder, lo dice arriba y pregunta: **¿Va con el cambio o sin él?** "Con" lo acepta y saca el archivo. "Sin" saca la última versión aceptada, y el cambio sigue esperando respuesta. La cotización dice "Faltan 3 precios" y no muestra total hasta que haya alguno.

## Quién hace qué

| Parte | Dueño | Qué hace diseño |
|---|---|---|
| Contenido de la ficha: qué partes tiene cada pieza, crear partes (`component-sheet.tsx`) | Componentes (etapa 3) | El orden, los nombres y cómo se entra a una parte. Se acuerda antes de que esa sesión parta |
| Barra izquierda, capas, lista de piezas y asistente | Asistente (`claude/blissful-mayer-xtxlrn`) | Decide qué queda a la vista; no los rehace |
| Agua, gas, electricidad y ventilación | Instalaciones (`claude/gallant-johnson-5ts552`) | Su lugar en la ficha del muro |
| Lo de adentro de la maqueta | Maqueta (etapa 6) | Solo el marco: pasos, barra y el mismo panel de pieza |
| Motor de fotos, costo y calidad | Render (`claude/focused-gates-4lw8ev`) | La pantalla que lo pide y muestra el resultado |

## Orden de construcción, por gravedad

Cada paso es un cambio chico con su propio PR, capturas de antes y después, y la prueba del principiante.

| Paso | Gravedad | Qué | Problemas |
|---|---|---|---|
| 1 | **4** | Con una propuesta pendiente, sacar PDF o DXF pregunta "¿Va con el cambio o sin él?" y nunca la acepta en silencio (D53). La pregunta del chat se cierra cuando ya se respondió | 1 |
| 2 | **3** | No se ofrecen direcciones imposibles. Que tocar la hoja o el arco elija la puerta se adelantó: lo hace Componentes (etapa 3), y aquí solo se comprueba | 2, 10 |
| 3 | **3** | El panel de la pieza, como está arriba. Dejar una sola lista de partes también se adelantó a Componentes | 13 |
| 4 | **3** | "Entregar": un solo lugar para terminar | 5, y 16, 17, 18 |
| 5 | **3** | Los 4 pasos, la barra corta y la propuesta que se responde en un solo lugar. Aquí cambia también el aspecto de la mesa | 3, y 9, 11, 12, 19, 20 |
| 6 | **3** | Un nombre por cosa, en toda la app | 4, y 8 |
| 7 | **3** | Menú de 3 secciones y Planos | 6, y 21, 23 |
| 8 | **3** | Teléfono: el plano ocupa la pantalla y las medidas no se tapan | 7 |
| 9 | 2 | Fotos, con la sesión de Render | 14, 15 |
| 10 | 1 | Nuevo plano | 22 |

La letra más grande (24) y el aspecto (25) no esperan al final: cada pantalla que se toca sale ya con ellos.

El paso 1 lo construye Diseño cuando el coordinador avise que la segunda tanda está en `main`.

## La prueba del principiante

Se repite después de cada paso, en iPad acostado, iPad parado y teléfono. Reglas: no puede usar una palabra que no esté en la pantalla, no lee más de una frase, y si duda, toca lo más grande.

| N.º | Tarea | Pasa si |
|---|---|---|
| 1 | Hacer un plano contando cómo es la cocina | Llega sin volver atrás |
| 2 | Correr la puerta tocándola | Elige la puerta al primer toque |
| 3 | Agregarle una repisa a un mesón y cambiarle el material | Lo logra tocando, y otra vez hablando |
| 4 | Agregar una freidora | La encuentra en 2 toques |
| 5 | Decir que no a una propuesta | Un toque, y el plano queda como estaba |
| 6 | Equivocarse y arreglarlo | Encuentra Deshacer sin buscar |
| 7 | Ver la cocina en 3D y sacar una foto | Sin elegir lente ni calidad |
| 8 | Mandar el plano por correo o WhatsApp | Desde la mesa, en 3 toques |
| 9 | Volver mañana y seguir | Ve qué quedó pendiente |

Las tareas quedan como pruebas automáticas con la IA de mentira. Eso revisa los toques. **El rediseño termina cuando el papá hace un plano completo sin que nadie le explique.**

## Decisiones de Amaru

**D53 cambió el 2026-12-23.** Amaru le respondió al coordinador: "Respecto al diseño, sí, tú eliges". Con una propuesta pendiente, sacar PDF o DXF pregunta "¿Va con el cambio o sin él?". Seguir corrigiendo queda igual que hoy. Está anotado en `docs/DECISIONS.md`.

No queda nada esperando su sí. El resto es cambio de pantalla, sin migraciones ni servicios nuevos.
