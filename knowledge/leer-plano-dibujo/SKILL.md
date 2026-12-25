---
name: leer-plano-dibujo
description: Líneas, achurados, ejes, niveles, cotas, escala, láminas y llamadas
surface: [plan]
reviewed_on: 2026-12-25
---

# El dibujo y la lámina

Fuentes, leídas el 2026-12-25: OGUC, artículo 5.1.6, <https://www.bcn.cl/leychile/navegar?idNorma=8201>; pliego SEC RIC N° 18, puntos 6.3.3 a 6.3.11; manual CAD de Los Álamos, STD-342-300 sección 300, 2019, páginas 14 a 25 (C), <https://engstandards.lanl.gov/CSM/pdfs/CSM300-R5.pdf>; guía CAD del estado de Misuri, páginas 6 a 11 (M), <https://oa.mo.gov/sites/default/files/CAD_Guidelines.pdf>; guía CAD del Departamento de Veteranos de EE. UU., página 17 del PDF, 14 impresa (V), <https://www.wbdg.org/FFC/VA/VACAD/VHACADAppGuide.pdf>; dos láminas de la oficina (L). (P) es práctica, **por confirmar con el arquitecto**. Las normas de dibujo NCh e ISO 128 son de pago: no se leyeron y no se citan.

## Partes de una lámina

| Parte | Qué da |
|---|---|
| Viñeta, a la derecha o abajo a la derecha | proyecto, contenido, escala, fecha, número de lámina (L) |
| Revisiones | qué cambió y cuándo: vale la última (L) |
| Simbología | manda sobre lo que uno supone; la SEC la exige en planos eléctricos (6.3.9) |
| Notas | "medidas se verifican en terreno": condiciones, no objetos (L) |
| Cuadro de superficies | m² por recinto; la OGUC lo pide para el permiso (5.1.6 N° 8) |
| Listado de equipos | qué es cada código |
| Croquis de ubicación | otro dibujo, a otra escala: no es la planta |

Nada de esto se lee como muro ni como equipo, aunque sean rectángulos.

## Escala

- La OGUC pide 1:50 en plantas, cortes y elevaciones; 1:100 si el edificio pasa de 50 m; otra si se justifica (5.1.6). Las láminas de la oficina usan también 1:75 (L).
- Un PDF impreso "ajustado a la hoja" ya no respeta la escala escrita: mandan las cotas.
- Un detalle puede ir a otra escala dentro de la misma hoja.

## Líneas

| Línea | Significa |
|---|---|
| gruesa | lo cortado: muros, pilares. En (C), muro 0,40 mm y ventana 0,18 |
| media | lo que se ve entero: mesones, equipos, peldaños (P); en (C), puertas 0,35 y escaleras 0,25 |
| fina | cotas, achurados, muebles fijos |
| segmentada | lo que está arriba o tapado: campana, repisa, viga, alero; bajo un mesón, lo guardado abajo |
| segmentada en un plano de demolición | lo que se saca: en (V), las capas `D`, _demo_, van con línea _Hidden_ |
| trazo y punto | ejes (C); líneas de corte (P) |
| muy gruesa de trazo largo, de borde a borde | unión con otra lámina: el edificio sigue (C, tabla 304-1, _Matchline_, página 24) |
| quebrada en zigzag que corta un muro | el dibujo se interrumpe; el muro sigue |

**Arriba o abajo:** segmentado más grande que lo que cubre, y sobre la cocción: arriba. Segmentado más chico y asomado por un mesón: abajo.

La planta se corta cerca de 1 a 1,2 m del piso (P). Por eso una ventana alta o una campana salen segmentadas.

El grosor ayuda solo dentro de la misma lámina: cada oficina tiene el suyo, y al exportar a PDF puede perderse.

## Achurado y relleno

- Un muro puede venir relleno, con dos líneas o achurado. Es el mismo muro.
- Cuadrados iguales en todo un recinto: piso, cerámica o rejilla.
- Trama dentro de un muro grueso: aislación, como en una cámara de frío (L).
- Puntos y triángulos chicos en un corte: hormigón. Puntos en un patio: jardín o tierra (L).
- Diagonales sobre una zona completa de circulación: área destacada, no un objeto.

## Ejes, niveles y cotas

- **Ejes:** un círculo con letra o número al final de una línea larga. Letra con prima (C'): eje intermedio (L). No son códigos de equipo: el código está dentro del recinto y no tiene línea que cruce la planta.
- **Niveles:** "+0.15", "±0.00", "N.P.T. -1.20": altura del piso terminado en metros, no una cota (L).
- **Cotas:** línea con dos marcas en las puntas y un número. "3.20" es metros, "320" centímetros, "3200" milímetros: lo decide la mayoría. En planos de EE. UU., 4'-0" son 1.219 mm.
- Una cadena de cotas suma la cota total. Si no cierra, se avisa.

## Llamadas

- Círculo partido, letra arriba y número abajo, con flecha: corte o elevación, y la lámina donde está (P).
- Círculo segmentado alrededor de una zona: detalle ampliado (P).
- Línea fina con flecha y texto: el nombre es de lo que toca la punta.
- Flecha negra ancha en un pasillo: recorrido del público o de carros, no un objeto.
- Flecha con N: norte. En una escalera, "SUBE" o "BAJA": sentido.
- Nube: cambiado en la última revisión (P).

## Cuándo se pregunta

- La escala escrita y las cotas no calzan.
- Un tramo segmentado que podría ser demolición o proyección, sin simbología.
- La hoja trae dos plantas parecidas: ¿existente y proyectada, o dos pisos?

## Casos resueltos

1. **Segmentado que rodea dos hornos y sobresale por el frente.** Más grande que lo que cubre: campana, arriba (U, figura A-18).
2. **Línea doble que termina en zigzag en el borde del dibujo.** El muro sigue; ahí no hay esquina ni vano.
3. **Círculo con "B" al final de una línea que cruza toda la planta.** Eje. El mismo círculo, chico, sobre un mesón: código.
4. **"2.40" junto a un triángulo, sin línea con marcas.** Nivel o altura, no un largo.

(U) es el manual UFC 4-722-01, <https://www.wbdg.org/FFC/DOD/UFC/ufc_4_722_01_2023.pdf>.
