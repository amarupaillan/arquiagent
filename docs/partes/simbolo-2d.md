# Parte: dibujo en planta de un equipo

Área: librería. Contrato acordado con Maqueta el 2026-12-26; falta la respuesta de Lector.

## Qué hace hoy

1. La persona trae un DWG o un DXF plano, y queda en la ficha del equipo como dibujo.
2. En la ficha, «Dibujo en planta» muestra las vistas que trae el archivo. Si por medidas solo una puede ser la de arriba, viene marcada; siempre la confirma la persona.
3. La vista elegida se gira si hace falta (el frente va hacia abajo) y se guarda.

Todavía **no se dibuja en los planos**: va en la segunda entrega.

## Formato (`lib/library/symbol.ts`)

- JSON `{ v: 1, w, d, lines }`. Milímetros, origen en el centro, frente hacia +y (abajo), igual que `Equipment` con `rotation` 0. `lines` son trazos rectos: `[x, y, x, y…]`.
- Se guarda como un `asset` con `meta.format = "symbol"` y `meta.item`. No cambia nunca: otro dibujo es otro id. Vale el último.
- Cada lado puede apartarse hasta 30 mm de las medidas del equipo. Si no calza, no se guarda, y por eso primero tienen que estar las medidas.

## En los planos (segunda entrega)

- `Equipment.symbol_id`, opcional, apunta al archivo y se fija al poner el equipo.
- La app busca los dibujos y se los pasa a `plan-core`, al PDF y al DXF. Ninguno lee la base.
- Sin dibujo, sin encontrarlo, o si no calza con `footprint`: el rectángulo de siempre. Nunca se estira.
- Es solo dibujo: choques, cotas y calce siguen con `footprint`.

## Cómo se separan las vistas (`cad_worker/equipment/views.py`)

- Los trazos que casi se tocan son de la misma vista. Un marco alrededor de todo se saca, y va además la hoja completa como primera opción: con un equipo de una sola vista, ese «marco» es su contorno.
- Las cotas y las flechas no se llevan. Las curvas se pasan a tramos rectos, con hasta 6.000 puntos por vista.
- Un archivo puede decir milímetros y venir en otra escala: se prueba con mm, cm, pulgadas, pies y metros, y vale la que calza con las medidas.
- Límites: hasta 12 vistas; dos vistas pegadas salen como una.
