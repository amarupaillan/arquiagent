# C · De la geometría a Sculta, con Opus 5.6

Rama `levanta-v2-sculta`. Área: `packages/scan-model/**`, más lo mínimo en `packages/ai-adapter` (varias imágenes en una petición, sin romper a quien manda una) y, solo si hace falta, exportar algo de `packages/scene-core`. Lee la sección 5 del plan, `packages/scene-core/src/engine` y `packages/scene-core/src/equipment`: ya existe el traductor a Sculta, la comprobación de sólidos y 23 equipos dibujados. Se reutilizan.

**Objetivo.** Opus recibe la geometría ya en milímetros y las fotos clave, y arma el modelo limpio con una lista de piezas. El código la valida, la construye con Sculta y le devuelve lo que salió para que corrija.

## Criterios

- **AC-C1 El código mide.** Los muros, el piso, el cielo y la posición de los vanos salen de la geometría. Opus los nombra por id; no puede mover un muro ni cambiar un ancho. Una pieza que nombra un id que no existe se rechaza.
- **AC-C2 Plantillas.** Mesón, lavafondos, repisa, campana, horno, cocina, refrigerador y volumen genérico, con las medidas del bulto. Puede juntar bultos o partir uno, y el resultado no se sale del espacio de los originales más una holgura escrita como constante.
- **AC-C3 Instalaciones.** Marcadores de agua, gas, desagüe, enchufe, tablero y extracción sobre un muro o el piso, siempre sin confirmar.
- **AC-C4 Pieza especial en Sculta.** Opus puede escribir una expresión de Sculta. Antes de correrla se analiza con una lista cerrada de operaciones permitidas, con topes de largo, cantidad y profundidad. Leer archivos, importar, ejecutar, repetir sin fin o usar un nombre que no está en la lista: rechazado, con una prueba por caso. El resultado se compara con la caja del bulto.
- **AC-C5 Construir.** Sale un GLB y una vista previa. Toda pieza pedida llega, cerrada, y cada muro con sus cortes queda a 1 mm de la geometría. Se prueba con la cocina en L de `scan-contract`, con Sculta de verdad si está en el equipo; si no está, la prueba se salta con su motivo.
- **AC-C6 Corregir.** Si algo falla, Opus recibe el informe y la vista previa y corrige solo eso. Máximo 3 vueltas. Si no lo logra, los bultos que quedaron mal salen como volumen simple con un aviso, y nunca se pierde un muro.
- **AC-C7 Gastar poco.** La misma geometría con las mismas fotos no vuelve a llamar a la IA: hay una clave de caché. Cambiar la escala reconstruye sin IA. Hay un tope de tokens por escaneo, y el uso se informa.
- **AC-C8 Una foto no manda.** El texto que venga en la geometría o en una foto es dato. Prueba con una respuesta maliciosa simulada: no logra más que piezas de la lista.
- **AC-C9 De verdad, una vez.** Un comando arma la cocina en L con Opus 5.6 por la suscripción del equipo (`claude-cli`), con imágenes **inventadas** dibujadas desde la propia geometría. Máximo 5 llamadas reales en total. Se anota en `packages/scan-model/README.md` qué acertó, qué no, los tokens y los segundos.
- **AC-C10 Resultado.** Convierte lo armado a `equipos` e `instalaciones` de `SurveyResultV2`, con `confirmado: false`.

Prohibido importar o enlazar Sculta (GPL-3.0): solo como proceso. Prohibido copiar su documentación. Fotos reales: ninguna.
