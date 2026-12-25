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

## Reglas para escribir aquí

- Un dato entra solo con su fuente: un documento de este repo, una norma leída en su texto oficial o algo que dijo el arquitecto.
- Lo que viene de la práctica general del oficio va marcado **por confirmar con el arquitecto**. La IA puede usarlo para entender palabras, nunca para poner una medida que él no dijo.
- De una norma se cita el documento y el artículo, y solo si se leyó el texto. Si no se pudo comprobar, no se escribe.
- Máximo 150 líneas por guía. `reviewed_on` es la fecha en que alguien revisó el contenido completo.
- Estas guías ayudan a preguntar mejor. No reemplazan la revisión de un profesional ni la aprobación de la autoridad sanitaria.

## Conectar una guía nueva

Ya tienen su lugar en el código, aunque el archivo no haya llegado: `equipos-de-cocina`, `leer-plano-*`, `instalaciones` y `foto-final`. Para esas basta con la carpeta y su fila en la tabla de arriba.

1. Agregarla a `SKILLS` en `apps/web/lib/understand/knowledge.ts` y a la tabla de arriba.
2. En `guides.ts`, ponerla en `trial` de las llamadas que la necesitan. Ahí solo la usan las mediciones: la app sigue igual.
3. Medir con `pnpm --filter @arquiagent/web medir` (`docs/partes/medir-expertos.md`). Si cumple la regla de `docs/partes/expertos.md`, pasarla a `now`.
