# E · Reconstrucción: de las fotos a la geometría

Rama `levanta-v2-reconstruccion`. Área: `services/model-worker/**` y su `uv.lock`. Python 3.12, tipado estricto. Mira cómo lo hace `services/cad-worker` (cola, subprocesos con topes) y sigue ese estilo.

**No se instala COLMAP ni se contrata nada.** Se deja todo escrito, probado con datos inventados y explicado.

## Criterios

- **AC-E1 Diagnóstico.** `python -m model_worker doctor` dice qué hay y qué falta (COLMAP, su versión, el paso denso elegido) y el comando exacto para instalarlo, sin instalar nada. Sin COLMAP, reconstruir falla con un código y una frase clara.
- **AC-E2 COLMAP.** Pasos con sus opciones contra una versión fijada y verificada en su documentación, pensados para un Mac M2 de 8 GB sin CUDA. Corre como subproceso con tope de tiempo y de salida, sin intérprete de comandos, en una carpeta propia que se borra. Lee el modelo que deja COLMAP con un lector propio, probado con archivos inventados.
- **AC-E3 El lugar es un ajuste.** El proceso no sabe si corre en el Mac, en un VPS o en una GPU. Las posiciones de las fotos y las superficies densas entran por dos interfaces chicas: COLMAP o posiciones que ya trae el teléfono; y ninguna, un comando local, o una función remota. **El camino completo funciona solo con CPU y sin paso denso**; ese paso es opcional y se elige por configuración. Modal es uno más de esos lugares: su función queda escrita, sin desplegar, con `map-anything-apache` fijado a una revisión y su licencia comprobada, tope de minutos y de dinero, y apagada si no hay tope. Solo corre si faltan superficies.
- **AC-E4 Planos.** De una nube de puntos con ruido, sin escala y girada: encuentra el piso y lo pone en z = 0, el cielo, los muros y las esquinas, vanos y bultos, y entrega un `ScanGeometry` válido. Pruebas con piezas inventadas: rectangular, en L, con un muro inclinado respecto de los otros, con 2 % de puntos sueltos, con muebles que tapan un tramo. En la cocina en L, esquinas a menos de 1 % del muro más largo. Mismo resultado con la misma semilla.
- **AC-E5 No inventa.** Un muro sin puntos, un cielo que no se vio o un contorno que no cierra salen como aviso, y una esquina no vista lleva `seen: false`. Con muy pocos puntos falla con un código.
- **AC-E6 Fotos clave.** Elige 8 a 12 que juntas muestren todos los muros y bultos.
- **AC-E7 Trabajo.** Un manejador recibe `scan.reconstruct` con `{org_id, survey_id, scan_id}`, baja las fotos por un puerto (falso en las pruebas), y guarda la geometría con el resultado de la parte G. Repetirlo no duplica. Un nombre de archivo raro, un archivo que no es imagen, una imagen enorme o demasiadas fotos: rechazado antes de abrirlo.
- **AC-E8 Explicado.** El README dice qué instalar, cuánto ocupa, cuánto cuesta y cómo correr la prueba 0B a mano, paso a paso, con lo no verificado marcado como tal.

Contrato con G: tabla `levanta.scan` y funciones `levanta.start_scan(p_scan uuid, p_job uuid, p_attempt int)` y `levanta.finish_scan(p_scan uuid, p_job uuid, p_attempt int, p_geometry jsonb, p_engine text, p_error_code text)`, que solo puede llamar el worker.
