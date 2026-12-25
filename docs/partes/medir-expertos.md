# Medir y encender los expertos

Cada llamada a la IA tiene ahora un **oficio** escrito: qué rol cumple, qué mira primero, qué nunca inventa y cuándo pregunta. Va delante de la instrucción de siempre, que no cambia y fija el formato de la respuesta. Los textos están en `apps/web/lib/understand/experts.ts`.

**Está todo apagado.** Sin la variable `AI_EXPERTS`, cada modelo recibe exactamente lo de antes. Nada de esto se ha probado con IA de verdad.

## Medir, en el Mac

Una sola orden, desde la carpeta del repo:

```
pnpm --filter @arquiagent/web medir
```

- Va de lo más barato a lo más caro y muestra la tabla al final. También queda en `reference/mediciones/tabla.md`, fuera de git.
- Usa la suscripción de Claude: no se paga aparte, pero ocupa parte del límite de uso.
- Si se corta o se llega al límite, la misma orden sigue donde quedó.
- Se detiene al gastar lo equivalente a USD 20 a precio de API (`--max-usd` lo cambia).

| Para | Agregar |
|---|---|
| Ver cuánto preguntaría, sin preguntar | `--dry` |
| Medir solo algunas | `--solo finish,component` |
| Reconocer equipos por foto | `--fotos <carpeta>`, con archivos como `horno-combi.jpg`, o `horno-combi__marca.jpg` si la marca se lee |
| Saber si ayuda el oficio o la guía, por separado | `--que prompt` o `--que guia` |

Estimado sin llamar a nadie, a precio de API:

| Llamada | Preguntas | USD |
|---|---|---|
| Nombrar equipos por su texto | 6 | 0,01 |
| Terminaciones | 96 | 0,06 |
| Cambiar una pieza | 108 | 0,08 |
| Orden corta | 456 | 0,45 |
| Copiar la foto de un listado | 18 | 0,64 |
| Segunda mirada a los números | 144 | 3,14 |
| Leer un croquis | 72 | 11,42 |

Reconocer un equipo por su foto no se puede medir hasta tener las fotos: no van en el repo.

## Encender

La tabla dice qué entra, con la regla de [`expertos.md`](expertos.md), y termina con la línea para encenderlo, por ejemplo `AI_EXPERTS=finish,component` en `.env.local`. Enciende el oficio y las guías juntos, que es como se midió. Para apagarlo, se borra la línea. Cuando lleve un tiempo bien, las guías pasan de `trial` a `now` y el oficio se une a la instrucción general.

## Qué guías recibe cada llamada al medir

| Llamada | Guías |
|---|---|
| `sketch` | con foto, `leer-croquis` y `cocina-industrial`; sin foto, `corregir-plano` y `asistente` |
| `sketch_check` | ninguna: tiene que mirar sin saber qué esperar |
| `command` | `corregir-plano` (ya la recibe hoy) y `asistente`; `maqueta` si mira la maqueta |
| `component` | `componentes`; `instalaciones` si nombra un desagüe, una ventilación, gas, agua o electricidad |
| `finish` | `maqueta` y `asistente` |
| `library_photo` | `equipos-de-cocina` |
| `import_names` | `equipos-de-cocina` y `leer-plano-equipos` |
| `import_code_list` | ninguna: copia sin interpretar |
| `plan_crops` | `leer-plano-*`, en la rama de Lector, que trae su propio oficio y su medición |

`foto-final` no va a un modelo de lenguaje: la usa quien ajusta el motor de la foto. Si una guía todavía no llega, se mide sin ella y la tabla lo dice: conviene esperar a que estén todas.

## Límites

- Los casos son inventados, salvo unas pocas frases del dueño y del arquitecto. Sirven para no encender algo que empeora; no reemplazan una prueba con él.
- El criterio escrito en los oficios es práctica general de dibujo y de obra, **por confirmar con el arquitecto**. No trae medidas ni normas.
- La lectura de croquis se mide con 12 de los 24 dibujos, porque es la más cara.
- El oficio de la lectura de croquis sin foto no tiene medición propia.
- La revisión de órdenes rechaza "córrela 50 hacia el muro de la derecha": dice que falta el lado. Ninguna guía lo arregla; es de `lib/understand/check.ts`.
