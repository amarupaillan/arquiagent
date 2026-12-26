# Cuadro de instalaciones del plano

Rama `claude/cuadro-instalaciones`, desde `main`. Es la primera entrega del punto D3 del encargo 13 (datos y BIM). El diseño por etapas está en `instalaciones-modelo.md`, rama `claude/instalaciones-modelo`.

## Qué resuelve

`/entregas/[id]/instalaciones` muestra qué pide cada equipo del plano: electricidad, gas, agua fría, agua caliente, desagüe y extracción. Se baja en PDF y Excel, para el eléctrico, el gasfíter y el de la campana. Se llega desde Entregas y desde "Equipos y cotización".

No se guarda: se calcula cada vez desde la versión del plano y las fichas de la librería. No cambia `ops-schema` ni la base.

## Criterios

- I-1 Una fila por equipo y una columna por servicio. Los iguales van juntos, con su cantidad.
- I-2 Cada casilla dice una de tres cosas, que no se confunden: lo que dice la ficha, "No lleva" (la ficha lo dice) o "Sin dato". Nada se supone.
- I-3 Cada dato muestra de dónde sale: en "De dónde sale cada dato", al final del PDF y en la hoja "Fuentes" del Excel. Sin fuente anotada, dice "Sin fuente: por confirmar".
- I-4 Avisa si la ficha está por confirmar, si la pieza no mide lo que dice su ficha y si el equipo no viene de la librería.
- I-5 La potencia suma solo un valor único en kW o W que la ficha dice que es eléctrico, y dice de cuántos equipos falta. No suma si hay dos versiones, una multiplicación, HP, un equipo a gas o tres cifras después del punto o la coma ("1,500 W" son miles en inglés). Si la ficha no aclara si la potencia es eléctrica o del gas, la fila lo avisa.
- I-6 Lo que ya está en el local va aparte y no suma. Lo que se retira no aparece.
- I-7 `viewer` ve el cuadro, pero no baja los archivos. Otra organización no ve nada.

## Qué no es

No es un cálculo. No da diámetros, caudales, empalme ni factor de demanda: eso lo define el proyectista. Tampoco dice dónde va cada punto; eso es la etapa 2.

## Límites que se conocen

- Los mesones y repisas que se fabrican salen "Sin dato" y no cuentan en la potencia que falta.
- Muchas fichas son de equipos para Estados Unidos (115 o 208 V, 60 Hz). El cuadro muestra lo que dice la ficha; todavía no avisa que esa versión no sirve en Chile.
- Una ficha que solo dice "agua" está anotada como agua fría en la librería. El aviso de quien la leyó sale junto a las fuentes.

## Cómo probar

```sh
cd apps/web && npx vitest run tests/services tests/quote
uv run pytest services/cad-worker/tests/test_services_sheet.py services/cad-worker/tests/test_quote_sheet.py
```
