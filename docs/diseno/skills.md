# Skills de diseño usadas

Instaladas el 2026-12-23 solo en `~/.claude/skills` de la sesión de diseño en la nube. No están en el repo ni en el Mac. Son material de consulta: mandan las reglas de Amaru, `AGENTS.md` y `CONTEXT.md`.

| Skill | Repositorio y commit | Licencia | Para qué |
|---|---|---|---|
| `ui-ux-pro-max` | `nextlevelbuilder/ui-ux-pro-max-skill` `96cb393` | MIT | Lista de control de interfaz y buscador local de reglas |
| `apple-hig` | `allexp1/apple-hig` `d501976` | MIT | Resumen de las guías de Apple. No es de Apple |
| `critique-usability` y `critique-microcopy` | `product-on-purpose/critique-skills` `8f1aacd` | Apache-2.0 | Las 10 reglas de Nielsen, escala de gravedad y textos de error |
| `kb-cognitive-accessibility` y `kb-mobile-accessibility` | `Community-Access/accessibility-agents` `a538edc` | MIT | Lenguaje simple, memoria, errores y uso con el dedo |

**Qué se revisó antes de instalar:** la licencia, el `SKILL.md` principal de cada una, y una búsqueda de llamadas a la red, ejecución de comandos e instrucciones raras. Las referencias largas y las tablas de datos no se leyeron enteras.

**Qué se dejó afuera:**

- De `apple-hig`, la carpeta `.living`: pide que la skill se actualice sola desde internet.
- De `critique-skills`, los programas: necesitan el repositorio completo. Se usan sus criterios, no su nota automática.
- `Nutlope/hallmark` (MIT): se miró y no se instaló. Está pensada para páginas de venta y puede generar imágenes con un servicio de pago.
