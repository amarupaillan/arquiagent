# Decisiones propuestas: plano por voz y lápiz, y maqueta

Escritas el 2026-12-22, durante el trabajo en las ramas `redesign-ui` y `orq-3d-render`. **Ninguna está tomada**: `docs/DECISIONS.md` no se tocó. Cada una dice qué hace hoy el código de la rama, para que aprobar o rechazar tenga una consecuencia clara.

| # | Propuesta | Qué cambia de lo ya decidido | Qué hace hoy la rama | Si se rechaza |
|---|---|---|---|---|
| P1 | El lápiz y la voz entran a la versión simple, y la maqueta 3D sale de la pausa | D50 los dejó para después | Están hechos en las ramas; nada está en la app que se usa | Se publica solo el rediseño, sin los botones de lápiz ni maqueta |
| P2 | Las órdenes cortas ("córrela 50 a la derecha") las entiende primero el código, después Haiku 5.5, y solo lo largo o ambiguo llega al modelo grande | Agrega un nivel a D55 | Así funciona | Todo va al modelo grande: de 3 a 18 segundos por frase |
| P3 | Qué modelo lee los croquis | D55 (Opus 5.5) | Sigue Opus 5.5. Medido con 12 croquis inventados y limpios que no se usaron para ajustar, una vez cada uno: Opus 5.5, Opus 5.6 y Sonnet 5.6 leyeron bien los 12. Tiempo y costo por croquis: 20 s y USD 0,15; 16 s y USD 0,13; 16 s y USD 0,07. Con fotos malas hay muy pocos casos para elegir | Queda igual. Conviene decidir con los primeros croquis reales |
| P4 | Borrar algo que ya existe en el local lo marca "para demoler" en vez de quitarlo | Nueva | Así funciona con muros y piezas marcadas como existentes | Se borra del plano, y se pierde en la obra |
| P5 | Seguir hablando da por buena la propuesta en pantalla, salvo que la frase responda una pregunta de la IA | Precisa D53 | Así funciona | Habría que tocar "Está bien" cada vez |
| P6 | "Deshacer" llega hasta la primera versión dibujada, no hasta la hoja en blanco | Precisa D53 y AC-5 | Así funciona. La hoja en blanco sigue en el historial | Un toque de más deja el plano vacío |
| P7 | Sumar `three` 0.188.0, `three-mesh-bvh` 0.10.1, `three-gpu-pathtracer` 0.0.31 y `oidn-webgpu` 0.7.1, para la maqueta y el render | Dependencias nuevas | Instaladas en la rama `maqueta-y-render`, con permiso del dueño para esa rama | La maqueta y el render no se pueden publicar |
| P8 | Guardar las terminaciones elegidas en una revisión propia, atada a la revisión del plano | Nueva | Se guardan solo en ese navegador | Se pierden al cambiar de equipo |
| P9 | Tabla `correction` en la base (`supabase/migrations/20261222130000_correction.sql`) | Nueva | Las correcciones quedan en archivos del Mac. La migración está lista; falta que la app la use | Sirve con un solo computador |
| P10 | Retirar las pantallas antiguas `/proyectos` y `/admin` | D50 las dejó en pausa | Siguen accesibles por dirección | Hay que mantenerlas, y su exportador saca el DXF espejado (R-4) |
| P11 | Una segunda mirada a los números de cada foto nueva, con Sonnet 5.6 (`AI_MODEL_SKETCH_CHECK`) | Agrega una llamada a D55 | Encendida. En 36 fotos malas inventadas descubrió los 4 errores callados, con 2 preguntas de más; en 12 limpias hizo 1 de más. Cuesta USD 0,015 por croquis y no agrega espera | Se apaga dejando la variable vacía, y un número suelto mal leído vuelve a pasar callado |
| P12 | Las fotos del proyecto se hacen en el navegador, sin Blender ni GPU arrendada | Deja D45 y los lotes de `RENDER_GPU.md` para después | Así funciona en `maqueta-y-render`: unos 50 segundos por foto en el Mac, sin costo | Hay que montar Modal para tener una foto |
| P13 | Cada foto se guarda en una carpeta de este computador, con su plano y su maqueta | Nueva | En `ARQUIAGENT_DATA_DIR/fotos/`, hasta 200 por plano. No entran en el respaldo de la base | Se guardan solo descargándolas |

## Antes de publicar esta rama

1. **Los planos guardados cambian de formato.** La versión nueva abre los planos antiguos, pero lo que ella guarde no lo entiende la versión que se usa hoy: lo mostraría en blanco. Publicar es de ida. Volver atrás exige restaurar un respaldo de la base, así que el respaldo se hace antes.
2. **Dictar puede mandar la voz a Apple o a Google.** El dictado del navegador no siempre se procesa en el equipo, y `CONTEXT.md` no nombra a ninguno de los dos. Hay que aceptarlo o elegir otro servicio.
3. **El micrófono y el lápiz no se han probado en un iPad de verdad.** Safari pide una dirección con candado (https) para el micrófono; por el wifi de la casa, sin candado, el botón de hablar no va a funcionar (R-1).
4. **Pruebas que no se corrieron:** las de Playwright y las de permisos necesitan Supabase local.
