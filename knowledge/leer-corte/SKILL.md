---
name: leer-corte
description: Cómo leer las cotas de un corte o elevación dibujado a mano o impreso
surface: [section]
reviewed_on: 2026-12-26
---

# Leer un corte

Fuente: `apps/web/lib/section/proposal.ts` y `docs/handoff/corte-del-recinto.md`. Cómo se acota un corte es práctica del oficio, por confirmar con el arquitecto.

- Un corte mira el recinto de lado: abajo está el piso y arriba el cielo.
- Interesan solo las cotas que van **del piso al cielo**. El ancho, el alféizar, el alto de una puerta, lo que baja una cenefa y la altura de la losa o del techo de afuera no son alturas de cielo.
- Si hay losa o cubierta sobre un cielo, la altura es la del cielo, la de más abajo.
- La cota se copia como está escrita: «2,40», «240», «h=2,40», «2400 mm».
- Una cifra tachada vale la nueva. Si no se sabe cuál es, se copia como se ve y no se completa.
- El cielo es parejo (`level`), sube de un lado al otro (`sloped`), tiene dos aguas (`gable`) o es curvo (`vault`). Si el dibujo no lo muestra claro, es `unclear`.
