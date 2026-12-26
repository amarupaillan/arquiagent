# Encargo: Instalaciones

- **Chat:** "ArquiAgent instalaciones trabajo E" → **Instalaciones**. Rama `claude/gallant-johnson-5ts552`.
- **Meta de Amaru (23 dic):** al elegir un muro, sus propiedades muestran ventilación, electricidad y extracción. En la maqueta, la ventilación se ve en 3D y hay modos de prueba, como el de aguas.

## Contexto que necesitas

- Tu traspaso, sección "Para quien integra".
- Tu rama entra cuarta, y es la que más choca: 36 archivos con la integración.
- La integración ya trae la edición por partes, que guarda desagüe y ventilación como partes del muro o del equipo (`drain_1`, `vent_1`).

## Tus carpetas

Lo que trae tu rama. En `ops-schema`, `plan-contract`, `plan-core` y `scene-core` solo lo que agregaste.

## Pasos

1. **Al día.** Une `origin/claude/nifty-sagan-v4eh6o`. Donde las dos ramas agregaron en el mismo lugar, van los dos lados. Los archivos generados (`schema/*.json`, `models.py`) se vuelven a generar con `export:schema`.
2. **Un solo dato** para desagüe y ventilación: manda el punto de instalación. "Ponle un desagüe" crea el punto y la ficha del muro lo muestra. Con prueba.
3. **Zonas y desniveles:** un piso con desnivel recibe la terminación de su zona. Con prueba.
4. Corre todo, avisa el commit y vuelve a ponerte al día cuando entren las ramas que van antes.
5. **Diseño, sin construir todavía:** una página en `docs/partes/pruebas-de-instalaciones.md` sobre cómo se calcularía con código hacia dónde corre el agua y cómo se dibujaría la ventilación en 3D.

## Terminado cuando

Tu rama une sin choques, con pruebas en verde y un solo dato para desagüe y ventilación.
