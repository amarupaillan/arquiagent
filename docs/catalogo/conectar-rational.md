# Conectar Rational y traer un equipo de prueba

Para Amaru, en su Mac. **Nadie ha entrado todavía al portal real:** esta es la primera prueba. La clave se escribe solo en la app, nunca en un chat.

## Una sola vez

1. **La rama ya está en `main` y la base al día.** Falta aplicar `20261223150000_supplier_account.sql` y las pendientes anteriores. Pídaselo al chat Integrador; no se aplican sin su sí.
2. **Baje el navegador.** En Terminal, si su Mac tiene chip Apple (M1 o más nuevo):

   ```sh
   mkdir -p ~/arquiagent-navegador && cd ~/arquiagent-navegador
   curl -LO https://github.com/h4ckf0r0day/obscura/releases/download/v0.2.9/obscura-aarch64-macos.tar.gz
   echo "4b3dbc9326c935954c6e7f7f119d5e0919b7e9c8647e713f415b87bd036813ca  obscura-aarch64-macos.tar.gz" | shasum -a 256 -c
   tar -xzf obscura-aarch64-macos.tar.gz && find "$PWD" -name obscura -type f
   ```

   Tiene que decir `OK`. Si no, no siga. La última línea muestra la ruta del programa.
3. **Agregue dos líneas** al `.env.local` donde ya están las otras claves de la app, y reiníciela:

   ```sh
   PORTAL_BROWSER_BIN=la-ruta-que-salió-recién
   ARQUIAGENT_DATA_DIR=/Users/su-usuario/arquiagent-datos
   ```

   Si `ARQUIAGENT_DATA_DIR` ya está, déjela como está.

## La prueba

1. Abra **Librería → Proveedores**. Si Rational no aparece, agréguela.
2. Toque **Conectar cuenta**. Escriba usuario, clave y la página donde usted ingresa siempre, copiada desde el navegador. La app sugiere `https://portal.rational-online.com`; esa dirección existe, pero no se comprobó que sea la de su cuenta.
3. Lea las condiciones del portal. Solo si permiten bajar los archivos para sus proyectos, marque la casilla.
4. Toque **Buscar 3D** y escriba un solo modelo con su tamaño: `iCombi Pro 6-1/1`.
5. Si llega un código, escríbalo ahí mismo. Tiene 3 minutos.
6. Abra el equipo desde el resultado. Revise nombre, medidas y 3D. Queda "por confirmar" hasta que usted lo confirme.

La búsqueda baja hasta 10 archivos. Con el modelo completo deberían ser pocos.

## Si algo falla

| Dice | Qué hacer |
|---|---|
| No aceptó el usuario o la clave | Revíselos en el portal y cámbielos en la app. Ella no insiste, para que no bloqueen la cuenta |
| No quedó claro si entró | Pruebe la clave en el portal. Si sirve, marque la casilla y repita |
| Pide demostrar que hay una persona | Ahí se detiene. Baje el archivo a mano |
| Llevó a otra dirección, o no encontró dónde escribir | Copie la dirección exacta de la página de ingreso. Si sigue igual, mande una foto de esa página **sin la clave** |
| No encontró archivos | Mande una foto de la página donde usted baja el 3D |
