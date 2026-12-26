# Conocimiento de ArquiAgent

Guías cortas que la app le pasa a la IA según lo que la persona está haciendo. Las elige el código (`apps/web/lib/understand/guides.ts` dice cuáles recibe cada llamada), no la IA.

| Guía | Para qué | Superficies | Cuándo se usa |
|---|---|---|---|
| [corregir-plano](corregir-plano/SKILL.md) | Palabras chilenas de una corrección corta y a qué orden corresponden | plan, section, scene | siempre que se corrige |
| [asistente](asistente/SKILL.md) | Cómo habla de verdad el arquitecto al corregir | plan, section, scene | sin conectar: falta medirla |
| [cielos-y-cenefas](cielos-y-cenefas/SKILL.md) | Cielos, cenefas y sus cantos | sketch, plan, section, scene | si nombra o toca un cielo o una cenefa |
| [leer-croquis](leer-croquis/SKILL.md) | Símbolos y medidas de un croquis a mano | sketch | sin conectar: falta medirla |
| [cocina-industrial](cocina-industrial/SKILL.md) | Lo que el reglamento chileno pide a una cocina, con su artículo | sketch, plan | sin conectar: falta medirla |
| [maqueta](maqueta/SKILL.md) | Terminaciones, alturas, piezas y palabras al editar la maqueta | scene | sin conectar: falta medirla |
| [componentes](componentes/SKILL.md) | Cómo se arma una pieza a medida | scene, plan | sin conectar: falta medirla |
| [leer-plano-oficio](leer-plano-oficio/SKILL.md) | En qué orden se mira un plano y cuándo se pregunta | plan | sin conectar: siempre que se miren recortes |
| [leer-plano-dibujo](leer-plano-dibujo/SKILL.md) | Líneas, ejes, niveles, cotas y partes de una lámina | plan | sin conectar: zona sin nada escrito |
| [leer-plano-capas](leer-plano-capas/SKILL.md) | Nombres de capas y bloques | plan | sin conectar: falta que el pedido lleve las capas |
| [leer-plano-estructura](leer-plano-estructura/SKILL.md) | Muros, vanos, escaleras, rampas, cortes y elevaciones | plan | sin conectar: según lo escrito en la zona |
| [leer-plano-equipos](leer-plano-equipos/SKILL.md) | Zonas, códigos y equipos vistos desde arriba | plan | sin conectar: según lo escrito en la zona |
| [leer-plano-autoservicio](leer-plano-autoservicio/SKILL.md) | Líneas de servido, islas y barras | plan | sin conectar: según lo escrito en la zona |
| [leer-plano-mobiliario](leer-plano-mobiliario/SKILL.md) | Mesas, sillas, oficina, baños y plantas | plan | sin conectar: según lo escrito en la zona |
| [leer-plano-instalaciones](leer-plano-instalaciones/SKILL.md) | Agua, desagüe, electricidad, extracción e incendio | plan | sin conectar: según lo escrito en la zona |
| [leer-plano-glosario](leer-plano-glosario/SKILL.md) | Términos y siglas chilenas de obra y cocina | plan | sin conectar: solo las líneas que aparecen escritas en la zona |
| [equipos-de-cocina](equipos-de-cocina/SKILL.md) | Qué es equipo y qué es mueble, medidas de fichas reales y conexiones | sketch, plan | sin conectar: falta medirla |
| [equipos-familias](equipos-familias/SKILL.md) | Familias y subfamilias, cómo se ven en planta y cómo se lee su nombre | sketch, plan | sin conectar: falta medirla |
| [equipos-instalacion](equipos-instalacion/SKILL.md) | Agua, desagüe, gas, kW, extracción, separaciones y bandejas, con su ficha o manual | sketch, plan | sin conectar: falta medirla |
| [instalaciones](instalaciones/SKILL.md) | Qué es cada punto, qué suele pedir cada equipo y cuándo preguntar | plan, scene | sin conectar: ninguna llamada responde todavía sobre instalaciones |
| [instalaciones-agua-y-desague](instalaciones-agua-y-desague/SKILL.md) | Agua, desagüe, canaletas, cámaras y grasa (RIDAA, RSA, DS 609) | plan, scene | sin conectar: ninguna llamada responde todavía sobre instalaciones |
| [instalaciones-gas](instalaciones-gas/SKILL.md) | Arranques, distancias, ventilación y cilindros (DS 66) | plan, scene | sin conectar: ninguna llamada responde todavía sobre instalaciones |
| [instalaciones-electricidad](instalaciones-electricidad/SKILL.md) | Enchufes, circuitos, tableros, zonas húmedas y luz (RIC) | plan, scene | sin conectar: ninguna llamada responde todavía sobre instalaciones |
| [instalaciones-aire-y-frio](instalaciones-aire-y-frio/SKILL.md) | Campanas, ductos, inyección y frío (OGUC, DS 594, RSA) | plan, scene | sin conectar: ninguna llamada responde todavía sobre instalaciones |
| [instalaciones-incendio](instalaciones-incendio/SKILL.md) | Extintores, red húmeda y emergencia (DS 594, RIDAA, OGUC) | plan, scene | sin conectar: ninguna llamada responde todavía sobre instalaciones |
| [foto-final](foto-final/SKILL.md) | Luz, cámara y materiales de la foto, y qué la hace verse falsa | render | sin conectar: falta la llamada que mire la foto |
| [leer-corte](leer-corte/SKILL.md) | Cómo leer las cotas de un corte dibujado | section | apagada: la foto de un corte, hasta medirla |

## Reglas para escribir aquí

- Un dato entra solo con su fuente: un documento de este repo, una norma leída en su texto oficial o algo que dijo el arquitecto.
- Lo que viene de la práctica general del oficio va marcado **por confirmar con el arquitecto**. La IA puede usarlo para entender palabras, nunca para poner una medida que él no dijo.
- De una norma se cita el documento y el artículo, y solo si se leyó el texto. Si no se pudo comprobar, no se escribe.
- Máximo 150 líneas por guía; un tema más largo se parte en otra guía, no se recorta. Las que recibe una llamada suman hasta 12.000 letras. Mirar recortes llega a 17.000, porque cada guía trae confusiones y casos resueltos: `GUIDE_LETTERS` en `guides.ts`. `reviewed_on` es la fecha en que alguien revisó el contenido completo.
- Estas guías ayudan a preguntar mejor. No reemplazan la revisión de un profesional ni la aprobación de la autoridad sanitaria.

## Conectar una guía nueva

1. Agregarla a `SKILLS` en `apps/web/lib/understand/knowledge.ts` y a la tabla de arriba.
2. En `guides.ts`, ponerla en `trial` de las llamadas que la necesitan. Ahí solo la usan las mediciones: la app sigue igual.
3. Medir con `pnpm --filter @arquiagent/web medir` (`docs/partes/medir-expertos.md`). Si cumple la regla de `docs/partes/expertos.md`, pasarla a `now`.
