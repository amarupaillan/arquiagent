# Guías de instalaciones

Rama `claude/guia-instalaciones`, desde `main` en `64927ca`. Solo textos, el mapa de guías y sus pruebas. La app se comporta igual.

## Qué hay

| Guía                           | Contiene                                                                                   |
| ------------------------------ | ------------------------------------------------------------------------------------------ |
| `instalaciones`                | Qué es cada punto, qué suele pedir cada equipo, cómo se responde y qué se pregunta siempre |
| `instalaciones-agua-y-desague` | RIDAA y sus anexos, RSA y DS 609                                                           |
| `instalaciones-gas`            | DS 66: arranque, distancias, ventilación y cilindros                                       |
| `instalaciones-electricidad`   | Pliegos RIC 2, 4, 7, 8, 10 y 11                                                            |
| `instalaciones-aire-y-frio`    | OGUC, DS 594 y RSA                                                                         |
| `instalaciones-incendio`       | DS 594, RIDAA 53, OGUC y RIC 8                                                             |
| `instalaciones/casos.md`       | 21 casos con su respuesta, 7 en reserva                                                    |

El código elige la general y a lo más dos temas (`pickServiceSkills`), para no pasar de 12.000 letras.

## Conectadas y apagadas

En el mapa hay una llamada nueva, `services`, que **todavía no existe** (`file: null`). Asistente decide si se crea o si estas guías van a otra. Sin eso no se pueden medir.

Lector tiene los símbolos en `leer-plano-instalaciones` (rama `guias-leer-plano`). Aquí no se repiten.

## Cómo se comprobó

Un revisor que no escribió las guías cotejó cada artículo y cada número con los textos. Encontró 18 cosas; se corrigieron los errores y casi todas las omisiones. Las que importaban: la "campana de tiro" no es la campana de la cocina, una campana de recirculación no ventila una cocina a gas, y las grasas cuentan como fuego clase B.

Pasan las pruebas de `tests/understand`, salvo `orden-route.test.ts`: aquí falta instalar `@arquiagent/model-convert`, y falla igual sin estos cambios.

## Lo que falta

- **Medir.** Ningún caso se corrió con IA. Tampoco se comprobó cuáles fallan hoy.
- **Confirmar con el arquitecto** las prácticas marcadas así, en especial la tabla de equipos y las alturas de los puntos.
- **Textos que no se leyeron:** DS 68/2026 (cambios a la OGUC), cambios al DS 594 posteriores a 2019 y las exigencias de cada sanitaria sobre la grasa.
- El sitio de la Biblioteca del Congreso no admite lectura automática: el articulado del RIDAA se leyó en la copia de Essbio (enlace en la guía de agua). Falta cotejarlo a mano con <https://www.bcn.cl/leychile/navegar?idNorma=207101>: artículos 50, 52, 53, 87 a 90, 92, 95, 96 y 102.
- `component-prompt.ts` da medidas supuestas de desagüe y ventilación sin fuente. No se tocó.
