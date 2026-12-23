# Traspaso: instalaciones y desniveles (parte E)

Rama `claude/gallant-johnson-5ts552`, al día con la integración (`claude/nifty-sagan-v4eh6o` en `9f8155e`): une sin choques. Actualizado: 2026-12-23. Sin PR y sin migraciones. Qué hace y cómo se usa: `docs/partes/instalaciones-y-desniveles.md`.

## Hecho

- `instalaciones-capas`: seis tipos de punto y la canaleta, en plano, maqueta, PDF y DXF; mostrar y esconder cada uno; lo que necesita cada equipo, con su valor y fuente; avisos de lo que falta; edición hablando y en Propiedades.
- `desniveles`: pisos a otra altura, rampas, gradas y caída a la canaleta, en plano, maqueta, PDF y DXF.
- Plano de ejemplo nuevo en la demostración: "PRUEBA Cocina con instalaciones y desniveles".
- Revisión independiente: 12 hallazgos. El de validación en Python queda en "Falta"; los demás se corrigieron, y los que cambian el plano o la lectura de frases tienen prueba (`plan-core/tests/installed-changes.test.ts` y `apps/web/tests/understand/works.test.ts`).
- **Un solo dato para desagüe y ventilación:** el punto de instalación. Voz, panel y edición por partes crean el mismo. La ficha del muro los muestra y agrega en "Instalaciones".
- **Zona y desnivel:** plataformas, rampas y gradas toman la terminación de la zona del piso, también en el frente.
- Diseño, sin construir: `docs/partes/pruebas-de-instalaciones.md` (agua y ventilación en 3D).
- Segunda revisión independiente, de esta tanda: 10 hallazgos. Corregidos con prueba, menos lo que se anota en "Falta".

## Falta

1. **Cortes y elevaciones:** heredan pisos y puntos. Se miró en pantalla una elevación con plataforma y enchufe; un corte con desnivel no se miró.
2. **Desagüe de un equipo a una distancia dicha** ("a 20 cm de la izquierda del lavafondos"): se pone en el lugar de siempre y se avisa que hay que correrlo.
3. **La IA no conoce las órdenes nuevas.** Las frases previstas se leen con reglas, gratis. Falta enseñárselas y medir, lo que cuesta llamadas pagadas.
4. **Probar en el iPad**, con lápiz y dedo.
5. **Un desnivel no sigue al muro que se corre:** se avisa y se arregla a mano.
6. **Python acepta dos cosas que TypeScript rechaza:** un punto de gas con forma de canaleta y un equipo con la misma necesidad repetida. La app valida en TypeScript.
7. **Detalle visual:** al borrar una canaleta con caída, la maqueta pinta de azul también el muro que llegaba hasta ese piso.

## Para quien integra

- Une sin choques sobre `9f8155e`. Los `schema/*.json` y `models.py` ya están regenerados.
- `add_service` ganó tres campos opcionales: `wall_id`, `along` y `label`. Los planos guardados no cambian.
- **Prueba al azar que falla de vez en cuando:** `scene-core/tests/component/any.test.ts`, "gives closed solids with their own names". No es de esta parte: un mesón con una caja agregada puede repetir el nombre de un sólido. Semilla `-916894651`, camino `39:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:9:1:1:1:5:1:4:14:14:14`.

## Decisiones

- El punto es el único dato. El equipo guarda lo que necesita; a qué está conectado se guarda en el punto.
- Lo que un equipo "suele necesitar" según su tipo es un supuesto, se muestra como tal y solo avisa cuando el plano ya tiene alguna instalación.
- Apagar una capa es solo de la pantalla: el PDF y el DXF salen con todo.
- Las marcas no salen en las fotos ni en el render.
- Las alturas de los desniveles se cuentan desde el piso del recinto.
- Al reemplazar un equipo se borran sus necesidades, porque la ficha era del anterior. Las conexiones quedan.

## Cómo probar

```bash
pnpm install --frozen-lockfile
pnpm --filter @arquiagent/web demo:seed
pnpm --filter @arquiagent/web demo
```

Abra el plano de ejemplo en `http://127.0.0.1:3461/planos` y pruebe: apagar "Agua fría", tocar la freidora y mirar Propiedades, decir "borra la canaleta" y "sube el piso 15 cm", y pasar a Maqueta.

## Últimos resultados (2026-12-23, ya con la integración)

| Paquete | Pruebas |
|---|---|
| ops-schema, plan-contract, plan-core | 185, 13 y 662, todas bien |
| scene-core | 947 bien, 41 omitidas |
| scene-view, scene-render, ai-adapter | 76, 43 y 58 bien |
| web | 2641 bien, 1 omitida |
| cad-worker, ops-schema en Python | 416 bien y 30 omitidas; 59 bien |

Tipos, eslint, prettier, ruff, mypy y `next build` sin errores. En pantalla, con un navegador de verdad y datos de ejemplo: ficha del muro, plano, maqueta y una elevación. **No se probó:** iPad, IA de verdad, los recorridos de Playwright (piden la base), semgrep (no está instalado aquí).
