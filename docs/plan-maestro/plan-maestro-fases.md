# Plan maestro por fases: ArquiAgent y Levanta

Escrito el 2026-12-23, a las 13:30 de Chile. Lo pidió Amaru por voz ese día. El resumen para leer en una llamada está al final.

**Cómo se comprobó.** Lo que dice "hoy" sale de `main`, de las ramas en GitHub y de pruebas corridas esta tarde en una copia aparte. Lo que solo dice otro documento va como "según el traspaso". No se tocó `main`, ninguna otra rama ni Supabase. Las sesiones de la nube siguen subiendo cambios, así que los commits citados son los de esa hora.

**Los números de "terminado"** son propuestas para que Amaru las apruebe o cambie, salvo dos que ya existían: los 10 croquis (D50) y la precisión de Levanta 1 (su plan).

**Qué se entiende por fase uno.** Amaru no la definió con una lista. Aquí es lo que ya está construido y falta juntar y probar: del croquis o plano simple hasta la maqueta, las láminas y la cotización. La fase dos es la "peluda": planos reales complejos, desniveles e instalaciones. Si Amaru la entiende de otra forma, se corrige esta tabla y nada más.

## 1. El mapa completo

| Fase | En una frase | Hoy |
|---|---|---|
| **ArquiAgent 1** | Del croquis o plano simple a un proyecto corregido, con maqueta, láminas y cotización | **En testing.** Una parte en `main`; el resto en 9 ramas sin juntar |
| **ArquiAgent 2** | Planos reales complejos, desniveles e instalaciones | Lectura de planos reales a medias; lo demás sin empezar |
| **ArquiAgent 3** | Render que no parezca IA, en Modal | Construido; nunca ha corrido en Modal |
| **ArquiAgent 4** | Librería con equipos de marca de verdad | Buscador de a uno en `main`; 0 productos, según el plan nocturno |
| **ArquiAgent 5** | Entrega que se puede construir y vender al cliente | Piezas sueltas en ramas |
| **ArquiAgent 6** | Que funcione siempre, y después venderla | Sin empezar |
| **Levanta 1** | Medir una pieza real y que el tamaño sea correcto | Construida; probada solo con piezas inventadas |
| **Levanta 2** | La pieza medida llega sola a ArquiAgent | Conectada en una rama; apagada |
| **Levanta 3** | Reconoce los equipos y arma el 3D | Escrito; una sola llamada real a Opus, con una cocina inventada |
| **Levanta 4** | Obras difíciles: varios recintos, desniveles, espejos | Sin empezar |

**Cómo se cruzan**

```mermaid
flowchart LR
  A1["ArquiAgent 1<br/>testing"] --> A2["ArquiAgent 2<br/>planos complejos"]
  A1 --> A3["ArquiAgent 3<br/>render"]
  A1 --> A4["ArquiAgent 4<br/>librería"]
  A4 --> A5["ArquiAgent 5<br/>entrega"]
  A2 --> A5
  A3 --> A5
  A5 --> A6["ArquiAgent 6<br/>siempre disponible"]
  L1["Levanta 1<br/>una pieza real"] --> L2["Levanta 2<br/>llega a ArquiAgent"]
  A1 --> L2
  L2 --> L3["Levanta 3<br/>equipos y 3D"]
  A4 --> L3
  L3 --> L4["Levanta 4<br/>obras difíciles"]
  A2 --> L4
```

- **Levanta 1 no espera a nadie:** se puede probar en paralelo con el testing de ArquiAgent 1.
- **El render (3) y la librería (4) no esperan a la fase 2.** Dependen de una cuenta y de permisos, no de más código.
- **La conexión entre las dos apps es una sola:** Levanta guarda la pieza, ArquiAgent la muestra en Levantamientos y "Pasar a plano" crea el plano. Desde ahí todo sigue igual que con un croquis.

## 2. ArquiAgent, fase por fase

### Fase 1. Lo ya construido, junto y probado

**Objetivo.** Que el papá haga un proyecto simple completo en el iPad, sin ayuda.

**Entra:** foto de croquis o plano de CAD simple; corregir con lápiz, voz o texto; maqueta; materiales y pisos; piezas editables por partes; revisión de normas; cortes y elevaciones; comparar versiones; lista de equipos y cotización; PDF, DXF y Excel. También entra el render calculado en el Mac. Modal queda para la fase 3.

**Estado real**

| Qué | Dónde está | Estado comprobado |
|---|---|---|
| Croquis a plano, lápiz, voz, maqueta, fotos en el navegador, PDF y DXF, y las pantallas del menú | `main`, `16c03b5` | Es la versión que está corriendo en el Mac. GitHub la marca **en rojo**: 2 pruebas de navegador, 1 que necesita Sculta y 2 avisos de seguridad medios sin arreglo disponible |
| Materiales y pisos | `maqueta-materiales-pisos` | Terminada, sin juntar |
| Rodear con el lápiz | `lapiz-marcar-seleccion` | Terminada, sin juntar |
| Comparar versiones | `comparar-versiones` | Terminada, sin juntar |
| Cortes y elevaciones | `cortes-elevaciones`, `a024636` | Terminada, sin juntar. Los planos de fabricación dicen "no fabricar todavía" |
| Normas | `revision-normas`, `4863837` | Terminada, sin juntar. 15 reglas; varias son valores de referencia que debe confirmar el papá |
| Lista y cotización | `lista-equipos-cotizacion` | Terminada, sin juntar. Escribir precios necesita una migración que no está aplicada |
| Render, techo y luces | `render-modal-realista`, `ae6aa05` | Terminada, sin juntar. Funciona con el procesador, de 6 a 10 minutos por foto, según el traspaso |
| Piezas editables por partes | `maqueta-edicion-libre`, `49fa26a` | **Cambió hoy a las 13:03.** Anoche tenía 15 pruebas en rojo; ahora están resueltas. Falta medir con la IA real y juntarla |
| Importar planos de CAD | `importar-pdf-cad`, `f201796` | Lee bien los planos inventados. **Falla con los dos planos reales** (abajo) |
| Una rama con todo junto | no existe | La `integracion-nocturna` que proponía el plan de anoche no está en GitHub |

**Los planos reales ya llegaron, y hoy no entran.** Hay dos PDF de clientes en la rama `claude/focused-gates-4lw8ev`. Los pasé por el importador tal como está:

| Plano | Resultado hoy |
|---|---|
| FVDM, central de alimentación | Lo rechaza: "El dibujo es demasiado grande". Pasa igual al elegir solo la zona de la cocina |
| SANAGUS, planta de cocina | Entra sin muros y con la escala equivocada. Al menos avisa que no está segura |

Otra sesión ya escribió el arreglo y con él, según su informe, la cocina de FVDM sale a 1:75 con 21 muros, 27 vanos y 122 equipos. De SANAGUS sale solo el ala izquierda. **Ese arreglo está como archivo suelto (`importador.patch`), y no calza con la versión actual del importador.** Hay que rehacerlo sobre ella.

**Pruebas de hoy.** Corrí las ramas que se movieron desde anoche y no aparecieron fallas nuevas del producto. Materiales, lápiz, comparador y cotización no se movieron: vale el resultado de anoche del plan nocturno. Queda esto:

- 5 pruebas usan una fecha fija y fallan desde el 23 en `main` y en casi todas las ramas. `render-modal-realista` ya las arregla, y ahí pasan.
- En `importar-pdf-cad` fallan otras dos: una mide el ancho del PDF y la otra es una lista de formatos que quedó antigua.
- No se corrieron los recorridos de navegador ni el iPad.

**Terminado cuando:**

1. Existe una sola rama con todo, con tipos, lint, pruebas y build en verde.
2. De 10 croquis del papá, al menos 7 quedan correctos con 3 correcciones o menos, y ninguna medida se lee mal sin aviso. Es la meta de D50 y sigue pendiente: no hay registro de que se haya hecho.
3. La cocina de FVDM entra a 1:75. Contra el PDF, están 9 de cada 10 muros, ninguna medida comprobada se aparta más de 2 cm y lo dudoso queda marcado. Estos números son una propuesta.
4. El papá completa el recorrido de la sección 5 en su iPad, sin ayuda.
5. No queda abierta ninguna falla que pierda trabajo, cambie una medida callada o impida seguir.

**Prueban:** Amaru primero, para sacar lo evidente; después su papá.
**Depende de:** nada externo.
**Decisiones que la bloquean:** el sí para juntar en `main`; aplicar las migraciones; publicar sin poder volver atrás, o esperar un respaldo que se restaure bien.

### Fase 2. La peluda: planos complejos, desniveles e instalaciones

**Objetivo.** Que un proyecto real y grande se pueda trabajar entero.

| Etapa | Qué entra | Terminado cuando | Hoy |
|---|---|---|---|
| 2A Planos grandes | Leer la hoja completa: dibujo recortado, muros separados por pilares, puertas y campanas segmentadas, códigos de equipos como `R30` | 5 planos reales con 9 de cada 10 muros correctos, y lo dudoso preguntado | A medias: dos planos reales y un arreglo sin integrar |
| 2B Desniveles | Pisos a distinta altura, peldaños, rampas, pendiente hacia la canaleta | "Ese sector está 15 cm más arriba" se ve igual en plano, maqueta y corte | Sin empezar |
| 2C Instalaciones | Agua, desagüe, gas, electricidad y extracción como capas; avisar qué le falta a cada equipo | Un proyecto real con sus puntos en PDF y DXF, revisado por el papá | Sin empezar: `instalaciones-capas` está vacía. Las piezas editables permiten anotar un desagüe o una ventilación en un muro |
| 2D Mesa y asistente | Barra izquierda, croquis, plano y render en una pantalla; que el asistente busque cómo resolver lo que se le pide | 27 de 30 frases reales resueltas o preguntadas con opciones, y ninguna aplicada a medias | Sin empezar |

**Orden:** 2A, 2B, 2C. La 2D puede ir en paralelo cuando la fase 1 esté junta. Los desniveles van antes que las instalaciones porque la pendiente del desagüe depende del piso.

**Prueban:** el papá, con proyectos suyos. Amaru revisa que el resultado sirva.
**Depende de:** la fase 1 junta.
**Bloquea a Amaru:** 3 planos reales más, uno de ellos con desniveles; el listado de equipos de FVDM, porque el PDF trae solo códigos; y qué instalaciones dibuja su papá y cuáles deja al especialista. La app no calcula diámetros ni caudales.

### Fase 3. Render que no parezca IA

**Objetivo.** Una foto que se le pueda mandar al cliente, sin ocupar el iPad.

**Hoy.** El motor, la pantalla para confirmar, el tope de gasto y la conexión están escritos. Ya hay una foto de la cocina de FVDM hecha con el procesador. Se ve correcta, pero todavía de maqueta: muebles genéricos, acero muy parejo y poca vida. **En Modal nunca ha corrido:** la llave funciona, pero la cuenta no tiene medio de pago, según la sesión que lo probó hoy.

**Terminado cuando:** la foto vuelve a la app en menos de 5 minutos; el costo real queda anotado y bajo el tope; cancelar corta el cobro; y de 5 fotos, el papá mandaría 4 a un cliente sin retocarlas.

**Prueban:** Amaru, el costo y la cuenta; su papá, la calidad.
**Depende de:** la fase 1 para los materiales, y de la fase 4 para que los equipos se vean reales.
**Bloquea a Amaru:** poner la tarjeta en Modal con tope, y aprobar D60, la decisión de usar Blender en Modal con confirmación y tope mensual. Una prueba con lo ya preparado cuesta como máximo USD 0,20, según su README. Un render normal, hasta unos USD 0,55.

### Fase 4. Librería con equipos de verdad

**Objetivo.** Que los equipos del proyecto sean los que se van a comprar, con ficha y fuente.

**Regla:** los de marca están bloqueados y solo se cambian por otro modelo; los propios se editan por partes.

**Hoy.** La pantalla y el buscador de a un producto están en `main`. El bloqueo y las etiquetas están en `maqueta-edicion-libre`, con una migración sin aplicar. No existe la carga de catálogos completos ni el conversor de los 3D del fabricante.

**Terminado cuando:** hay 30 equipos de los que más usa el papá, con medidas, requisitos y fuente, revisados por una persona; ningún dato sin fuente aparece como cierto; y repetir la carga no duplica.

**Prueban:** el papá elige y revisa los 30.
**Depende de:** `maqueta-edicion-libre` en `main`.
**Bloquea a Amaru:**

- Una clave nueva de Firecrawl. La actual quedó expuesta en un chat (R-5).
- **True prohíbe el uso comercial de su sitio sin permiso escrito.** Sin ese permiso, no se carga. Los términos de Rational no se han leído.
- La lista de 30 equipos, y qué marcas de abatidores y ablandadores usan.

Recomiendo partir por esos 30 equipos y no por catálogos completos: sirve antes y no depende de recorrer un sitio entero.

### Fase 5. Entrega que se puede construir y vender

**Objetivo.** Que lo que sale de la app se entregue sin rehacerlo en otro programa.

**Entra:** cotización con precios reales, láminas de fabricación, normas confirmadas, instalaciones, renders y comparación, en un solo paquete atado a una versión. Lo provisional bloquea la entrega.

**Hoy.** Cotización, láminas, normas y comparador existen por separado, en ramas. Falta que las láminas usen las piezas editables, que la librería guarde precios y que alguien arme el paquete.

**Terminado cuando:** un proyecto real se entrega completo desde la app, el total calza con el cálculo a mano, un maestro fabrica un mesón con la lámina sin pedir medidas, y Amaru sabe cuántas horas se ahorraron.

**Prueban:** Amaru, la cotización; su papá, las láminas; un maestro, la fabricación.
**Depende de:** fases 2, 3 y 4.
**Bloquea a Amaru:** el formato de entrega, los precios y sus márgenes, y cuánto demora hoy un proyecto, para poder comparar.

### Fase 6. Que funcione siempre, y después venderla

**Objetivo.** No depender de que el MacBook esté encendido, y recién entonces abrirla a otros.

**Terminado cuando:** la app vuelve sola tras un corte de luz; un respaldo se restaura con los mismos planos; y funciona un mes sin que Amaru la levante a mano.

**Hoy.** Corre en el Mac, por Tailscale, y no parte sola al reiniciar (R-6). El único respaldo que hay en el Mac figura "sin verificar", porque la restauración de prueba falla (R-7). **El respaldo no espera a esta fase: se arregla en la fase 1.**

**Bloquea a Amaru:** dónde queda el equipo encendido. Para vender hacen falta además pagar la IA por uso (D44) y una revisión de seguridad para uso público. Hoy la regla es que corre en su Mac, sin VPS.

## 3. Levanta, fase por fase

Hay dos Levanta. **La primera** es un prototipo que se abre en Safari, mide apuntando a las esquinas y está corriendo en el Mac. **La v2** reemplaza ese método: se camina, el teléfono saca las fotos, el programa saca la forma y una medida conocida le da el tamaño. Todo lo que sigue es la v2, y vive en `levanta-v2-integracion` (`3fe4a87`), que ya contiene las otras siete ramas de Levanta.

Pruebas de hoy en esa rama: todo pasa salvo una prueba, que necesita Sculta y en la copia no estaba. Nada de eso demuestra que mida bien una pieza real.

### Levanta 1. Una pieza real, con el tamaño correcto

**Objetivo.** Saber si el método funciona. Es la duda más grande de todo Levanta y la más barata de resolver.

**Entra:** abrir la app en el iPhone, caminar por una pieza simple, reconstruir en el Mac y dar una medida.

**Hoy.** La app nunca se ha abierto en un teléfono. La reconstrucción nunca ha visto fotos reales, porque COLMAP no está instalado. Con piezas inventadas avisa de más: duda de 1 de cada 4 buenas, y de casi todas las que tienen espejos, según el traspaso.

**Terminado cuando:** en 2 de 3 piezas reales salen todas las esquinas, con error mediano de 3 cm o menos y ninguno de más de 8 cm, comparado con 10 medidas de láser o huincha.

**Si no llega a eso, se para** y se cambia la captura al seguimiento de movimiento del teléfono (ARKit y ARCore), antes de construir más.

**Prueba:** Amaru, en su casa. Su papá, después.
**Bloquea a Amaru:** el sí para instalar `pycolmap` en su Mac, que es gratis, y permitir que sus propias fotos se guarden y procesen ahí. Para esta prueba las fotos se pasan a mano al Mac; no hace falta encender la subida ni mandarlas a la IA.

### Levanta 2. La pieza llega sola a ArquiAgent

**Objetivo.** Medir en la obra y encontrar el plano listo en la mesa.

**Hoy.** El camino está conectado y probado con una pieza inventada, según el traspaso. Está apagado: la subida tiene llave y falta la migración. En `main` ya existe Levantamientos, pero solo entiende el formato anterior; el lector nuevo viene en la rama.

**Terminado cuando:** 3 piezas reales pasan del teléfono a un plano sin copiar archivos; cada medida de cámara sale con "≈"; un corte de internet no pierde fotos; y otra organización no ve nada.

**Prueban:** Amaru mide; su papá abre el plano y lo corrige.
**Depende de:** Levanta 1 aprobada y ArquiAgent 1 en `main`.
**Bloquea a Amaru:** aplicar la migración de escaneos, mostrar el esquema `levanta` en Supabase, y decidir cuánto se guardan las fotos. La propuesta es borrarlas al aprobar el levantamiento.

### Levanta 3. Reconoce los equipos y arma el 3D

**Objetivo.** Que la pieza llegue con sus equipos puestos, y no solo con muros.

**Entra:** Opus nombra lo que ve y Sculta construye el 3D. El código mide; la IA nunca pone un número. Leer placas, cruzar con la librería y conversar la escala: "estoy usando el horno como referencia".

**Hoy.** Escrito y apagado. Falta usar la hoja carta como referencia, guardar el 3D a tamaño real y confirmar equipos desde el teléfono.

**Terminado cuando:** en 3 cocinas reales nombra bien 8 de cada 10 equipos grandes, no inventa ninguno, y corregir uno toma una frase.

**Prueban:** el papá, que conoce los equipos.
**Depende de:** Levanta 2, y la librería de la fase 4 para el cruce.
**Bloquea a Amaru:** permitir mandar fotos a la IA, y la misma lista de 30 equipos.

### Levanta 4. Obras difíciles

**Objetivo.** Usarla en cualquier local, no solo en una pieza ordenada.

**Entra:** varios recintos unidos, desniveles, espejos y acero brillante, muros inclinados, obra gruesa, y Android.

**Terminado cuando:** 5 locales de clientes se levantan en una sola visita, sin volver a medir.

**Hoy.** Sin empezar. No conviene partir antes de tener medido Levanta 1.
**Depende de:** Levanta 3 y los desniveles de ArquiAgent 2B, porque el plano tiene que poder guardarlos.
**Bloquea a Amaru:** permiso de cada cliente para fotografiar.

## 4. Lo que hay que ordenar antes de juntar

1. **Tres migraciones tienen el mismo número**, `20261222160000`: cotización, etiquetas de la librería y escaneos de Levanta. Ninguna está aplicada, según sus traspasos. Queda la cotización con ese número, etiquetas pasa a `20261222161000` y Levanta a `20261222162000`. Hay una cuarta, para nuevos formatos de archivo, que no choca.
2. **Dos decisiones distintas se llaman D59.** Queda D59 para importar, D60 para render y D61 para Levanta.
3. **Publicar es de ida.** La versión nueva guarda materiales, luces y partes que la actual no entiende.
4. **Hay planos de clientes dentro de git.** Están en la rama `claude/focused-gates-4lw8ev`. El repositorio es privado y su nota dice que Amaru lo autorizó, pero `AGENTS.md` lo prohíbe para `reference/`. Si esa rama se junta, quedan en la historia para siempre. Recomiendo pasar solo el código y los arreglos, y dejar los PDF fuera de `main`.

**Choques al juntar,** simulados hoy en este orden:

| Orden | Rama | Archivos con choque |
|---|---|---:|
| 1 | `maqueta-materiales-pisos` | 0 |
| 2 | `render-modal-realista` | **29** |
| 3 | `lapiz-marcar-seleccion` | 3 |
| 4 | `comparar-versiones` | 3 |
| 5 | `cortes-elevaciones` | 4 |
| 6 | `revision-normas` | 2 |
| 7 | `lista-equipos-cotizacion` | 4 |
| 8 | `maqueta-edicion-libre` | **16** |
| 9 | `importar-pdf-cad` | 4 |
| Aparte | `levanta-v2-integracion` | 9 |

Es un mínimo: los choques de sentido, como que la cotización lea los materiales nuevos, Git no los muestra. Levanta no entra en la rama de la fase 1; se junta cuando pase su primera prueba real.

## 5. Siguiente paso: cerrar el testing de la fase uno

**Regla mientras dure:** no se abren funciones nuevas de ArquiAgent. Solo se junta, se prueba y se arregla.

### Paso 1. Una sola rama con todo (agentes, en la nube)

Rama `integracion-fase-1`, desde `main`. Una sola sesión, en el orden de la tabla, probando después de cada unión.

- **Tanda A:** de materiales a cotización. Con esto ya se puede probar.
- **Tanda B:** piezas editables e importar planos, con el arreglo de los planos reales rehecho ahí.
- Dentro van también las 5 pruebas de fecha, los números de migración y las 2 pruebas de navegador que están en rojo. Estas últimas avisan que pedir otro cambio puede no guardar el anterior.
- Aparte, arreglar la restauración del respaldo.

**Listo cuando** todo está en verde, otra sesión la revisó, un plano guardado por la versión actual abre igual, y uno con materiales, luces y partes se guarda, se deshace y se vuelve a abrir completo.

### Paso 2. Los planos reales (agentes)

1. FVDM, zona de la cocina: contar muros, vanos y equipos contra el PDF, y comprobar 10 cotas.
2. SANAGUS, planta: lo mismo. Si la hoja completa no sale, se anota y pasa a la fase 2A. No se deja la fase 1 abierta por eso.
3. Los 10 croquis del papá, con la hoja de resultados: correcciones por croquis y medidas mal leídas.

### Paso 3. Amaru, unos 20 minutos

En el iPad, en una copia de prueba y sin tocar la app en uso: abrir FVDM, mover un equipo hablando, rodear dos con el lápiz, poner porcelanato 20 × 20, cambiar una repisa por rejilla y ver el total de la cotización. Lo que falle se dicta tal cual, y se arregla antes de pasarle la app a su papá.

### Paso 4. Su papá, unos 45 minutos, sin ayuda

Un proyecto simple suyo, de principio a fin:

1. Crear el plano desde una foto o un PDF.
2. Corregir tres cosas, una con el lápiz y otra hablando.
3. Cambiar el piso y una pieza en la maqueta.
4. Mirar los avisos de normas y decir cuáles están mal.
5. Poner dos precios y sacar el PDF.
6. Decir qué le faltó para usarla en un trabajo de verdad.

Amaru mira y anota sin explicar. Se cuenta cuántas veces se quedó pegado, en qué paso y cuántas frases no entendió la app.

### Paso 5. Cerrar

| Resultado | Qué se hace |
|---|---|
| Terminó solo y no hay fallas graves | Respaldo comprobado, sí de Amaru, migraciones, `main` y publicar. **Fase 1 cerrada; parte la 2A** |
| Terminó con ayuda | Se arreglan los tres peores tropiezos y se repite solo esa parte |
| No terminó, o se perdió trabajo | No se publica. Se arregla y se repite completo |

**Mientras tanto, en paralelo:** la primera pieza real de Levanta. No toca las ramas de ArquiAgent, y su resultado decide si la v2 sigue como está.

## 6. Lo que solo Amaru puede resolver

**Ahora, para cerrar la fase 1**

1. Decir sí a armar la rama única y a congelar las funciones nuevas mientras se prueba.
2. Juntar los 10 croquis de su papá y fijar un momento para la prueba.
3. Al final: escribir la contraseña de la base para el respaldo, aplicar las migraciones y dar el sí a `main`.

**Ahora, para Levanta**

4. Sí a instalar `pycolmap` en el Mac, y elegir una pieza de su casa con 10 medidas tomadas.

**Para que no se atrasen las fases que siguen**

5. Tarjeta en Modal con tope, y aprobar D60.
6. Clave nueva de Firecrawl, permiso escrito de True y la lista de 30 equipos.
7. Tres planos difíciles más, uno con desniveles, y el listado de equipos de FVDM.
8. Decidir si los PDF de clientes pueden quedar en git.

## 7. Resumen para leer en una llamada

**ArquiAgent está en la fase uno, en testing.** Casi todo está construido, pero repartido en nueve ramas sin juntar, así que todavía no se puede probar completo. **Levanta también está en su primera fase:** está construida y conectada, pero nunca ha medido una pieza real.

Lo que viene en ArquiAgent es juntar todo en una sola rama, probarla con planos reales y que tu papá haga un proyecto entero sin ayuda. Si lo logra, se cierra la fase uno y empieza la peluda: planos complejos, desniveles e instalaciones.

Un aviso importante: los dos planos reales que ya entregaste hoy no entran bien. Uno lo rechaza y el otro entra sin muros. Hay un arreglo escrito que los mejora, y falta integrarlo.

**De ti necesito cuatro cosas ahora:** el sí para juntar todo y no agregar funciones nuevas mientras se prueba; diez croquis de tu papá; una hora para que él la pruebe; y el sí para instalar en tu Mac el programa gratuito que necesita Levanta, más una pieza de tu casa medida con láser.

Después vienen la tarjeta en Modal, la clave nueva de Firecrawl y la lista de los treinta equipos que más usan.
