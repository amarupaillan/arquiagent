# Encargo 13 — Darle forma a los datos: fichas, librería, cortes y BIM

Pedido de Amaru del 26 de diciembre de 2026 (dictado; resumen fiel):

> "Yo agregaba un plano y me daba 500 errores. Eso es porque había 500 lugares donde decía cuadradito, número 10, y había que ir a la ficha, al catálogo, que decía número 10 es tal equipo. Ahora lo que hay que hacer es darle forma a la data. [...] Que la librería acepte cualquier tipo de formato, sobre todo de 3D y 2D. [...] ¿Cómo agregamos los equipos a la librería? ¿Cómo identificamos estos equipos? ¿Dónde subimos el catálogo o la ficha de cada plano con cada equipo? Luego los cortes: para maquetarlo y que aparezca el techo. Y transformar todo esto en formato BIM, o Revit [...] que también agreguemos instalaciones: ventilación, desagüe, electricidad, todo."

Reglas de siempre: nada se inventa (dato sin fuente = provisional), la IA propone y el humano aprueba, repositorio público (sin nombres ni planos de clientes: "Plano A/B"), una rama por parte, PR con sí del Revisor, unir solo con el sí de Amaru en el Integrador.

## A. Ficha del plano: número → equipo (dueño: Lector de planos, con Catálogo)

El problema: un plano trae cientos de etiquetas ("10", "A01") y la relación número → equipo vive en otro documento (cuadro de equipos, listado, ficha). Hoy cada etiqueta sin relación es una duda aparte.

1. **Una duda por número, no por aparición.** Las 500 dudas se agrupan: "El 10 aparece 37 veces: ¿qué equipo es?". Responder una vez lo aplica a todas las apariciones de ese plano.
2. **Subir la ficha del plano.** En el plano, un lugar visible "Ficha de equipos": acepta PDF, Excel/CSV, imagen o DWG con el cuadro. Si el cuadro viene dentro del mismo plano (tabla en la lámina), se detecta solo. Se lee como tabla: número, descripción, marca, modelo, cantidad, medidas si vienen.
3. **Calce contra la librería**, en orden: marca+modelo exactos → código → descripción parecida (propuesta, nunca aplicada sola). Cada fila queda en uno de tres estados: calzado, propuesto (el arquitecto confirma) o sin calce (crea un equipo provisional con lo que diga la ficha, marcado provisional).
4. **Comprobaciones en código:** cantidad de la ficha contra apariciones en el plano; números del plano que no están en la ficha y al revés. Se muestran como lista corta, no como errores sueltos.
5. La ficha queda guardada con la revisión del plano (rastreable) y se puede reemplazar: crea revisión nueva.

## B. Librería: cualquier formato, 2D y 3D (dueño: Catálogo)

1. Tabla de formatos con estado real (abre / abre parcial / no abre y por qué): 3D — GLB/GLTF, OBJ, FBX, STEP/STP, IGES, DWG 3D, DXF 3D, 3DS, DAE, STL, SKP, IFC, RFA/RVT. 2D — DWG, DXF, PDF, SVG, imagen. Lo que no se pueda leer gratis (RFA/RVT: solo imagen y medidas) se dice en pantalla y se ofrece el camino (pedir IFC, DWG o STEP al fabricante).
2. Un solo lugar para agregar: arrastrar archivo(s) o carpeta; cada equipo junta su 3D, su símbolo 2D en planta, su ficha técnica (PDF) y sus puntos de instalación. Lo ya hecho de carpeta (#73) es la base.
3. Catálogo de fabricante (PDF o Excel con muchos equipos): se lee como tabla y propone altas en lote; cada dato lleva su fuente; lo que falte queda provisional.
4. Licencia y origen obligatorios por marca (ya existe); originales bloqueados, propios editables (#56).

## C. Cortes para la maqueta (dueño: Maqueta y componentes)

Que el techo y las alturas salgan de cortes: el arquitecto dibuja o sube un corte (línea de corte en planta + perfil con alturas), y de ahí salen altura de cielo, forma del techo, pendientes, vigas y cenefas. Primero inventario de lo que ya existe (forma del techo en Propiedades, cielo curvo, láminas con cortes derivadas) y propuesta corta de lo que falta, antes de programar.

## D. BIM e instalaciones (dueños: Instalaciones + Maqueta; exportación con Levanta y 3D si retoma)

1. **Formato:** exportar **IFC** (formato abierto de BIM; Revit, ArchiCAD y visores gratuitos lo abren). Escribir `.rvt` nativo no es posible sin Revit; se dice así. La exportación sale del modelo semántico (`plan-core` + escena), en un proceso aparte, con versión fijada y licencia revisada, y se valida abriéndola con un lector independiente en las pruebas.
2. **Qué lleva:** muros, vanos, losas, cielo/techo, recintos, equipos con marca/modelo/código y sus propiedades; provisional marcado como propiedad.
3. **Instalaciones como datos del modelo**, por etapas: (a) puntos por equipo — agua fría/caliente, desagüe, gas, electricidad (fase, potencia), extracción — desde la ficha del fabricante, con fuente; (b) puntos en el plano con altura; (c) redes (ductos, cañerías, canalizaciones) como trazados que el arquitecto dibuja o la IA propone; (d) todo eso al IFC como sistemas. Operaciones nuevas van primero a `ops-schema` con sus pruebas. Las guías de instalaciones ya escritas son la base de conocimiento.

## Orden

A primero (es lo que hoy rompe el uso). B en paralelo. C y D empiezan por un diseño corto (una página en `docs/partes/`) que Amaru ve antes de programar lo grande.

## E. Agregado de Amaru (26 dic): infraestructura primero, explicar en la app, convertidor

> "Quiero que en la app expliques más [...] qué formato hay que poner exacto. [...] No te voy a agregar las cosas ahora porque no tengo los equipos listos [...] el lunes puedo empezar a mover los hilos para que los proveedores me pasen todas las fichas. Pero que la app esté con la infraestructura para que funcione. Hay que prever el peor de todos los casos: que hay un formato que no funcione, que tengamos un transformador de formatos. [...] La idea es que pasemos un plano 2D en AutoCAD a BIM, y que al tiro se pueda maquetar en 3D, y renderizar si tenemos los equipos."

1. **No esperar datos reales.** Todo se construye y se prueba con archivos públicos o hechos por nosotros, uno por formato, incluidos casos malos (archivo roto, vacío, unidades raras, 3D sin medidas, 2D donde se esperaba 3D).
2. **Explicar en la app** (dueños: Diseño con cada área): en cada lugar donde se sube algo, a la vista y sin abrir ayuda: qué formatos acepta, cuál conviene pedirle al proveedor, qué pasa con cada uno, tamaño máximo, y un ejemplo. Cuando algo falla, el mensaje dice qué pasó, por qué, y qué hacer (convertir, pedir otro formato, cargar a mano). Nunca "error" a secas.
3. **Convertidor de formatos** (dueño: Catálogo, sobre `model-convert`): una sola entrada que recibe cualquier archivo, dice qué es, lo convierte al formato interno (GLB para 3D, DXF/SVG para 2D) o explica por qué no puede y ofrece el camino. Tabla de formatos visible en la app, generada desde el mismo código que convierte (para que no mienta).
4. **Cadena completa como objetivo de prueba:** plano 2D de AutoCAD → modelo → IFC → maqueta 3D → render si están los equipos. Una prueba de punta a punta con un plano público; cada eslabón que falte se reemplaza por provisional marcado, no se cae.
5. **Una lista para el proveedor:** texto corto que Amaru puede mandar el lunes: qué archivos pedir por equipo (3D en STEP/IFC/DWG 3D, símbolo 2D en DWG, ficha técnica PDF con conexiones) y en qué orden de preferencia.

## F. Proyectos, carpetas y zonas (pedido de Amaru, 26 dic)

> "Agregar el sistema de proyectos y carpetas. Porque van a haber proyectos muy grandes donde no voy a poder renderizar el plano completo. [...] que esté la opción de agregar plano puntual para hacer pruebas, o proyecto. Cuando agrego un proyecto nuevo tengo que darle todo el contexto: todos los planos, de qué se trata, dónde está, las fichas, los cortes, instalaciones [...] decirle si es un proyecto de cocina solamente, que es con lo que vamos a iniciar; después casinos de comida, etc. [...] Selecciono una zona del proyecto y que vaya renderizando todas las partes. Le puedo pasar cuatro planos pequeños de distintas zonas y que la app arme internamente el plano completo; después le pido la zona y entiende que es una zona del plano completo."

Propuesta del coordinador (a validar en una página de diseño antes de programar):

1. **Dos entradas al empezar:** "Plano suelto" (prueba rápida, como hoy) o "Proyecto".
2. **Proyecto = carpeta con contexto.** Ficha del proyecto (nombre, qué es, dónde, tipo: por ahora solo "Cocina"), y documentos por clase: planos, fichas de equipos, cortes, instalaciones, catálogos, fotos. Un resumen del proyecto que reciben todas las llamadas de IA de ese proyecto. Un plano suelto se puede mover después a un proyecto.
3. **Plano maestro del proyecto:** un solo sistema de coordenadas (mm). Cada plano o lámina se **ubica** dentro de él. Varios planos chicos se arman en el maestro: la app propone el calce (ejes, muros compartidos, cotas, solapes) y el arquitecto lo confirma; si no hay cómo calzar, pregunta. Nunca calza sola.
4. **Zonas:** regiones con nombre dentro del maestro (para cocina: recepción, bodega, frío, preparación, cocción, lavado, entrega…), dibujadas por el arquitecto o propuestas desde los recintos. Lienzo, maqueta y render trabajan **una zona a la vez**, cargando solo esa zona y un borde de contexto de las vecinas; el resto queda como silueta.
5. **Derivados por zona y del total:** render y maqueta por zona; lista de equipos, cuadro de instalaciones, cotización e IFC del proyecto completo. Todo apunta a revisiones (regla 5).
6. **Etapas:** (a) proyecto + carpetas + contexto; (b) zonas sobre un plano grande; (c) armar el maestro desde varios planos; (d) maqueta y render por zona.

Dueños: diseño de datos y zonas, Rendimiento (ya hizo lectura por zonas); pantallas, Diseño; lo que toque base de datos va como migración aditiva, en rama, y se aplica solo con respaldo y el sí de Amaru.

## G. Decisiones de Amaru (26 dic, tarde)

- **No hace falta el `.rvt` nativo.** IFC basta. "Quiero que el estándar sea que todos los proyectos se hagan en BIM", porque BIM no quita entregar de la manera tradicional (PDF, DXF).  → Todo proyecto nace exportable a IFC; no es un modo aparte.
- **Proyectos:** "que la app tenga esa mirada global [...] yo le paso todas las partes del proyecto, del plano completo, y que me ayude a armarlas [...] y después no voy a estar viendo el inmenso plano de una pura vez, sino por partes."  → Confirma plano maestro + zonas: la app ayuda a armar el total y se trabaja por partes.
- **Plano maestro BIM, sin dibujarlo entero:** "ese plano maestro debe incluir el 2D, las fichas, los cortes y también instalaciones. Tiene que ser como un plano maestro BIM, pero que no esté renderizando todo el rato, porque [...] me explota el iPad o el computador."  → El maestro es datos completos; en pantalla solo la zona abierta; 3D y render a pedido y por zona.
