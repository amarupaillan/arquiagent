# Librería: entrar a los portales de proveedores

> **2026-12-23: construido en la rama `scraper-catalogos`, con cambios.** El dueño pidió ingresar la clave desde la app. Esa rama guarda las cuentas en el Mac. Qué se hizo y qué no: `docs/handoff/scraper-catalogos.md`.
>
> **Después, en `claude/festive-hypatia-xmb9zr`:** con la llave `SUPPLIER_SECRET_KEY` puesta, las cuentas van cifradas en la base; sin ella siguen en el Mac. También busca los 3D con la cuenta y pide el código de verificación. La base quedó más simple que en "Base": las personas solo miran y todo lo escribe el servidor; una visita a la vez se controla en memoria. Ver `docs/handoff/agente-portales.md`.

Plan del 2026-12-22. Pedido de Amaru: entrar con la cuenta de la empresa a los sitios que piden usuario y clave, y sacar ficha, medidas y 3D.

## Qué se vio sin iniciar sesión

| Empresa  | Sin cuenta                                                                                                                    | Con cuenta                                                                                                          |
| -------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| True     | medidas, ficha PDF y archivo Revit en cada producto (visto en TUC-27-HC); el CAD está en `truefoodservice.kclcad.com`         | no se vio qué agrega. Sus términos nombran un portal de repuestos                                                   |
| Unox     | medidas y enlaces a DWG 2D y 3D en cada producto (visto en XEVC-0711-GPLM-MS). Falta comprobar que el archivo baje sin sesión | Partner Hub: no se vio qué agrega                                                                                   |
| Rational | medidas de un solo tamaño por línea                                                                                           | `portal.` y `toolbox.rational-online.com`: más documentos para proyectistas y distribuidores. El registro es gratis |

Con esto, solo Rational necesita cuenta con seguridad. Para las demás se confirma primero qué falta: guardar una clave que no hace falta es riesgo sin beneficio.

## Términos

- **True, punto 2:** fuera del uso personal no comercial, no se puede reproducir ni redistribuir el sitio, entero o en partes, con ningún fin. El punto 1 pide permiso escrito para usar sus materiales. No nombra la extracción automática, pero el uso de Techline es comercial. **Marcado:** esto alcanza también a lo que hoy se lee sin cuenta. Conviene pedir permiso escrito al contacto comercial.
- **True, punto 19:** la cuenta del portal de repuestos es para uso interno propio y no se traspasa.
- **Unox y Rational:** no se encontraron los términos de sus portales; suelen mostrarse al registrarse. Hay que leerlos con la cuenta en la mano.

Cada portal queda en `sin revisar`, `permitido` o `prohibido`. Solo se entra a los `permitido`, y lo marca una persona con fecha y enlace a los términos.

## Mecanismo

**Un navegador sin pantalla (Playwright) en nuestro servidor, con una receta fija por portal.**

- **Por qué no Firecrawl:** la clave pasaría por sus servidores y la sesión quedaría guardada allá. Su modo sin retención es solo del plan Enterprise y no funciona con sesiones guardadas. Firecrawl sigue para las páginas públicas.
- **Por qué receta y no un agente de IA:** una página puede traer instrucciones escondidas. Ningún modelo ve la clave ni maneja la sesión abierta. La receta es código: dónde se ingresa, dónde se busca y dónde están la ficha y los archivos. Un portal nuevo es una receta nueva.
- **Costo:** Chromium en el servidor y mantener cada receta cuando el portal cambie. Playwright hoy está solo para pruebas: pasarlo a producción se aprueba aparte.

## Reglas

1. **La clave** se ingresa en "Cuentas de proveedores", se cifra en el servidor (AES-256-GCM, atada a su organización, sitio y número de cuenta) y no se vuelve a mostrar. La llave del cifrado está en el gestor de secretos del servidor, no en la base: una copia de la base no alcanza para leerla.
2. **La base** entrega a la pantalla solo sitio, estado y último uso. El texto cifrado lo lee únicamente el servidor. Ni la clave ni las cookies van a registros, errores o capturas.
3. **La clave se escribe solo en la dirección exacta de ingreso** de la receta, por HTTPS. Si la página redirige a otro sitio, se detiene.
4. **Un solo intento.** Clave rechazada: se detiene y avisa, para no bloquear la cuenta. Con captcha también se detiene; no se esquiva.
5. **Código de verificación:** se le pide a la persona en ese momento, vence a los 3 minutos y no se guarda.
6. **Solo leer.** Después de ingresar no se envían formularios, salvo buscar. No se compra, no se cotiza y no se cambia la cuenta.
7. **De a poco:** una sesión por cuenta, pausas entre páginas, y lo que pidió la persona, no el catálogo completo. Tope por búsqueda y por día.
8. **Lo que se trae** se guarda como `manufacturer`, sin confirmar, y pasa por los mismos controles de archivos que hoy. Los precios no se leen.

## Pantalla

Por empresa: "Sin revisar" (no se sabe si pide cuenta), "No necesita cuenta", "Falta la cuenta", "Conectada", "Clave rechazada", "Pide un código" o "No se permite". Acciones: conectar, cambiar la clave, probar y desconectar, que borra la clave. La clave nunca se muestra ni en parte.

**La cuenta suma, no reemplaza.** Sin cuenta, con la clave rechazada, sin el código o con "No se permite", se sigue buscando en lo público de esa empresa. La excepción es que el dueño decida no leer tampoco lo público (pendiente con True): para eso se quita la empresa de la lista.

En `suppliers` de cada búsqueda, `state` sigue diciendo cómo le fue (`ok`, `nothing`, `limit`, `failed`), y un campo aparte, `account`, dice qué pasó con la cuenta: `none`, `used`, `missing`, `rejected`, `needs_code`, `code_missed` o `not_allowed`. Van separados porque pueden darse juntos: encontró en lo público y la clave fue rechazada. Con `needs_code` viene cuándo vence. Lo de las demás empresas se entrega sin esperar el código.

## Quién

Arquitecto y administrador conectan y desconectan. Quien solo mira no ve la pantalla. Queda registro de quién conectó, cambió o usó cada cuenta.

## Base

Acordado con la conversación de la base el 2026-12-22.

- **`supplier_account`:** sitio, estado y último uso. `unique (org_id, site)`. Nadie cambia `site` ni `org_id`: la clave terminaría escrita en otro portal.
- **`supplier_account_secret`:** texto cifrado, nonce y versión de la llave, una fila por cuenta, con `on delete cascade`. RLS activo, sin políticas y sin permisos para `anon`, `authenticated` ni `agent_role`. Desconectar borra la fila.
- **`supplier_account_log`:** organización y sitio como texto, sin `cascade` desde la cuenta, así desconectar no borra la historia. La app solo agrega. La persona queda con `on delete set null`; si se usa un trigger para impedir cambios, tiene que dejar pasar ese. Nunca guarda el usuario del portal ni el error tal como vino.
- **Quién escribe qué:** la cuenta se crea con la sesión de la persona, y la base revisa el rol y pone autor y fecha. El servidor lee esa cuenta con la misma sesión antes de tocar el secreto: la de otra organización responde 404.
- **`service_role`:** solo para el secreto, el estado y el registro, en un único módulo. Es una excepción a D51 y va escrita en la decisión nueva (D58).
- **Estado:** `connected`, `rejected` y `needs_code` los escribe el servidor. La persona solo marca si los términos lo permiten, y la base exige fecha y enlace.
- **Un intento y una sesión por cuenta:** se deciden en la base, con un `update … where status = …` que gana uno solo. En memoria se perdería al reiniciar.

## Pasos

1. **Subir a mano:** la persona baja la ficha o el 3D del portal y lo suelta en el producto. Sirve para cualquier portal, sin guardar claves ni cambiar la base, y queda de respaldo donde se prohíba entrar. Ficha: PDF, hasta 20 MB. 3D: GLB, DWG, DXF, RFA, STEP, SKP, FBX o ZIP, hasta 50 MB. El tipo se reconoce por el contenido. Solo el GLB se ve en la maqueta; las medidas del producto no cambian al subir un archivo.
2. **Cuentas:** migración nueva (`20261222150000` o posterior, sin aplicar; ver "Base"), cifrado, rutas y registro de uso. Pruebas: otra organización y quien solo mira no llegan; la clave no aparece en respuestas ni registros; la llave equivocada no descifra.
   - `lock_timeout` de 5 s, `enable row level security` y `revoke all` explícitos. Nada para `agent_role`.
   - Quién conectó y cuándo lo pone la base. La referencia a `auth.users` no traba el borrado de una cuenta.
   - Una prueba por cada "no puede": otra organización, quien solo mira, sin sesión y agente.
   - Además: el secreto copiado a otra cuenta no descifra; dos pedidos a la vez, entra uno; desconectar deja cero secretos y conserva el registro; arquitecto y administrador tampoco leen el secreto.
3. **Rational**, con su receta, probada contra un portal de mentira en las pruebas y después contra el real con la cuenta de la empresa.
4. **Las demás**, una por una, cuando se confirme que hace falta.

Antes de publicar: revisión de seguridad independiente y dos cuentas reales de organizaciones distintas.
