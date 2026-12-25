# Leer un plano: reglas, guías y la IA que mira recortes

Responsable: Lector de planos. Rama `guias-leer-plano`. Actualizado el 2026-12-25.

## Cómo se reparte el trabajo

1. **Reglas** (`services/cad-worker/.../plan_import`): muros, vanos, equipos con código o nombre, sillas, mesas, plantas y ventanales. Sin IA y sin costo.
2. **IA** (`apps/web/lib/imports/crops.ts`): mira solo las zonas donde quedó algo sin saber qué es. Recibe el recorte con las dudas numeradas, lo ya leído y las guías. Dice qué es, qué tan segura está y por qué.
3. **La persona** decide. La IA no dibuja muros, no pone medidas y nada de lo que propone entra solo.

**Está apagada y sin pantalla.** Falta medirla, conectar la ruta y mostrar sus respuestas en la revisión.

## Las guías

Ocho y un glosario, en `knowledge/leer-plano-*`. Cada guía dice cómo se ve cada cosa, con qué se confunde, cómo se desempata, cuándo se pregunta y trae casos resueltos. En cada llamada van la de oficio y hasta dos más, que elige el código según lo escrito en la zona. Una zona sin textos recibe las de dibujo y estructura.

El glosario no va entero: `glossary.ts` busca lo escrito en la zona y manda solo esas líneas, 12 como máximo.

`leer-plano-capas` todavía no la recibe nadie: el pedido no lleva los nombres de las capas.

### De dónde sale cada cosa

Cada guía abre con sus fuentes y una letra; cada dato lleva la suya, con artículo, figura o página.

| Tema | Fuente leída | Lo que falta |
|---|---|---|
| Vanos, escaleras, rampas | OGUC, texto vigente desde el 02-10-2026 | nada pendiente |
| Agua y alcantarillado | RIDAA, anexo 1: siglas y símbolos | nada pendiente |
| Electricidad | pliego SEC RIC N° 18 | nada pendiente |
| Recintos de cocina | Reglamento Sanitario de los Alimentos, al 06-03-2026 | nada pendiente |
| Equipos y autoservicio | manual de comedores del Departamento de Defensa de EE. UU. | es dibujo de EE. UU.: falta contrastarlo con uno chileno |
| Capas | guías de Misuri y Washington, que siguen el estándar de EE. UU. | la ISO 13567 es de pago: solo se leyó un resumen |
| Dibujo técnico | manual CAD de Los Álamos | las normas NCh e ISO de dibujo son de pago y no se leyeron |
| Oficio y casi todo el glosario de obra y cocina | práctica, sin documento | que lo confirme el arquitecto |

## Costo y tiempo por plano

Calculado con los recortes reales de los dos planos, sin llamar a la IA: 15 y 16 zonas. Con las guías anteriores eran unos 95.000 tokens de entrada y hasta 12.000 de salida: USD 0,28 y 0,31 con Sonnet 5.6. Las guías nuevas suman hasta 1.500 tokens por zona, unos USD 0,05 por plano: **cerca de USD 0,33 y 0,36**, bajo el tope de 0,60. El tiempo no está medido; dibujar los recortes demora unos 4 s.

| Variable | Usual | Qué hace |
|---|---|---|
| `PLAN_CROPS` | apagada | `on` la enciende |
| `PLAN_CROPS_MAX_ZONES` | 16 | zonas por plano; 16 es el máximo |
| `PLAN_CROPS_MAX_USD` | 0.60 | tope por plano, a precio de API |
| `AI_MODEL_CROPS` | `claude-sonnet-5-6` | modelo |

## El banco de casos

El repositorio es público: aquí van solo planos públicos o inventados (`apps/web/evals/planos`). Los 77 casos de los dos planos de la oficina, "Plano A" y "Plano B", están fuera de git: `reference/planos/nombre.pdf` y `nombre.casos.json` en el Mac.

```
pnpm medir:plano ver
pnpm medir:plano corta
pnpm medir:plano completa
```

`ver` no llama a nadie y deja los recortes en `reference/recortes`. `corta` mira 4 zonas por plano, una vez. `completa` mira todas, tres veces. Las dos comparan Sonnet con Opus, sin las guías y con ellas.

**Qué tan confiable es.** Las guías y las respuestas las escribió la misma sesión, mirando los dos planos de la oficina y diez láminas del manual de EE. UU. Un buen resultado ahí prueba poco. Las tres láminas `af-*` son la reserva: ninguna guía las cita, aunque solo prueban comedor y servicio, no cocina. Hace falta un tercer plano de la oficina, y que alguien revise las respuestas.

## Preguntas para el arquitecto

Son las que solo él puede contestar. Con una respuesta corta basta.

1. Los números altos, como K200, A190 o R200, ¿son siempre campanas y repisas, lo que va colgado?
2. ¿El mismo número en otra zona es el mismo equipo? Por ejemplo, M5 y B5.
3. En una línea de autoservicio, ¿el código del mueble (A01) incluye lo que lleva encima, o se cotiza aparte?
4. Un rectángulo sin código entre dos equipos, ¿es un mesón neutro o un espacio libre?
5. ¿Cómo dibuja usted lo que va arriba, y cómo lo que se va a demoler?
6. En sus capas, "SE CONSTRUYE", ¿es solo muros nuevos o también muebles y rieles?
7. Una puerta de vaivén, una corredera y un pasaplatos, ¿cómo los dibuja?
8. ¿A qué altura corta la planta? ¿Una ventana alta la dibuja distinta?
9. Las rejillas de piso y los gabinetes de incendio, ¿los quiere en el plano o solo como referencia?
10. ¿Qué mira primero cuando recibe un plano ajeno, y qué error ve más seguido?

La 10 es la más valiosa: que la cuente con sus palabras, ojalá con un plano en la mesa.
