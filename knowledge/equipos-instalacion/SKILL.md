---
name: equipos-instalacion
description: Qué pide cada equipo de cocina (agua, desagüe, gas, electricidad, extracción), cuánto hay que separarlo y las medidas de bandejas
surface: [sketch, plan]
reviewed_on: 2026-12-25
---

# Qué pide cada equipo

Cada cifra es de **un modelo leído**, no de su familia. Sirve para saber qué preguntar y qué falta. El dato que va en el plano sale solo de la ficha del modelo elegido. Fichas: `apps/web/lib/library/sheets.json`, cada una con su página y su frase.

## Reglas

Práctica del oficio, **por confirmar con el arquitecto**.

- Una conexión que falta en el plano es una pregunta. No se agrega sola.
- El voltaje de una ficha de Estados Unidos (115, 120 o 208 V, 60 Hz) no sirve para Chile: se pide la versión de 220 o 380 V, 50 Hz.
- "Agua" a secas en una ficha no dice si es fría o caliente: se pregunta.
- Que un equipo sea eléctrico no quita que necesite extracción. Que sea a gas no quita que necesite enchufe.
- Lo que exige el reglamento chileno está en las guías `instalaciones`. Aquí está lo que pide el fabricante.

## Conexiones leídas

| Equipo | Modelo leído | Pide |
| --- | --- | --- |
| Horno combi de 6 bandejas | Rational iCombi Pro 6-1/1 | 400 V, 10,8 kW; agua 3/4"; desagüe DN 50 |
| Horno combi de 10 bandejas | Rational iCombi Pro 10-1/1 | 400 V, 18,9 kW; agua 3/4"; desagüe DN 50 |
| Horno combi de 10 bandejas | Convotherm maxx pro C4ET10.10ES | 400 V, 19,5 kW; 2 tomas de agua 3/4"; desagüe DN 50 |
| Horno de convección panadero | Salva Kwik-co Prowash KX-9A | 14,5 kW |
| Inducción de 4 zonas | Electrolux Professional 700XP 4 zonas (371021) | 14 kW, trifásico |
| Cocina a gas de 6 quemadores | Garland G36-6R | gas 3/4", 236.000 BTU/h |
| Plancha a gas | Vulcan VCCG36 | gas 3/4", enchufe de 120 V y ventilación |
| Freidora a gas | Pitco SG14 | gas, 110.000 BTU/h |
| Freidora eléctrica | Vulcan ER50 | 17 kW, trifásico, y ventilación |
| Cuece pastas a gas | Electrolux Professional 700XP gas 2 cubas 24,5 L (371442) | gas 1/2", 23 kW; agua 1/2"; desagüe 1" |
| Sartén basculante multifunción | Rational iVario Pro 2-S | 400 V, 21 kW; agua 3/4"; desagüe 40 mm |
| Horno de brasa | Josper HJX Pro M120 (Medium) | extracción de 3500 m³/h; campana mínima 1350 x 1320 mm |
| Lavavajillas de capota | Winterhalter PT-M | 400 V, de 7,9 a 14,7 kW según versión; agua 3/4"; desagüe |
| Lavavajillas de arrastre | Hobart CLeN CL44eN | trifásico; agua caliente 1/2" a 82 °C; desagüe 2"; extracción 200 y 400 CFM |
| Lavaollas | Winterhalter UF-M | 400 V, de 9,4 a 17,5 kW; agua 3/4"; desagüe 40/50 mm |
| Lavafondos de 2 cubetas | Advance Tabco FE-2-1812-18RLX | agua fría y caliente 1/2"; un desagüe de 1 1/2" por cubeta |
| Lavamanos | Advance Tabco 7-PS-66 | agua fría y caliente 1/2"; desagüe 1 1/2" |
| Fabricadora de hielo | Hoshizaki KM-520MAJ | agua 1/2"; desagüe 3/4"; protección 20 A |
| Abatidor | Irinox MultiFresh Next M | 380-415 V, trifásico; manguera de desagüe 32 mm |
| Mesón refrigerado | Infrico BMGN 1470 II | 230 V, 251 W; con desagüe |
| Peladora de papas | Sammic PI-20 | 230 V, 550 W; agua 12 mm; desagüe 80 mm |
| Salad bar | Cambro VBR6 | sin electricidad; llave de desagüe |

## Lo que se olvida

Práctica del oficio, por confirmar, salvo donde se nombra el modelo.

- **Horno combi**: tiene agua y desagüe aunque se le diga "horno". Es lo primero que falta en un plano.
- **Lavavajillas**: además de agua, una potencia parecida a la de un horno. Con agua muy dura pide ablandador, que es otra pieza (Winterhalter MonoMatik 3: 260 × 505).
- **Fabricadora de hielo**: el desagüe no va pegado a la cañería. Hoshizaki pide 5 cm de aire entre su manguera y el desagüe de piso, y 2 cm de caída por metro.
- **Peladora de papas**: desagüe de 80 mm, más grande que el de un lavafondos.
- **Horno a carbón**: extracción mucho mayor que la de una cocina, y no se junta sin revisar con otras campanas.
- **Mesón y repisa de acero**: no piden nada. Si el plano les pone un punto de agua, probablemente es un lavafondos.

## Cuánto separarlos

Solo lo leído en el manual. Otro modelo de la misma marca puede pedir otra cosa.

| Equipo | Separación | Manual |
| --- | --- | --- |
| Rational iCombi, tamaños 6-1/1 a 20-2/1 | 50 mm a los dos lados; atrás puede ir a 0 | 80.06.070 en-GB, 5.1.1 |
| El mismo, a la izquierda | 500 mm recomendados para el servicio técnico; si no caben, que se pueda sacar | 80.06.070 en-GB, 5.1.1 |
| El mismo, a la derecha, para abrir la puerta | 246 mm en 6-1/1 y 10-1/1; 316 mm en 6-2/1 y 10-2/1 | 80.06.070 en-GB, 5.1.1 |
| El mismo, junto a algo que da calor | 350 mm a cada lado, o su escudo térmico. Nunca una freidora detrás | 80.06.070 en-GB, 5.1.2 |
| El mismo eléctrico, hasta los filtros de la campana | 250 mm; 450 mm con UltraVent | 80.06.070 en-GB, 5.1.3 |
| Mesones y armarios refrigerados Coreco | 7 cm atrás y a los lados | manuales de mesa fría y de armarios, "Instalación y montaje" |
| Hoshizaki KM-350, 520 y 660 | 15 cm atrás, a los lados y arriba; lejos de hornos y planchas | manual del 25-10-2021 |

- Dos equipos pegados en el plano no son un error por sí solos: la cocción modular va junta. Un refrigerador o una fabricadora de hielo pegados a una freidora sí se avisan.
- Freidora junto a un quemador abierto: varios fabricantes piden espacio o una placa entre los dos. No se leyó el manual de la freidora elegida, así que se pregunta.
- El ancho de pasillo no lo dice la ficha del equipo: es del reglamento o del arquitecto.

## Bandejas y módulos

Gastronorm (norma EN 631-1; medidas confirmadas en guías de fabricantes, sin leer la norma misma). En milímetros:

| Bandeja | Medida | Bandeja | Medida |
| --- | --- | --- | --- |
| GN 2/1 | 650 × 530 | GN 1/3 | 325 × 176 |
| GN 1/1 | 530 × 325 | GN 1/6 | 176 × 162 |
| GN 1/2 | 325 × 265 | GN 1/9 | 176 × 108 |

- GN 1/4 mide 265 por 162 o 163, según la fuente.
- La bandeja panadera es otro sistema: 600 × 400. Un equipo para una no siempre recibe la otra: se mira la ficha.
- "10-1/1" son 10 bandejas GN 1/1. "Mesón GN" quiere decir que adentro caben bandejas GN, no que mida eso por fuera.
- Canastillo de lavado: 500 × 500 en el Winterhalter PT-M; 400 × 400 en el lavavasos UC-S. Manda en el ancho de las mesas de entrada y salida.
- Cocción modular Electrolux 700XP y 900XP: módulos leídos de 400, 800 y 1200 de ancho; 730 o 930 de fondo; el tablero mide 250 de alto y va sobre una base.
- Un mesón o mural de acero de Estados Unidos viene en pasos de un pie: 1219 son 4 pies.
