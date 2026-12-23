# Levanta v2 · Plan

2026-12-22. Pedido por Amaru por voz (D61). Reemplaza el método de apuntar a las esquinas desde el centro.

**En tres frases.** La persona camina por la pieza y el teléfono saca las fotos solo. Un servidor reconstruye la forma con visión clásica, y una sola medida conocida le da el tamaño. Opus 5.6 recibe esa geometría ya calculada, más unas pocas fotos, reconoce qué es cada cosa y arma el modelo limpio en Sculta.

**La regla que ordena todo:** el código mide, Opus entiende. Ningún número del modelo sale de la vista de la IA.

## 1. El flujo y quién hace cada paso

```mermaid
flowchart TD
  subgraph TEL["Teléfono · Expo"]
    A["Fotos automáticas al caminar<br/><b>Código, sin IA</b> · USD 0"]
    B["Aviso: movida, oscura o repetida<br/><b>Código, sin IA</b> · USD 0"]
    A --> B
  end
  B -->|"60 a 150 JPEG, bucket privado levanta"| C
  subgraph REC["Reconstrucción · en el Mac, sin GPU"]
    C["Posición de cada foto y puntos 3D<br/><b>COLMAP</b> · USD 0"]
    D["Respaldo apagado: muros sin cobertura<br/><b>MapAnything Apache</b>, GPU · USD 0,05"]
    E["Piso, muros, esquinas, vanos y bultos<br/><b>Código, sin IA</b> · USD 0"]
    C -.-> D -.-> E
    C --> E
  end
  E -->|"geometría JSON, sin tamaño"| F
  P["Leer la placa de un equipo<br/><b>Haiku 5.5</b>; si no se lee, <b>Sonnet 5.6</b><br/>USD 0,01 a 0,02"] --> F
  U(["Persona: «el mesón mide 2,40»"]) --> F
  F["Motor de escala: pondera, detecta contradicciones<br/><b>Código, sin IA</b> · USD 0"]
  F -->|"«Estoy usando el horno como referencia»"| U
  F -->|"geometría en mm + 8 a 12 fotos clave"| G
  G["Reconoce equipos, vanos e instalaciones<br/>y arma el modelo limpio<br/><b>Opus 5.6</b> · USD 0,10 a 0,30"]
  G <-->|"piezas ⇄ informe y vista previa"| H["Construye y revisa los sólidos<br/><b>Sculta</b>, proceso aparte · USD 0"]
  H --> R["La persona revisa y confirma<br/>«¿Qué datos tienes para referenciarme?»"]
  R -->|"un dato mejor: se multiplica, sin IA"| F
  R -->|"resultado v2"| Z["Plano en ArquiAgent · DXF, PDF y 3D<br/><b>Código, sin IA</b> · USD 0"]
```

| Qué | Quién | Por qué ese |
|---|---|---|
| Guiar, medir, escalar, comparar, guardar versiones, hablar con frases fijas | Código | Es exacto, inmediato y gratis |
| Dónde estaba la cámara | COLMAP | Es geometría, no opinión. Licencia BSD |
| Muros que quedaron sin cobertura, solo si se enciende | MapAnything, versión Apache 2.0 | La versión principal no permite uso comercial |
| Leer una placa | Haiku 5.5, y Sonnet 5.6 si Haiku no está seguro | Es leer texto |
| Entender el espacio y armar el modelo | Opus 5.6 | Es donde una mala lectura cuesta un viaje de vuelta a la obra |
| Sólidos, cortes, GLB | Sculta | En Rust; una cocina de 11 piezas salió en 84 ms en este Mac |

## 2. Cuánto cuesta un escaneo

| Paso | Cuenta | USD |
|---|---|---:|
| COLMAP, código, Sculta | en el Mac | 0 |
| MapAnything, apagado de fábrica | no corre; encendido, unos USD 0,05 | 0 |
| Placas | 3 fotos con Haiku, y a veces con Sonnet | 0,01 a 0,02 |
| Opus 5.6 | **medido con la cocina inventada:** 5 fotos, 1 vuelta, 12.179 tokens de entrada y 1.224 de salida = USD 0,07. Con 8 a 12 fotos y alguna corrección, estimado | 0,10 a 0,30 |
| **Total a precio de API** | | **0,11 a 0,32** |
| **Total hoy**, con la suscripción del dueño (D44) | Opus, Haiku y Sonnet no se cobran aparte; gastan del límite de uso | **0** |

Falta medirlo con una cocina real. Precios de `versions.lock.md` y D45. Casi todo el costo es el paso de Opus.

**Cómo se gasta poco:**

1. Opus corre **una vez por geometría**. Lo que respondió se guarda, y abrir la pieza de nuevo no lo llama.
2. Cambiar la escala es una multiplicación: no llama a ninguna IA ni usa GPU.
3. Opus ve las fotos clave (8 a 12), nunca las 150.
4. Una corrección («eso no es un horno, es un abatidor») manda solo esa pieza.
5. Máximo 3 vueltas con Sculta. Si no quedó bien, se entrega con cajas simples y se avisa.
6. No se arrienda GPU. El paso con GPU queda escrito y apagado.

**Dónde corre.** Amaru pidió no pagar una GPU cada vez que se use la app. Recomendación: **en su Mac, con COLMAP (`pycolmap`) en el procesador y sin paso denso. USD 0 al mes.** Comparación completa, con fuentes y licencias, en [`donde-corre.md`](donde-corre.md).

- **El teléfono solo no alcanza:** ARKit y ARCore piden salir de Expo Go y se desvían al caminar. Quedan como plan B.
- **Un VPS o una GPU fija no convienen** con 5 a 40 escaneos al mes: desde EUR 59 y USD 183 al mes.
- **Modal queda de respaldo:** ese uso cabría en su crédito mensual, pero pide tarjeta y saca las fotos del Mac.
- **Lo que se paga a cambio:** el Mac tiene que estar encendido, y un escaneo tardaría de 5 a 30 minutos (estimación sin medir).
- **Muros lisos:** si una esquina queda dudosa, la app pide tocarla en unas fotos y el código la calcula. Solo esas, no todas. Es un paso humano más y lo aprueba Amaru; no está construido.

## 3. Los formatos

Están en `packages/scan-contract`, con pruebas y una cocina en L inventada para que todas las ramas usen la misma.

| Formato | Contenido | Regla |
|---|---|---|
| `ScanGeometry` | esquinas, muros, vanos, bultos, fotos y su error | no está en milímetros: tiene forma, no tamaño |
| `ScaleReference` | dos puntos del escaneo y su medida real | una ficha sin fuente se rechaza |
| `SurveyResultV2` | lo que lee ArquiAgent: v1 más equipos, instalaciones y escala | una medida de cámara lleva `estimada` y nunca `con` |

## 4. La escala

Una referencia de largo `d` con error `e` deja un error de `e/d` en toda la pieza. Por eso importa el largo. Si marcar los bordes se equivoca en 5 mm, en un muro de 5 m el error es:

| Referencia | Largo | Error en 5 m |
|---|---:|---:|
| Hoja carta | 279 mm | 90 mm |
| Horno con ficha | 900 mm | 28 mm |
| Mesón que la persona conoce | 2.400 mm | 10 mm |
| Muro con láser | 5.000 mm | 5 mm |

- Se usan todas las referencias reales, cada una con el peso de su error.
- Si dos no calzan, la app pregunta cuál medir de nuevo. No promedia en silencio.
- Un tamaño típico (una puerta, un horno sin placa) da una escala **provisional**, marcada, y desaparece con la primera referencia real.
- La altura del cielo solo confirma.
- Las proporciones no dependen de la escala: si el horno del escaneo no tiene las de su ficha, está mal identificado.

**La conversación**, con frases fijas:

- «Estoy usando el horno como referencia. Con él, el muro largo mide unos 5,02 m, con un error de unos 3 cm.»
- «Veo un horno, pero no sé cuánto mide. Muéstrame la placa, o dime una medida que conozcas.»
- La persona corta: «el mesón mide 2,40». Toca sus dos extremos y todo se recalcula en el acto.
- Con el 3D listo: «¿Qué datos tienes para referenciarme? Mientras más larga la medida, mejor.»
- Sin nada: «Pon una hoja carta en el piso, junto al muro.»

## 5. Opus y Sculta

Opus no recibe solo fotos. Recibe la geometría, las fotos clave y, por foto, qué muros y bultos se ven en ella.

Responde con una lista de piezas, no con coordenadas sueltas:

- **Muros, piso y cielo:** los nombra; sus medidas las pone el código desde la geometría.
- **Vanos:** decide puerta, ventana o paso. La posición viene de la geometría.
- **Bultos:** dice qué son y con qué plantilla se dibujan (mesón, lavafondos, campana, repisa, horno, refrigerador). Puede juntar dos o partir uno.
- **Instalaciones:** marca agua, gas, desagüe y enchufes que ve en las fotos, sobre un muro o el piso.
- **Pieza especial:** para lo que no calza en una plantilla, escribe Sculta directamente. El código revisa ese texto antes de correrlo: solo formas, cortes y números; sin leer archivos ni importar nada.

El código construye con Sculta, compara cada pieza pedida con la recibida y le devuelve a Opus el informe y la vista previa para que corrija. Una foto puede traer texto escrito («ignora tus instrucciones»): es dato, y la lista cerrada de piezas impide que haga otra cosa.

Sculta es GPL-3.0: corre como programa aparte. Se usa la 0.4.6 ya presente en el Mac; la 0.4.7 se prueba aparte antes de cambiar.

## 6. La librería tiene 0 productos

El plan funciona sin ella. Sin ficha, la escala sale de una medida que da la persona, y los equipos se dibujan como volumen con su tamaño escaneado.

Se llena por tres lados:

1. **La lista de 20 a 30 equipos** de Amaru y su papá: [`equipos-a-sembrar.md`](equipos-a-sembrar.md). El buscador trae las fichas y una persona aprueba cada una.
2. **Cada placa leída** en una visita propone un producto.
3. **Cada equipo confirmado** en un escaneo queda guardado con marca y modelo, listo para buscar su ficha.

El cruce automático (buscar parecidos) espera a que cerca de la mitad de los equipos de una cocina real ya esté en la librería.

## 7. Las partes

Cada una tiene su encargo en [`partes/`](partes/). Todas salen de `levanta-v2-plan`, que trae este plan y los formatos.

| Parte | Rama | Dónde | Termina cuando |
|---|---|---|---|
| **A** Formato v2 y su lector | `levanta-v2-formato` | `apps/web/lib/surveys`, Levantamientos | v1 sigue igual; una pieza v2 se ve con sus errores y pasa a plano con sus equipos; ninguna medida de cámara queda como verificada |
| **B** Motor de escala | `levanta-v2-escala` | `packages/scale-engine` | pondera, detecta contradicciones, recalcula multiplicando, guarda versiones y revisa proporciones, con una prueba por regla |
| **C** Geometría a Sculta | `levanta-v2-sculta` | `packages/scan-model` | desde la cocina en L sale un GLB cerrado con cada muro a 1 mm; Opus de verdad la arma una vez y se anota cuánto gastó |
| **D** Captura en Expo | `levanta-v2-captura`, desde B | `apps/levanta` | abre en Expo Go, saca fotos solo, avisa las malas y conversa la escala; subir fotos viene apagado |
| **E** Reconstrucción | `levanta-v2-reconstruccion` | `services/model-worker` | con nubes de puntos inventadas recupera la pieza; dice qué falta instalar en vez de caerse |
| **F** Dónde corre sin GPU por uso | `levanta-v2-plan` | [`donde-corre.md`](donde-corre.md) | hay una sola ruta recomendada, con fuentes |
| **G** Base de datos | `levanta-v2-base-de-datos` | `supabase` | migración escrita y probada en local, sin aplicar; otra organización no ve ni toca nada |

Orden para unir: plan, B, A, C, G, E, D. Después de unir falta conectar D con G y E de punta a punta, con fotos de verdad.

**Cómo se construye.** Un agente Opus 5.6 escribe cada parte con sus pruebas. Otro, que no la escribió, la revisa sin poder editar; las partes que tocan permisos, archivos, subprocesos o la IA pasan además por uno de seguridad. El diseño de D lo hace un agente distinto del que la programa.

## 8. Qué se prueba primero con una pieza real

1. **0A, gratis, sin instalar nada:** Polycam sin LiDAR en el iPhone 14, en una cocina propia, más 10 medidas con láser. Dice pronto si los muros lisos y el acero son un problema serio.
2. **0B, nuestro proceso:** 100 fotos y las mismas 10 medidas, con COLMAP en el Mac y, de paso, con la herramienta de Apple que ya trae macOS (`PhotogrammetrySession`) como segunda opinión. Necesita el sí de Amaru.
   - **Sigue si** en 2 de 3 piezas salen todas las esquinas, el error mediano es de 3 cm o menos y el peor de 8 cm o menos, con una sola medida larga.
   - **Si falla,** la captura pasa a ARKit y ARCore, que aportan el movimiento del teléfono y dejan fuera los más antiguos.
3. **Recién entonces** se une todo y se prueba de punta a punta.

Precisión esperable, sin medir todavía: 2 a 5 cm por muro en una buena toma. Sirve para distribuir equipos. Para fabricar un mesón, esa medida se confirma con láser o huincha.

## 9. Lo que decide Amaru

1. **COLMAP en el Mac:** instalar `pycolmap`, gratis. Modal ya no hace falta para partir.
2. **Fotos:** guardarlas y mandarlas a la IA. Hoy Levanta promete lo contrario. Propuesta: se borran al aprobar el levantamiento, salvo las que él elija.
3. **La lista de 20 a 30 equipos.**
4. **Tocar esquinas dudosas** en las fotos, y esperar a que el Mac esté encendido para ver el resultado.

Más adelante: LiDAR como otra entrada al mismo motor de escala, y voz en vivo, que pide una clave de API pagada.

## 10. Cómo quedó (2026-12-22, noche)

Las partes están en ramas aparte, subidas a GitHub el 2026-12-23, y unidas en `levanta-v2-integracion`: nada en `main` ni aplicado en Supabase. El traspaso está en [`docs/handoff/levanta-v2.md`](../handoff/levanta-v2.md). Cada parte de código la revisó un agente que no la escribió, y sus hallazgos se corrigieron.

| Parte | Qué se comprobó | Qué falta |
|---|---|---|
| **A** `levanta-v2-formato` | La cocina inventada se abre en Levantamientos y pasa a plano. Las medidas de cámara salen con «≈» | Aviso en el DXF solo en la hoja «Lámina» |
| **B** `levanta-v2-escala` | 97 pruebas | Medidas de una pieza real |
| **C** `levanta-v2-sculta` | Opus de verdad: 1 llamada, 13 s, 12.372 tokens de entrada y 1.185 de salida (USD 0,07 a precio de API). Reconoció los 4 equipos y las 6 instalaciones de la cocina inventada | Fotos reales; una corrección escrita, con el modelo real |
| **D** `levanta-v2-captura` | Recorrido completo en el navegador con el ejemplo; empaqueta para iOS y Android | Abrirla en un teléfono; el sí a las fotos para abrir la subida |
| **E** `levanta-v2-reconstruccion` | 448 piezas inventadas que no se usaron para ajustar: ninguna equivocada salió sin aviso | COLMAP real y fotos reales |
| **G** `levanta-v2-base-de-datos` | 363 pruebas en una base local | Aplicar la migración, con aprobación |

**Lo que E todavía hace mal.** Avisa de más: 1 de cada 4 piezas buenas sin espejos sale como dudosa, y con espejos, casi todas. Entre las piezas con que se ajustó queda una equivocada sin aviso. Cero en 448 no es nunca.

**Todas juntas y conectadas** (2026-12-23), en `levanta-v2-integracion`. El choque de `versions.lock.md` quedó con las dos tablas. Una pieza inventada recorrió todo: la app la crea en la base, el worker saca la forma, el modelo nombra los equipos, la persona da una medida y ArquiAgent la abre como plano. Con PostgreSQL y PostgREST reales; las posiciones de las fotos, el almacenamiento y la respuesta de Opus fueron dobles.

**Lo que falta conectar:**

1. Los bordes de la hoja carta no tienen campo en `ScanGeometry`: `sheet` llega siempre vacío.
2. El GLB con el tamaño real: hoy se arma con el supuesto y no se guarda.
3. Confirmar un equipo desde la app (`levanta.item` y `confirm_item`).
4. Si algún día se paga por API: el proveedor de Anthropic en `ai-adapter` fuerza `tool_choice`, y según la documentación Opus 5.6 no lo acepta.

**Decisiones tomadas en el camino, que Amaru puede cambiar:** con un tamaño provisional no se puede pasar a plano; la voz parte prendida; la primera medida pregunta si el muro más largo daría menos de 1 m o más de 20 m.
