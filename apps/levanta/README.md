# Levanta

App de teléfono para levantar una pieza con la cámara. Caminas, las fotos se sacan solas, y cuando está el 3D la app te pregunta con qué medida darle el tamaño.

Hecha con Expo SDK 58. Abre en **Expo Go**, sin cuenta de Apple y sin servidor.

## Abrirla en un iPhone

1. En el iPhone, instala **Expo Go** desde la App Store.
2. Conecta el iPhone y el Mac al mismo wifi.
3. En el Mac, dentro de la carpeta del repo:

   ```bash
   export PATH=/Users/amaru/.nvm/versions/node/v22.24.0/bin:$PATH
   pnpm install --frozen-lockfile
   pnpm --filter @arquiagent/levanta start
   ```

4. Aparece un código QR. Apúntale con la cámara del iPhone y toca **Abrir en Expo Go**.
5. Si el iPhone pide permiso para la red local, di que sí.
6. Para apagarla, `Ctrl + C` en el Mac.

Si no conecta (wifi de oficina o de hotel), comparte internet desde el iPhone y conecta el Mac a esa red.

## Qué probar

- **Sin cámara:** «Probar con la cocina de ejemplo». Recorre todo con una cocina inventada y no guarda nada.
- **Con cámara:** «Levantar una pieza». Las fotos quedan en el teléfono. Subirlas está apagado, así que termina en «Guardar y volver».

Con el tamaño listo, «Seguir» lleva a un cierre que dice qué quedó guardado. Con la cuenta conectada, la pieza queda además en ArquiAgent, en Levantamientos. Ver el plano en el teléfono todavía no existe.

Lo que solo se comprueba en un teléfono:

- [ ] La vuelta avanza hacia el lado correcto al girar.
- [ ] Sale el aviso al mover rápido el teléfono, al apagar la luz y al apuntar a una ventana.
- [ ] En «Ver las fotos», una foto sacada de lado y otra con el teléfono al revés se ven derechas.
- [ ] Cerrar la app a mitad de camino y volver a abrirla: están todas las fotos.
- [ ] En un Android, la cámara parte bien aunque se le pida una foto más chica (se reinicia sola una vez al abrir), y las fotos salen derechas.
- [ ] Cerrar la app a la fuerza justo mientras guarda: la pieza sigue ahí.
- [ ] Mandarla al fondo pausa, y una llamada también.
- [ ] La voz habla, un toque la corta y el botón la apaga.
- [ ] Sigue el ritmo sin calentarse ni trabarse con 60 fotos o más.

Los umbrales de foto mala (`LIMITS` en `src/logic/quality.ts`) y el ritmo (`PACE` en `src/logic/capture.ts`) son un punto de partida: se probaron con imágenes inventadas, no en una cocina.

## Subir fotos

Viene **apagado** hasta que Amaru lo apruebe. Se prende con variables, nunca desde la app:

| Variable | Valor |
|---|---|
| `EXPO_PUBLIC_LEVANTA_UPLOADS` | `on` |
| `EXPO_PUBLIC_SUPABASE_URL` | la dirección del proyecto |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | la clave que empieza con `sb_publishable_` |

Todo lo que está en la app se puede leer: cualquier otra clave se rechaza.

**Hoy, aunque se prenda, no sube.** Guardar fotos de clientes lo decide Amaru, y sigue abierto. Con su sí se cambia `PHOTOS_APPROVED` a `true` en `src/platform/account.ts`; es lo único que falta en la app.

Lo que hace una vez abierto está en `src/logic/scans.ts`: crea la pieza y el escaneo, pide el 3D, pregunta cómo va y, al terminar, deja el tamaño y el levantamiento en la base. Repetirlo no duplica nada. Se probó con la API de tablas de Supabase (PostgREST) en un equipo de prueba; el bucket y el inicio de sesión, solo con un doble.

## Cómo está hecha

| Carpeta | Qué hay |
|---|---|
| `src/logic/` | todas las decisiones, sin pantallas ni teléfono. Es lo que se prueba |
| `src/platform/` | cámara, sensores, archivos, voz y sesión. `.web.ts` es la versión para mirar en el navegador |
| `src/screens/`, `src/ui/` | lo que se ve |
| `src/texts.ts` | todas las frases, copiadas de `docs/levanta-v2/diseno/textos.md`. Ninguna la escribe una IA |

La escala la calcula `packages/scale-engine`; la forma llega con `packages/scan-contract`.

```bash
pnpm --filter @arquiagent/levanta test
pnpm --filter @arquiagent/levanta typecheck
pnpm --filter @arquiagent/levanta lint
```

Para mirar las pantallas en un navegador: `pnpm --filter @arquiagent/levanta exec expo start --web`. La dirección elige lo que decidiría un teléfono: `?permiso=denied`, `?letra=1.9`, `?corte=38` (se corta la señal en la foto 38), `?uploads=off`, `?dudosa`, `?cuenta`.
