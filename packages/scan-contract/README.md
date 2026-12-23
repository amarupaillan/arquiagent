# packages/scan-contract

Lo que se pasan entre sí las piezas de Levanta v2. Es datos y reglas; no calcula nada.

| Formato | Quién lo escribe | Quién lo lee |
|---|---|---|
| `ScanGeometry` | `services/model-worker` (reconstrucción) | `scale-engine`, `scan-model`, la app |
| `ScaleReference` | la app y `scale-engine` | `scale-engine`, la base |
| `RecognisedRoom` | `scan-model`, antes de que haya tamaño | la app y `scale-engine`, que lo lleva al tamaño real |
| `SurveyResultV2` | la app Levanta | ArquiAgent (`apps/web/lib/surveys`) |

- Ejes: x a la derecha, y **hacia arriba**, z desde el piso. Esquinas en el sentido del reloj, por la cara interior.
- `ScanGeometry` **no está en milímetros**: tiene la forma, no el tamaño. El tamaño es un solo número que calcula `scale-engine`.
- Una medida de cámara lleva `estimada`, nunca `con`.
- `fixtures/` es una cocina en L inventada; 1 unidad de escaneo son 1.250 mm. Se rehace con `node scripts/make-fixtures.ts`.
- Al cambiar un formato: `pnpm export:schema` y subir los archivos de `schema/`.
