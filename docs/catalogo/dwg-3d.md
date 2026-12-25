# El 3D de un equipo en DWG

La app abre el DWG 3D tal como llega. Nadie tiene que exportarlo a otro formato. El original se guarda intacto y el GLB que se ve en la maqueta es una copia aparte.

## Los 155 archivos de los proveedores

Revisados el 2026-12-24, uno por uno. Los archivos no están en el repositorio.

| Marca | Archivos | Solo caras | Caras y sólidos | Solo sólidos | Plano 2D |
| --- | --- | --- | --- | --- | --- |
| Electrolux | 63 | 41 | 15 | 3 | 4 |
| Moduline | 64 | 0 | 0 | 64 | 0 |
| Sammic | 25 | 0 | 0 | 25 | 0 |
| Roaster | 3 | 0 | 0 | 3 | 0 |
| **Total** | **155** | **41** | **15** | **95** | **4** |

**151 se ven con su forma real.** Los 4 que no son planos 2D: `WH6-20CV`, `WH6-33CV`, `WS6-35 Compass Pro` y `TD6-10`. De 105.305 caras de sólidos se perdió una, en la marmita `391121`.

## Cómo funciona

1. `cad_worker.equipment` (Python, proceso aparte y con topes) lee el DWG con `ezdwg` (MIT), que ya se usaba para los planos.
2. Las caras sueltas salen como triángulos. Los sólidos ACIS se escriben como STEP. Ese traductor es nuestro.
3. `packages/model-convert` junta las dos cosas en un GLB, con el mismo lector de STEP de siempre.

No se usa InventorLoader: es GPL-2.0, necesita FreeCAD entero y no cambia desde 2024. Tampoco hace falta el servicio pagado de Autodesk.

## Lo que se decide solo

- **De pie.** Los de Moduline vienen acostados y girados en cualquier ángulo. Se reconoce la firma del programa que los exportó y se paran. Los de Coreco también vienen acostados: se conocen por el nombre de su bloque, `sgBrepBlock__`.
- **Medidas.** Si con la unidad declarada un equipo pasa de 8 metros, y en milímetros no, se leen milímetros. Le pasa a `NHT7`.
- **Colores.** Electrolux dibuja el acero en la capa roja. El color sale del material que dice el nombre de la capa (`GLASS`, `BLACK`, `200`). Si no dice nada, gris. Es una aproximación, no el color de catálogo.
- **Capas apagadas** no se llevan.

## Medidas contra la ficha pública

17 equipos del mismo modelo, comparados el 2026-12-24. En milímetros: ancho x fondo x alto. Las fichas se leyeron por el buscador, sin abrir cada PDF.

| Equipo | Ficha | DWG completo | Resultado |
| --- | --- | --- | --- |
| Electrolux 727736 | 895 x 939 x 1731 | 895 x 942 x 1731 | Calza |
| Electrolux 727743 | 1040 x 850 x 1741 | 1040 x 947 x 1741 | Calza el cuerpo (fondo 850) |
| Electrolux 371015 | 800 x 730 x 250 | 800 x 734 x 332 | Calza el cuerpo (alto 250) |
| Electrolux 371021 | 800 x 730 x 250 | 800 x 734 x 332 | Calza el cuerpo (alto 250) |
| Electrolux 391002 | 800 x 930 x 250 | 800 x 934 x 312 | Calza el cuerpo (alto 250) |
| Roaster R56 | 785 x 777 x 1095 | 788 x 871 x 1099 | Calza el cuerpo (fondo 777) |
| Roaster R76 | 985 x 777 x 1095 | 988 x 871 x 1099 | Calza el cuerpo (fondo 777) |
| Roaster ROC56 | 785 x 777 x 1685 | 788 x 871 x 1687 | Calza el cuerpo (fondo 777) |
| Sammic PI-20 | 433 x 635 x 786 | 435 x 634 x 786 | Calza |
| Sammic CA-31 | 389 x 405 x 544 | 375 x 408 x 549 | 14 mm menos de ancho |
| Sammic SE-410 | 484 x 529 x 413 | 485 x 545 x 424 | Hasta 16 mm más |
| Sammic ES-100 | 540 x 750 x 665 | 613 x 750 x 685 | 73 mm más de ancho |
| Moduline HHT081E | 550 x 735 x 1010 | 554 x 763 x 1038 | Hasta 28 mm más |
| Moduline HHT082E | 755 x 855 x 1010 | 759 x 883 x 1038 | Hasta 28 mm más |
| Moduline CHC052E | 805 x 895 x 945 | 809 x 939 x 973 | Hasta 44 mm más |
| Moduline RRT161E | 890 x 815 x 1820 | 915 x 836 x 1831 | Hasta 25 mm más |
| Moduline RRT112E | 1010 x 855 x 1130 | 1035 x 859 x 1189 | Hasta 59 mm más |

**Calzan 9 de 17**, con 5 mm de margen: 2 enteros y 7 en el cuerpo. En esos 7 la ficha no cuenta lo que sobresale. **Los otros 8 difieren entre 14 y 73 mm** y no se sabe por qué: puede ser otra versión del equipo. No hay ninguno con la unidad o los lados cambiados.

Para dejar espacio en un plano sirve el tamaño completo. Para la ficha se usa la medida publicada.

## Los de Coreco

Coreco publica el DWG 3D en la ficha del modelo, sin cuenta. Hasta el 2026-12-25 la app decía que eran planos. Había tres causas, ya corregidas:

- Guardan los sólidos en una versión antigua de ACIS (la 4), con registros más cortos.
- `ezdwg` entrega solo los sólidos del primer tramo del archivo, y no los de más de 256 KB. Los demás los lee `equipment/datastore.py`.
- Algunos sólidos vienen con las últimas letras en cero. Falta un registro y el resto se ve.

Probados cinco, mirando el resultado: `MRS-200`, `MCGPV-220`, `MLB-650`, `EBC-1302-BI` y `MR80-150`. De 372 sólidos se leyeron todos; al `MR80-150` le faltan 20 caras de unas 7.900. Los 155 de arriba dan lo mismo que antes, byte por byte. **No todos los modelos tienen 3D:** de los ocho pedidos además del `MRS-200`, cuatro respondieron con una página en vez del archivo.

## Límites

- Un equipo con todos sus tornillos demora hasta medio minuto. Tope: 400.000 triángulos.
- Se reconoce qué lado va arriba, no cuál es el frente.
- Un sólido deformado por su bloque, o un cono ovalado, se salta y se cuenta.
- Las medidas se compararon con la ficha en 17 equipos, no en los 151 (abajo).
- Falta: la carga por carpeta con marca, tipo y código; guardar los planos 2D como ficha dibujada; y Revit.
