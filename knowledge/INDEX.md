# Conocimiento de ArquiAgent

Guías cortas que la app le pasa a la IA según lo que la persona está haciendo. Las elige el código (`apps/web/lib/understand/knowledge.ts`), no la IA.

| Guía                                            | Para qué                                                             | Superficies                  | Cuándo se usa                                            |
| ----------------------------------------------- | -------------------------------------------------------------------- | ---------------------------- | -------------------------------------------------------- |
| [corregir-plano](corregir-plano/SKILL.md)       | Palabras chilenas de una corrección corta y a qué orden corresponden | plan, section, scene         | siempre que se corrige                                   |
| [cielos-y-cenefas](cielos-y-cenefas/SKILL.md)   | Cielos, cenefas y sus cantos                                         | sketch, plan, section, scene | si nombra o toca un cielo o una cenefa                   |
| [leer-croquis](leer-croquis/SKILL.md)           | Símbolos y medidas de un croquis a mano                              | sketch                       | al leer una foto o un trazo                              |
| [cocina-industrial](cocina-industrial/SKILL.md) | Lo que el reglamento chileno pide a una cocina, con su artículo      | sketch, plan                 | al leer un croquis                                       |
| [equipos-de-cocina](equipos-de-cocina/SKILL.md) | Qué es equipo y qué es mueble, medidas de fichas reales y conexiones | sketch, plan                 | **todavía no se usa**: falta medir que mejora la lectura |

## Reglas para escribir aquí

- Un dato entra solo con su fuente: un documento de este repo, una norma leída en su texto oficial o algo que dijo el arquitecto.
- Lo que viene de la práctica general del oficio va marcado **por confirmar con el arquitecto**. La IA puede usarlo para entender palabras, nunca para poner una medida que él no dijo.
- De una norma se cita el documento y el artículo, y solo si se leyó el texto. Si no se pudo comprobar, no se escribe.
- Máximo 150 líneas por guía. `reviewed_on` es la fecha en que alguien revisó el contenido completo.
- Estas guías ayudan a preguntar mejor. No reemplazan la revisión de un profesional ni la aprobación de la autoridad sanitaria.
