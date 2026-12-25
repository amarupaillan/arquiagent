# Reglas y contexto de Amaru (ArquiAgent / Levanta) — leer antes de trabajar
Versión: 23 dic 2026, 13:50 Chile. Fuente: palabras de Amaru en chat y llamadas. Si algo choca con esto, pregunta antes.

> Lo redactó otra sesión de Claude a partir de esas conversaciones, a pedido de Amaru. Solo lo que va entre comillas son sus palabras textuales.

## Cómo trabajar
- Idioma: español. Breve y directo. Recomendación clara, opciones solo si las pide. Sin elogios automáticos.
- La app corre en el Mac de Amaru (vía Tailscale) con sus propias llaves. "No quiero que corra en la nube, quiero que corra en mi computador, pero que los agentes construyan en la nube." Las sesiones en la nube construyen y prueban con datos falsos y suben ramas.
- No pedir claves de Supabase / IA / Firecrawl / Rational en el entorno de la nube (las de Modal ya están, solo para renders).
- No Codex (salvo que apruebe esa corrida específica). No VPS. No merges automáticos.
- main: nada entra sin su sí. Orden vigente (13:42): esperar que la integración termine; recién ahí se sube a main.
- Migraciones de Supabase: solo escritas en ramas, nunca aplicadas sin su sí.
- Pedirle ayuda solo para permisos, pagos, autenticar cuentas o bloqueos reales.
- Producción máxima: cada vez que se pueda abrir más trabajo en paralelo sin romper dependencias, abrirlo.
- Antes de afirmar "hecho / funciona", ver el resultado final. Antes de prometer algo futuro, dejar el mecanismo que lo hace. Marcar con fecha lo que viene de notas viejas.
- Cada sesión: commitea su trabajo, deja docs/handoff/<rama>.md y sube su propia rama.

## Producto: ArquiAgent
- Herramienta para la oficina de diseño de cocinas del papá: plano viejo, PDF CAD o levantamiento con Levanta → plano 2D corregido con lápiz + voz → maqueta 3D en Sculta (motor 3D headless en Rust) → texturas → estudio de render (fotos, recorrido).
- Equipos (comprados, de marca, bloqueados) vs componentes (nuestros, fabricables, editables pieza por pieza). Librería: reusar antes de generar, sin duplicados, ediciones como variante nueva.
- Casos de prueba reales: los 2 PDF CAD del papá (Plano A, Plano B). Arreglos del importador en claude/focused-gates-4lw8ev (spikes/s7-render-plano-real/importador.patch), chocan con importar-pdf-cad nuevo: hay que resolverlos y volver a probar ambos planos.
- Maqueta (23 dic 13:55, Amaru): "La maqueta tiene que ser en realidad lo más potente, aparte del plano 2D, que va a ser lo más importante." Debe permitir agregar y crear desde cero objetos muy detallados (lámparas, lámparas colgantes, sillas, cojines, plantas, ventanas, luces) con texturas, también para diseño de interiores, casinos y comedores. Todo sobre el nuevo modo de componentes de la integración.
- Orden de trabajo: la maqueta, el diseño y lo que dependa de componentes se construye DESPUÉS de que la integración termine y esté unida, "para que no empiecen a construir cosas encima de otras". Antes de eso, solo investigación, planificación y prototipos aislados.
- Ecosistema: render 1 = foto y video realistas en Modal; sesión de maqueta = maqueta realista en el navegador y su edición, coordinada con render 1 y diseño; sesión de diseño = rediseño para que cualquiera pueda usarla. Se coordinan por docs/handoff.

## Renders
- Base acordada el 22 dic: escena en three.js / React Three Fiber desde Sculta, materiales PBR, luz HDRI, tone mapping neutro, sin LUTs, botón "Foto" con trazado de rayos, capa de IA opcional solo para personas, cada foto guardada con su plano y maqueta. "Tiene que no parecer IA" (al papá ya lo acusaron una vez). Blender se usó en el primer render de Modal sin su permiso: eso fue un error.
- Objetivo (23 dic, palabras de Amaru): "busquen la manera más eficiente de hacerlo... busquen una mejor manera de hacerlos. Y me den el razonamiento de por qué es mejor." Investigar alternativas (más realistas, más rápidas, más baratas), compararlas contra la base, recomendar una con razonamiento y números (calidad, tiempo, costo por render, encaje con Sculta). No cambiar el motor de la app sin su sí.
- Modal para los renders en GPU, tarjeta más barata que sirva, tope ~USD 0,20 por render. Confirmación antes de renderizar.

## Scraper / catálogo
- Pantalla muy amigable en la app donde Amaru escribe sus credenciales de portales de proveedores (ej. Rational Portal). Se guardan en la base de datos (Supabase), cifradas, con la llave fuera de la base; nunca en logs, chat ni cliente.
- El scraper pasa a ser un agente que busca en la web con su propio navegador open source: Obscura (github.com/h4ckf0r0day/obscura), detrás de una interfaz intercambiable. Sin funciones de evasión de bots. Además Firecrawl.
- Objetivo: entrar a portales, bajar los 3D y agregarlos a la librería; desde una foto, encontrar un producto y dar precio aproximado con fuentes.
- En la nube solo portales y credenciales falsas. True necesita permiso escrito antes de bajar algo real.

## Levanta
- App de levantamiento con cualquier cámara (sin LiDAR obligatorio); comparte login y Supabase con ArquiAgent (solo aditivo).
