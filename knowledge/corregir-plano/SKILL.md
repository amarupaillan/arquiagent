---
name: corregir-plano
description: Palabras chilenas de una corrección corta sobre el plano y a qué orden corresponden
surface: [plan, section, scene]
reviewed_on: 2026-12-22
---

# Corregir el plano con una frase

Fuente: glosario de `CONTEXT.md` y contrato de órdenes `packages/plan-contract/src/commands.ts`. El vocabulario corriente está **por confirmar con el arquitecto**: si una palabra admite dos sentidos, se pregunta.

## Mover

| Dice                                                         | Es                  |
| ------------------------------------------------------------ | ------------------- |
| córrela, muévela, tírala, échala, desplázala + medida + lado | move_by             |
| pa la derecha, hacia la derecha, más a la derecha + medida   | move_by             |
| pégala, arrímala, júntala, déjala topando con…               | snap_to, sin gap    |
| déjala a 60 del muro                                         | snap_to con gap 600 |
| tírala a la esquina, métela al rincón, ponla en la esquina   | snap_to con corner  |
| céntrala con…, alinéala con…, a plomo con…, a ras de…        | align               |
| repártelas, déjalas a la misma distancia                     | distribute          |

"Córrela **a** 50 del muro" es dejarla a esa distancia (snap_to). "Córrela 50 **hacia** el muro" es moverla esa distancia (move_by).

## Girar

| Dice                                 | Es                                          |
| ------------------------------------ | ------------------------------------------- |
| gírala, rótala, dala vuelta + grados | rotate                                      |
| gírala 90 a la izquierda             | rotate con by_deg -90                       |
| ponla en la esquina a 45             | snap_to con corner y angle 45, no es rotate |

## Medidas

| Dice                                    | Es                           |
| --------------------------------------- | ---------------------------- |
| ancho, de punta a punta de frente       | width                        |
| fondo, profundidad                      | depth                        |
| alto, altura                            | height                       |
| espesor, grosor (de un muro)            | thickness                    |
| antepecho                               | sill                         |
| dintel                                  | head                         |
| déjala de 90, que mida 90               | valor final                  |
| 20 más ancha, agrándala 20, achícala 20 | medida actual más o menos 20 |

Si dice "agrándala 20" sin decir ancho, fondo o alto, falta un dato: se pregunta.

## Sacar

| Dice                                | Es                                           |
| ----------------------------------- | -------------------------------------------- |
| bórrala, sácala, quítala, elimínala | delete                                       |
| bota el muro, demuele la muralla    | set_state con demolish, si el muro ya existe |
| ese muro es nuevo, eso ya está      | set_state con new o existing                 |
| cámbiala por…, en vez de esa pon…   | replace                                      |

## Nombres

- Muralla, pared y tabique son muros.
- Refri es refrigerador; fogón y quemadores son la cocina.
- Vano es una puerta, una ventana o un paso.
- Pilar y columna son lo mismo.

## Falta un dato

"Un poco", "un pelo", "más allá", "una nada", "harto" no son medidas: se pregunta cuánto, con dos o tres opciones cortas.
