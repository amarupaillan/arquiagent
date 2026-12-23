# Dónde corre la reconstrucción

Parte F, 2026-12-22. Precios y versiones vistos ese día. **[M]** = medido por otro, con su máquina. **[E]** = estimación nuestra, sin probar.

## Recomendación

1. **Corre en el Mac de Amaru, con COLMAP en el procesador y sin paso denso: USD 0 al mes y ninguna GPU.**
2. Las fotos dan la posición de la cámara y puntos sueltos; los muros lisos salen de sus esquinas, que la persona confirma tocándolas en las fotos, y una medida larga da el tamaño.
3. No se contrata un VPS ni una GPU fija; si depender del Mac encendido molesta, el mismo programa se manda a Modal, donde este uso cabe en el crédito mensual incluido.

## Las rutas

| Ruta | Fijo al mes | Tiempo por escaneo | Precisión esperable | Qué instalar o contratar | Riesgo |
|---|---:|---|---|---|---|
| **A. Mac, COLMAP sin paso denso (elegida)** | USD 0 | 5 a 30 min [E] | 2 a 6 cm en 5 m [E] | `pycolmap`: descarga de 21 MB, más sus dependencias | Fotos que no calzan en piezas lisas; Mac apagado |
| B. Mac, `PhotogrammetrySession` de Apple | USD 0 | «Minutos», según Apple, sin decir máquina | Sin dato para piezas | Nada: viene en macOS | Hecho para objetos, no para interiores |
| C. Mac, MapAnything | USD 0 | Sin dato | Sin dato | 4,9 GB de pesos y PyTorch | Casi seguro no cabe en 8 GB [E] |
| D. Teléfono da las posiciones (ARKit, ARCore) | USD 0, o USD 99 al año | Al instante | 6 a 12 cm solo con eso [E] | App propia, fuera de Expo Go | Se desvía al caminar |
| E. VPS sin GPU (Hetzner CPX42, 8 núcleos, 16 GB) | EUR 59,49 más IVA | 5 a 30 min [E] | Igual que A | Cuenta, servidor y mantenerlo | Se paga aunque no se use |
| F. Modal, pago por segundo | USD 0 de base | 10 min en CPU, o 3 min en GPU [E] | A, o A con muros densos | Cuenta con tarjeta | Las fotos salen del Mac |
| G. GPU fija (Runpod A4000 o Hetzner GEX45) | unos USD 183, o EUR 214 | 3 min [E] | Como F | Cuenta y administrar el servidor | Cara y casi siempre parada |

Las precisiones [E] salen de la simulación de más abajo; la de D supone que solo se usan las posiciones del teléfono.

## Por qué el Mac alcanza

- Sin CUDA, COLMAP hace [todo menos el paso denso](https://colmap.github.io/faq.html), y se puede correr entero en el procesador. Un desarrollador dice que el paso denso en CPU sería [«prácticamente inútil»](https://github.com/colmap/colmap/issues/2390) por lento. Por eso se elimina, no se traslada.
- Versión vigente: [COLMAP 4.2.1, 29-09-2026](https://github.com/colmap/colmap/releases). GLOMAP [ya no se mantiene](https://github.com/colmap/glomap) aparte: es el modo `global` de COLMAP. Empezar con el modo normal, que COLMAP describe como [el más robusto](https://colmap.github.io/faq.html).
- [`pycolmap` 4.2.1](https://pypi.org/project/pycolmap/#files) tiene paquete listo para Mac con Apple Silicon (20,8 MB), sin la interfaz gráfica que arrastra la versión de Homebrew.
- **Memoria.** COLMAP avisa que en CPU las fotos grandes [gastan mucha RAM](https://colmap.github.io/faq.html): achicarlas y limitar los hilos.
- **No usar LightGlue en este Mac.** [M] En un M5 Max de 128 GB, ALIKED con LightGlue tardó [entre 73 y 83 s para 120 pares, con 8,7 GB de RAM en CPU](https://github.com/colmap/colmap/issues/5042). No cabe en 8 GB. Se parte con SIFT, comparando cada foto con sus vecinas.
- **No encontramos** una medición publicada de COLMAP en un M2 de 8 GB con 60 a 150 fotos. Los 5 a 30 min son nuestros.

## ¿Se puede saltar el paso denso?

Sí, con una condición. Para un plano hacen falta planos y esquinas, no una malla. Lo comprobamos solo en papel: 3.000 repeticiones por caso, un muro de 5 m, una referencia de 2,40 m, toques con 3 píxeles de error. Error mediano, y el que se supera 1 de cada 10 veces:

| Calidad supuesta de las posiciones | Esquina en 2 fotos | Esquina en 4 fotos |
|---|---:|---:|
| Muy buena (3 mm y 0,03°) | 2 cm / 6 cm | 1 cm / 2 cm |
| Regular (1 cm y 0,1°) | 5 cm / 16 cm | 3 cm / 6 cm |
| Teléfono solo (2 cm y 0,3°) | 12 cm / 37 cm | 6 cm / 14 cm |

**Dos fotos no bastan para la meta de 3 cm.** La persona toca en dos y el programa propone la esquina en otras dos o más para que confirme. Los errores son supuestos: muestran qué importa, no qué va a pasar. Una esquina tapada por un mueble no se puede tocar y sigue como «no vista».

## La herramienta de Apple, en serio

- **Requisitos:** macOS 12 o posterior y una [GPU con 4 GB y trazado de rayos](https://developer.apple.com/documentation/realitykit/creating-3d-objects-from-photographs). Lo preguntamos en este Mac con un programa de tres líneas: `isSupported` responde **sí** (M2, macOS 26.2).
- **Lo bueno:** además de la malla, entrega [posiciones de cámara y nube de puntos](https://developer.apple.com/documentation/realitykit/photogrammetrysession/request), justo lo que necesitamos, y permite [ignorar la caja del objeto y apagar el recorte](https://developer.apple.com/documentation/realitykit/photogrammetrysession/configuration-swift.struct).
- **Lo malo:** Apple la documenta para rodear un objeto y pide [evitar lo reflectante, lo transparente y lo liso de un solo color](https://developer.apple.com/documentation/realitykit/capturing-photographs-for-realitykit-object-capture): acero y muros blancos. El modo «área» es para [terreno y superficies en relieve](https://developer.apple.com/videos/play/wwdc2024/10107/). No encontramos que Apple prometa ni prohíba interiores.
- **En el iPhone 13 y 14 no corre:** en iOS pide [LiDAR](https://developer.apple.com/documentation/realitykit/creating-3d-objects-from-photographs).
- **Uso:** segunda opinión gratis en la primera prueba. Si ubica más fotos que COLMAP, entra por la misma interfaz. No sirve en Linux ni en Modal.

## Qué puede hacer el teléfono

- **Expo Go no alcanza.** [No admite código nativo propio](https://docs.expo.dev/faq/), y ARKit y ARCore lo son. La [cámara](https://docs.expo.dev/versions/latest/sdk/camera/) y el [sensor de movimiento](https://docs.expo.dev/versions/latest/sdk/devicemotion/) sí vienen: sacan las fotos y dicen hacia dónde es abajo, pero no dónde está el teléfono.
- **App propia en iPhone:** con [cuenta gratis](https://developer.apple.com/support/compare-memberships/), hasta 3 equipos y se reinstala cada 7 días; pide Xcode, que este Mac no tiene. Con cuenta pagada, [USD 99 al año](https://developer.apple.com/help/account/membership/program-enrollment/). En Android se instala una [versión de desarrollo](https://docs.expo.dev/develop/development-builds/introduction/).
- **Precisión.** [M] En un recorrido interior de 84 m, ARKit (iPhone 12 Pro Max) terminó a [14 cm y ARCore (LG V60) a 9 cm](https://arxiv.org/abs/2207.06780); en otro de 145 m, a 79 y 12 cm. Es el error al final de caminatas largas, no el de una pieza. Apple avisa que el seguimiento [empeora frente a un muro liso](https://developer.apple.com/documentation/arkit/understanding-world-tracking).
- **Sirve como ayuda, no como reemplazo:** COLMAP puede [usar posiciones aproximadas](https://colmap.github.io/faq.html) al calcular. Es el plan si las fotos solas no calzan.
- **Profundidad:** la de ARKit [viene del LiDAR](https://developer.apple.com/documentation/arkit/arframe/smoothedscenedepth), y [RoomPlan](https://developer.apple.com/documentation/roomplan) también lo usa. La de ARCore está en [más del 85 % de los Android activos](https://developers.google.com/ar/devices), pero es [imprecisa en muros blancos](https://developers.google.com/ar/develop/depth).
- **Una sola foto con Core ML:** Depth Anything V2 Small pesa unos 50 MB. [M] Tarda [31 ms en un iPhone 12 Pro Max](https://huggingface.co/apple/coreml-depth-anything-v2-small). Da profundidad relativa: dice qué está más lejos, no cuántos centímetros. No sirve para medir. No encontramos datos de batería.

## Licencias para uso comercial

| Pieza | Código | Pesos | ¿Se puede vender? |
|---|---|---|---|
| COLMAP y GLOMAP | [BSD](https://github.com/colmap/colmap#license); sus dependencias van aparte | no tiene | **Sí** |
| MapAnything `-apache` | [Apache 2.0](https://github.com/facebookresearch/map-anything) | [Apache 2.0](https://huggingface.co/facebook/map-anything-apache) | **Sí** |
| MapAnything normal | Apache 2.0 | [CC BY-NC](https://huggingface.co/facebook/map-anything) | No |
| VGGT | [Propia, permite uso comercial, no militar](https://github.com/facebookresearch/vggt) | Solo [`VGGT-1B-Commercial`](https://huggingface.co/facebook/VGGT-1B-Commercial), pidiendo acceso; el original no | Sí, con ese |
| Depth Anything 3 Small y Base | [Apache 2.0](https://github.com/ByteDance-Seed/Depth-Anything-3) | [Apache 2.0](https://huggingface.co/depth-anything/DA3-BASE) | Sí; hay una [duda abierta](https://github.com/ByteDance-Seed/Depth-Anything-3/issues/203) por sus datos de entrenamiento |
| Depth Anything 3 Large 1.1 | Apache 2.0 | **Se contradice:** Apache en [su tarjeta](https://huggingface.co/depth-anything/DA3-LARGE-1.1), no comercial en el repo; [sin respuesta](https://github.com/ByteDance-Seed/Depth-Anything-3/issues/259) | No usar |
| Depth Anything V2 | Apache 2.0 | [Small, Apache; los demás, no comercial](https://github.com/DepthAnything/Depth-Anything-V2#license) | Solo Small |
| MoGe 2 | [MIT](https://github.com/microsoft/MoGe) | [CC BY-NC-SA](https://huggingface.co/microsoft/moge-2-vitl-normal) | No |
| Pi3 | BSD | [No comercial](https://github.com/yyfz/Pi3#-license) | No |

## GPU fija contra pago por uso

Un escaneo en Modal [E], con sus [precios](https://modal.com/pricing): 3 min de L4 más 4 núcleos y 16 GB, **USD 0,053**; o 10 min solo de CPU con 4 núcleos y 8 GB, **USD 0,042**. Con 40 escaneos al mes, unos USD 2. El plan Starter no tiene cuota e [incluye USD 30 de cómputo al mes](https://modal.com/pricing): **hoy costaría USD 0**, aunque [exige una tarjeta](https://modal.com/docs/guide/billing).

| Opción fija | Al mes | Conviene desde |
|---|---:|---:|
| [Runpod RTX A4000](https://www.runpod.io/gpu-models/rtx-a4000), USD 0,25 la hora, siempre encendida, sin contar disco | USD 183 | unos 4.000 escaneos al mes |
| [Hetzner GEX45](https://www.hetzner.com/dedicated-rootserver/matrix-gpu/), más EUR 209 de instalación | EUR 214 | unos 5.000 |
| [Hetzner CPX42](https://www.hetzner.com/cloud/regular-performance/), sin GPU | EUR 59,49 | unos 2.300, contra Modal en CPU |

Cuenta: (precio fijo + 30 de crédito) ÷ costo por escaneo, con 1 EUR = USD 1,10 aproximado. Con 5 a 40 escaneos no hay empate cerca. El VPS barato (CX43, EUR 16,49) figura como [no disponible](https://www.hetzner.com/cloud/cost-optimized/). `docs/SETUP.md` dice USD 30 a 40 por un servidor así: quedó viejo.

**MapAnything en CPU:** su código [elige CPU o la GPU del Mac](https://github.com/facebookresearch/map-anything/pull/131), así que correr, corre. No encontramos tiempos sin GPU. Sus pesos ocupan [4,9 GB](https://huggingface.co/facebook/map-anything-apache/tree/main) y este Mac recomienda usar hasta 5,7 GB para gráficos. Como referencia, [M] VGGT con 100 fotos usó [21 GB y 3 s en una H100](https://arxiv.org/abs/2503.11651).

## Qué cambia en el plan

- **Flujo y costos (secciones 1 y 2):** sale MapAnything del camino normal. Reconstruir pasa de USD 0,04 a **0**. Queda escrito y apagado, para muros sin cobertura.
- **Captura (D):** sigue en Expo Go. Falta agregar **confirmar esquinas** en 2 fotos y revisarlas en otras 2.
- **Reconstrucción (E):** su AC-E3 ya pide el camino sin paso denso. Falta recibir los toques y calcular la esquina. Usar `pycolmap`.
- **Espera:** el escaneo queda en cola hasta que el Mac esté encendido. En la obra no hay plano inmediato, así que la app debe avisar antes de irse si faltan fotos.

## Qué probar primero

1. Una cocina real: 100 fotos y 10 medidas con láser. Las mismas fotos por COLMAP y por la herramienta de Apple, en el Mac.
2. Anotar cuántas fotos ubica cada una, minutos, memoria y el error tocando esquinas en 2 y en 4 fotos.
3. **Sigue si** se ubica el 90 % de las fotos y se cumple la meta del plan: mediana de 3 cm o menos, peor caso de 8 cm.
4. **Si las fotos no calzan:** app propia con ARKit y ARCore. **Si calzan pero faltan muros:** MapAnything en Modal, dentro del crédito.

## Qué tiene que aprobar Amaru

1. Instalar `pycolmap` en el Mac. Gratis.
2. Que la persona confirme esquinas tocando fotos: es un paso más en la app.
3. Que el resultado espere al Mac encendido.

Nada más por ahora: ni Modal, ni VPS, ni cuenta de Apple. Mandar fotos a Modal sería otra aprobación, porque son de clientes.
