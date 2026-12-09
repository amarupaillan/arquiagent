# packages/ai-adapter

Adaptador de proveedores de IA y de voz. Es el **único** lugar del repo donde se importa un SDK de proveedor
(hoy: `@anthropic-ai/sdk` en `src/providers/anthropic.ts`). Cumple D12: proveedor intercambiable.

## Contenido

- `src/types.ts`: interfaces `AiProvider` (salida JSON estructurada con visión opcional) y `VoiceProvider`
  (voz a texto), más `AiError` con códigos controlados (`NOT_CONFIGURED`, `UPSTREAM`, `BAD_OUTPUT`, `PRICE_UNKNOWN`).
- `src/pricing.ts`: precios por millón de tokens, con fuente y fecha de verificación. Sin precio, el modelo no se llama.
- `src/metering.ts`: `createMeteredAi` mide latencia, calcula costo y emite una fila por llamada a un `CostSink`
  (también cuando falla).
- `src/providers/anthropic.ts`: proveedor Anthropic. La salida se fuerza con una herramienta. Sin clave, no llama a nada.
- `src/providers/fake.ts`: proveedor simulado con respuestas en orden. Para tests, sin red ni costo.
- `src/voice/deepgram.ts`: voz a texto por la API REST de Deepgram (sin SDK). Más un proveedor simulado.

## Reglas

- Los tests no llaman a ningún proveedor. El cliente de Anthropic se inyecta; el de Deepgram recibe un `fetch` falso.
- Ningún error del SDK o del proveedor llega con su mensaje original (puede traer datos de la petición).
- Cada llamada se registra en `cost_ledger` a través de `CostSink` (ver `apps/web/lib/costs/`).
