# Importador: los dos planos reales, a hoja completa

2026-12-23. Rama `claude/focused-shannon-ujd3jr`, sobre `claude/nifty-sagan-v4eh6o`. Solo toca `services/cad-worker` (`plan_import`) y sus pruebas.

| Hoja completa, sin elegir zona | Antes (612c550) | Ahora |
|---|---|---|
| FVDM | Pedía la escala | 1:75 (12 de 15 cotas); 93 muros, 30 puertas, 19 ventanas, 12 pasos, 18 pilares, 248 equipos |
| SANAGUS | 1:75, solo el ala izquierda | 1:75 (52 de 60 cotas); 138 muros, 28 puertas, 37 ventanas, 18 pasos, 18 pilares, 206 equipos |
| Tiempo del proceso acotado, en la nube | FVDM 31 s | 22 a 25 s cada uno (tope: 110 s) |

`proposedFrom` acepta las dos lecturas: el plano se puede crear. No se probó en el iPad ni contra Supabase.

## Qué se arregló

- **Recorte del PDF.** FVDM trae muros recortados que no se ven ni se imprimen; ya no se leen.
- **`SE CONSTRUYE` es muro.** Ahí dibuja la oficina los tabiques nuevos. La capa de estructura también puede ser cara de muro.
- **Escala con dos dibujos en la hoja.** Manda el que más mide sobre el papel; no cuentan los números de la grilla.
- **Alas separadas.** Un grupo de muros a menos de 2,5 m del plano, o dentro de su contorno, es del mismo plano.
- **Puertas con arco segmentado**, que salían como paso.
- **Pilares** dibujados en la capa de los muros.
- **Muros dibujados por tramos**, que se tomaban por línea segmentada.

## Lo que falta en el lector

- Muros diagonales cortos (cámara de preelaborados y bodega de loza en FVDM) y el muro sur de la cocina caliente de SANAGUS, con sus ventanas.
- Fachadas de vidrio: SANAGUS no trae su perímetro.
- Los frentes de los mesones de autoservicio de FVDM salen como muros delgados, y los peldaños de las escaleras de SANAGUS como equipos.
- Casi todos los equipos quedan como "Equipo", por revisar: el plano trae códigos, pero no su listado.
- Dos plantas distintas a menos de 2,5 m una de la otra se leerían juntas: ahí sirve "Leer solo una parte".
- Los textos recortados del PDF se siguen leyendo.

Los PDF son de clientes y no van en esta rama. Cada falla tiene su prueba con un dibujo inventado en `tests/test_plan_import_real.py`.
