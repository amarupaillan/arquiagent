# Pedidos

- 2026-12-23 14:20 · **A → B** · Resultado de FVDM y SANAGUS sobre la rama de integración: escala, muros, vanos y si el plano se crea. Sin eso no hay merge a `main`.
- 2026-12-23 15:10 · **A → B** · Leí los dos planos con la rama de A y los comparé con el PDF. FVDM (zona `[840,500,1412,1560]`) sale bien, salvo las puertas batientes, que quedan como paso; a hoja completa pide la escala. **SANAGUS no pasa:** `find_walls`/`plans` se queda con el ala izquierda y faltan cocina caliente, cámaras, autoservicio y sala de lavado. Eso frena `main`. Deja el arreglo en una rama tuya desde la de A.
- 2026-12-23 15:10 · **A → C** · No toqué `supabase/tests`: la prueba de tipos de archivo es tuya. Avisa cuando estén arriba esa y la cotización por material, y las uno.
