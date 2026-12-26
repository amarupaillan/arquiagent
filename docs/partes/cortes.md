# Cortes: techo, alturas, pendientes y cenefas en la maqueta

Diseño corto, para que el dueño lo vea antes de programar (encargo 13, parte C). Inventario hecho sobre `main` cd66dc6, leyendo el código; no se probó cada pantalla.

## Ya existe

| Qué | Cómo está hoy |
|---|---|
| Datos | Altura general (`level.ceiling_h`). Cielo por recinto o por zona (`ceilings`): plano, o un **perfil** con varios quiebres y tramos curvos, arrastrado en una dirección, con espesor. Cenefas (`soffits`: contorno, cuánto baja, canto recto, a 45° o redondo). Vigas, pilares y ductos (`elements`). Altura del piso por recinto. |
| Operaciones | `ceiling.add/set/delete`, `level.set`, `soffit.*`, `element.*`. Por voz o texto, `set_ceiling`: plano o con una pendiente. |
| Pantalla | Propiedades: altura del cielo y «Forma del cielo» (**Plano** o **Inclinado**). Otra forma (dos aguas, bóveda) se muestra, pero no se edita ahí. |
| Maqueta | Dibuja cielo, cenefas y vigas; muros y luces siguen la forma. El techo parte oculto: botón **Mostrar techo**. |
| Láminas | Cortes por una línea que se dibuja en el plano, y elevaciones, en PDF y DXF. La línea queda en el aparato, no en el plano. |

O sea: la maqueta ya puede tener techo. Lo que falta es **decir su forma dibujando**.

## Falta

1. Ver y cambiar el corte de un recinto: hoy no hay dónde mover un quiebre ni ver la altura de cada punto.
2. Elegir dos aguas o bóveda sin escribir una orden.
3. Cenefas y vigas vistas en corte, con su altura, para corregirlas ahí.
4. Que el lector de croquis lea un corte: sus instrucciones mencionan cenefas y vigas, pero no dicen cómo armar un cielo.
5. Que las líneas de corte queden guardadas en el plano (cambia el contrato).
6. Techos con pendiente en dos direcciones (cuatro aguas): el modelo actual no los puede describir.

## Primera entrega (chica)

**«Corte del recinto»**: desde un recinto, una vista de perfil con el cielo, las cenefas y las vigas.

- Formas listas: plano, inclinado, dos aguas y bóveda.
- Se arrastra un quiebre o se escribe su altura. Lo que nadie dijo sale con ≈.
- Cada cambio queda en azul hasta aceptarlo, y la maqueta lo muestra con el techo puesto.

Usa las operaciones que ya existen: **no cambia el modelo ni la base**.

## Después, en este orden

1. Subir la foto de un corte dibujado: la IA propone alturas y forma, y pregunta lo que no esté.
2. Guardar las líneas de corte en el plano.
3. Cuatro aguas, solo si aparece un caso real.

## Preguntas para el dueño

1. ¿Los cielos que le tocan son planos, inclinados, dos aguas y bóveda, o hay otros?
2. ¿El corte parte dibujándose en la app, o con la foto de un corte a mano?
