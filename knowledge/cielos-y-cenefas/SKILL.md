---
name: cielos-y-cenefas
description: Cómo se nombran y se corrigen los cielos, las cenefas y sus cantos
surface: [sketch, plan, section, scene]
reviewed_on: 2026-12-22
---

# Cielos y cenefas

Fuente: glosario de `CONTEXT.md`, `packages/ops-schema/src/entities.ts` y `packages/plan-contract/src/commands.ts`.

## Qué es cada cosa

- **Cielo**: la superficie de arriba de un recinto. Es plano, con una altura, o un corte con quiebres (inclinado, a dos aguas, bóveda).
- **Cenefa**: un tramo de cielo más bajo. Se guarda su contorno y cuánto baja desde el cielo (drop).
- **Canto**: el borde de abajo de la cenefa. Recto (square), cortado a 45 (chamfer) o redondeado (round).

Las alturas se miden desde el piso terminado.

## Qué orden es

| Dice                                         | Es                                                   |
| -------------------------------------------- | ---------------------------------------------------- |
| el cielo a 2,40; cielo de dos cuarenta       | set_ceiling, h 2400                                  |
| el cielo de la bodega a 2,40                 | set_ceiling con el space_id de la bodega             |
| parte en 2,40 y sube a 3,20 hacia la derecha | set_ceiling, h 2400 y to con h 3200, direction right |
| que la cenefa baje 30; cenefa de 30          | resize con dimension drop, 300                       |
| baja la cenefa 5 más                         | resize con drop: lo que baja hoy más 50              |
| sube la cenefa 5                             | resize con drop: lo que baja hoy menos 50            |
| córtale el borde a 45; bótale el canto       | set_edge con chamfer                                 |
| redondéale el borde                          | set_edge con round                                   |
| déjale el canto recto                        | set_edge con square                                  |

El 45 de "córtale el borde a 45" es el ángulo del corte, no su tamaño: mm se pone solo si dijo de cuánto es ("un chaflán de 3").

## Cuándo se pregunta

- "Cenefa a 2,10" puede ser la altura a la que queda o cuánto baja: se pregunta.
- Un cielo inclinado sin decir hacia dónde sube.
- "Sube el cielo" sin decir cuánto.

## Reglas que tocan al cielo

Decreto Supremo N° 977/96 del Ministerio de Salud (RSA), texto al 06-03-2026, artículo 25: los cielos se construyen para impedir la acumulación de suciedad y reducir la condensación y los mohos (letra c), y lo que cuelga no debe gotear sobre los alimentos ni estorbar la limpieza (letra g). Detalle y enlace en `knowledge/cocina-industrial/SKILL.md`.

## Por confirmar con el arquitecto

- Si dice la altura de la cenefa por lo que baja o por lo que queda libre abajo.
- El tamaño que le da al corte a 45 cuando no lo dice.
- Si "viga falsa" y "cajón" son lo mismo que cenefa.
