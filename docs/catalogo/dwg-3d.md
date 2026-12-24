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

- **De pie.** Los de Moduline vienen acostados y girados en cualquier ángulo. Se reconoce la firma del programa que los exportó y se paran.
- **Medidas.** Si con la unidad declarada un equipo pasa de 8 metros, y en milímetros no, se leen milímetros. Le pasa a `NHT7`.
- **Colores.** Electrolux dibuja el acero en la capa roja. El color sale del material que dice el nombre de la capa (`GLASS`, `BLACK`, `200`). Si no dice nada, gris. Es una aproximación, no el color de catálogo.
- **Capas apagadas** no se llevan.

## Límites

- Un equipo con todos sus tornillos demora hasta medio minuto. Tope: 400.000 triángulos.
- Se reconoce qué lado va arriba, no cuál es el frente.
- Un sólido deformado por su bloque, o un cono ovalado, se salta y se cuenta.
- Las medidas no se compararon con las fichas de cada marca.
- Falta: la carga por carpeta con marca, tipo y código; guardar los planos 2D como ficha dibujada; y Revit.
