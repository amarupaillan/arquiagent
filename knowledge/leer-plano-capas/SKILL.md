---
name: leer-plano-capas
description: Nombres habituales de capas y bloques en un DWG, y cuándo no hay que creerles
surface: [plan]
reviewed_on: 2026-12-25
---

# Capas y bloques

Fuentes, leídas el 2026-12-25: guía CAD del estado de Misuri, que sigue el estándar de EE. UU., páginas 7 a 25 (M), <https://oa.mo.gov/sites/default/files/CAD_Guidelines.pdf>; estándar CAD del estado de Washington (W), <https://doc.wa.gov/sites/default/files/2025-02/cad-standards-wa-doc.pdf>; resumen de la ISO 13567 en Wikipedia, porque la norma es de pago (I), <https://en.wikipedia.org/wiki/ISO_13567>; Loyola, Universidad de Chile, SIGraDi 2008 (S), <https://cumincades.scix.net/pdfs/sigradi2008_160.content.pdf>; dos láminas de la oficina (L). (P) es práctica, **por confirmar con el arquitecto**.

## Qué se puede esperar en Chile

No hay una norma chilena de capas publicada que se haya encontrado. En 2008, algunas oficinas usaban el estándar de EE. UU. por proyectos internacionales, otras el suyo propio, y otras ninguno (S). En una misma lámina conviven las capas del edificio y las de la oficina de cocinas (L).

## Tres maneras de armar un nombre

- **Estados Unidos (M):** disciplina, grupo, detalle, estado: `A-WALL-PRHT-DEMO`. `A` arquitectura, `S` estructura, `P` sanitario, `M` clima, `E` electricidad, `F` incendio, `I` interiores, `L` paisaje, `C` obras exteriores, `Q` equipamiento.
- **ISO 13567 (I):** campos de largo fijo, sin palabras: 2 letras de quién, 6 de elemento, 2 de presentación. `A-` arquitecto; presentación `E` dibujo, `T` texto, `H` trama, `D` cotas. Estado: `N` nuevo, `E` queda, `R` se saca. Sin la tabla del proyecto no se traduce el elemento.
- **De la casa (L):** palabras en español, a veces con el nombre de la oficina: "MUROS", "SE CONSTRUYE", "A-COTAS".

`XREF-PISO|A-MUROS`: lo de antes de la barra es el archivo de donde viene; la capa es lo de después (L).

## Qué hay en cada una (M, y L en español)

| Capa | Contenido |
|---|---|
| `A-WALL`, `MUROS`, `TABIQUES`; `PRHT` | muros; no llega al cielo |
| `A-WALL-HEAD`, `-JAMB`, `-PATT`, `-CNTR` | dintel, jamba, trama y eje del muro: no son otro muro |
| `A-COLS`, `S-COLS`, `PILARES` | pilares |
| `A-DOOR`, `PUERTAS`; `FRAM`, `IDEN` | hoja y arco; marco; número de puerta |
| `A-GLAZ`, `VENTANAS`; `SILL` | ventanas; antepecho o alféizar |
| `A-FLOR-STRS`, `-RISR`, `-HRAL`, `-LEVL` | peldaños, contrahuellas, barandas, desniveles y rampas |
| `A-FLOR-EVTR`, `A-CONV` | ascensor; bandas y montacargas |
| `A-FLOR-FIXT`, `P-…-FIXT`; `TPTN` | artefactos; tabiques de baño |
| `A-EQPM`, `EQUIPOS`; `FIXD`, `MOVE`, `OVHD` | equipos; fijo, móvil, colgado |
| `NICN` | no está en este contrato: se ve, no se cotiza |
| `A-CASE`, `A-FLOR-CASE`, `MUEBLES`; `OVHD` | muebles fijos; los altos |
| `A-FURN`; `SEAT`, `STOR`, `PLNT`, `FREE` | mobiliario; sillas, estantes, plantas, suelto |
| `A-FLOR-OVHD`, `PROYECCION` | aleros y lo que está arriba, segmentado |
| `A-CLNG`, `A-LITE`, `A-HVAC` | cielo, luces, difusores: van sobre la cabeza |
| `ANNO` con `DIMS`, `NOTE`, `SYMB`, `REVC`, `TTLB` | cotas, notas, símbolos, nubes, viñeta |
| `F-PROT`, `F-SPRN`, "RED DE INCENDIO" | incendio |
| `NPLT`; `WIPEOUT`, `Defpoints`, ventanas de presentación (P) | nada: no se imprimen o solo tapan |

Estados al final (M): `NEWW` nuevo, `EXST` queda, `DEMO` se demuele, `FUTR` futuro, `TEMP` provisorio, `MOVE` o `RELO` se traslada.

## Con qué se confunde

- `MOVE` en `A-EQPM-MOVE` es equipo móvil; como estado final es "se traslada" (M). Lo aclara lo que haya en la capa.
- `D` al final es "existente que se demuele" en Washington (W) y nada en otros estándares.
- `OVHD` nunca es un muro ni algo apoyado en el piso.
- `A-FLOR-FIXT` son artefactos varios, no solo sanitarios.
- "SE CONSTRUYE" puede traer muros nuevos y también rieles o muebles (L).

## Cuándo no creerle a la capa (L)

- Sillas y mesas en `EQUIPOS` o en `BLOQUES`; rieles de bandeja en la capa de lo que "se construye".
- Capa `0`, con números, `WIP`, `DETL`, `GENM`: no dicen nada.
- Todo en una sola capa: pasa al explotar un plano o exportarlo a PDF.

Se desempata así: texto o código, después forma con recinto, y al final la capa. Si la capa contradice solo a la forma, se pregunta.

## Bloques

- Un bloque es un dibujo que se repite igual. Si uno tiene nombre o código, los iguales probablemente son lo mismo.
- `P90` o `V120` suelen ser puerta o ventana con su ancho en centímetros (P).
- `A$C3F2` lo puso el CAD solo: no dice nada.
- Puede venir girado, reflejado o estirado: un horno estirado no mide lo que dice.

## Cuándo se pregunta

- El mismo recinto tiene dos juegos de muros y ninguna capa dice cuál queda.
- Una capa con nombre propio trae casi todo lo de una zona y no hay simbología.

## Casos resueltos

1. **`A-EQPM-OVHD`, rectángulo segmentado sobre cocinas.** Capa, línea y lugar coinciden: campana.
2. **`A-WALL-PATT` lleno de diagonales entre dos líneas.** Es la trama del muro: no agrega muros.
3. **Cuarenta bloques iguales de 45 cm en `EQUIPOS`, de a cuatro junto a rectángulos.** La forma y el recinto (comedor) le ganan a la capa: sillas.
4. **`A-FURN-SEAT-DEMO`.** Sillas que se retiran: no van en lo proyectado.
