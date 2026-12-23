# Plan de rediseño: que la use cualquiera

Fecha: 2026-12-23. Sale de la [auditoría](auditoria.md). Se construye cuando la integración esté unida, en la rama de diseño, y nada entra a `main` sin el sí de Amaru.

## La idea en una línea

**Una pantalla, una pregunta, un botón principal.** Lo demás existe, pero aparece cuando hace falta.

## Principios

1. **Siempre se ve el paso siguiente.** Cada pantalla tiene un solo botón negro o azul.
2. **Nada cambia sin que la persona lo diga.** Tampoco al sacar un archivo.
3. **Se toca lo que se ve.** Si parece una puerta, tocarla elige la puerta.
4. **Una cosa, un nombre.** Ver la tabla de nombres.
5. **Primero lo que hace todo el mundo.** Lo de oficio queda a un toque, detrás de "Más", y nunca se pierde.
6. **Se puede tocar sin miedo.** Deshacer siempre está en el mismo lugar.
7. **Letra de 14 px como mínimo** y 16 px en lo que se lee o se escribe. Botones de 48 px.
8. **Ninguna función nueva trae su propio botón a la mesa.** Entra en uno de los lugares de abajo.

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

- El panel del lado parte cerrado. Se abre al tocar una pieza o al escribir.
- "Más": lápiz, equipos, buscar problemas, versiones anteriores, pegar a los muros.
- En el iPad, lápiz y equipos pueden quedar a la vista en la barra izquierda de la rama `claude/blissful-mayer-xtxlrn`. No se hace otra barra.

### La mesa, con una propuesta

La barra se convierte en la pregunta. Es el único lugar donde se responde:

```
|     Puse un mesón de 1,40 × 0,70 m. ¿Lo dejo así?
|     [ No, corregir ]   [ Ver cómo estaba ]   [ Sí, dejarlo ]
```

### Una pieza tocada

```
Lavaplatos                              x
[ Mover ]  [ Cambiar ]  [ Borrar ]
¿Qué le hacemos?  (hablar o escribir)
> Medidas y distancias
> Partes y materiales
```

Los números y las partes de `maqueta-edicion-libre` quedan completos, pero plegados.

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

Si hay algo sin responder, lo dice arriba y pregunta: **¿Va con el mesón o sin él?** La cotización dice "Faltan 3 precios" y no muestra total hasta que haya alguno.

## Quién hace qué

| Parte | Dueño | Qué hace diseño |
|---|---|---|
| Lo de adentro de la maqueta: cámara, manillas, crear objetos | Sesión de maqueta | Solo el marco: pasos, barra y nombres |
| Motor de fotos en Modal, costo y calidad | Sesión de Modal (`claude/focused-gates-4lw8ev`) | La pantalla que lo pide y muestra el resultado |
| Barra izquierda, capas y lista de piezas | `claude/blissful-mayer-xtxlrn` | Decide qué queda a la vista; no la rehace |
| Importar CAD, normas, láminas, cotización, comparar | Su rama, ya en la integración | Les cambia el lugar y el nombre, no el cálculo |

## Orden de construcción

Cada paso es un cambio chico, con capturas de antes y después, y se prueba solo.

| Paso | Qué | Arregla |
|---|---|---|
| 1 | Fallas concretas: tocar la puerta, direcciones imposibles, avisos encimados, pregunta que queda viva, números sobre los nombres | 2, 10, 19, 20 y parte del 1 |
| 2 | La propuesta se responde en un solo lugar | 11, 12 |
| 3 | "Entregar", y la pregunta antes de sacar un archivo | 1, 5, 16, 17, 18 |
| 4 | Los 4 pasos y la barra corta | 3, 9 |
| 5 | Nombres nuevos en toda la app | 4, 8 |
| 6 | Planos y menú de 3 secciones | 6, 21, 23 |
| 7 | Nuevo plano | 22 |
| 8 | Panel de la pieza | 13 |
| 9 | Fotos, con la sesión de Modal | 14, 15 |
| 10 | Teléfono y tamaño de letra | 7, 24 |

## La prueba del principiante

Se repite después de cada paso, en iPad acostado, iPad parado y teléfono. Reglas: no puede usar una palabra que no esté en la pantalla, no lee más de una frase, y si duda, toca lo más grande.

| N.º | Tarea | Pasa si |
|---|---|---|
| 1 | Hacer un plano contando cómo es la cocina | Llega sin volver atrás |
| 2 | Correr la puerta tocándola | Elige la puerta al primer toque |
| 3 | Agregar una freidora | La encuentra en 2 toques |
| 4 | Decir que no a una propuesta | Un toque, y el plano queda como estaba |
| 5 | Equivocarse y arreglarlo | Encuentra Deshacer sin buscar |
| 6 | Ver la cocina en 3D y sacar una foto | Sin elegir lente ni calidad |
| 7 | Mandar el plano por correo o WhatsApp | Desde la mesa, en 3 toques |
| 8 | Volver mañana y seguir | Ve qué quedó pendiente |

Las tareas quedan como pruebas automáticas con la IA de mentira. Eso revisa los toques; si se entiende de verdad lo dice una persona, idealmente el papá.

## Lo que necesita el sí de Amaru

**Cambiar una parte de D53.** Hoy sacar un archivo acepta sola la propuesta. Recomiendo que pregunte "¿Va con el cambio o sin él?". Seguir corrigiendo quedaría igual que hoy. Sin respuesta, el paso 3 se construye con la regla actual y un aviso visible.

Todo lo demás es cambio de pantalla, sin migraciones ni servicios nuevos.
