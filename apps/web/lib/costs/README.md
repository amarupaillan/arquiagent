# lib/costs

Registro de costos (`cost_ledger`, docs/DATA_MODEL.md y A14). Cada llamada a modelo o a voz produce una fila.

- `ledger.ts`: contrato `CostLedgerRow`, mapeo desde `CallRecord` del adaptador y escritor en memoria.
  La escritura real en Postgres depende de W09. Tokens y latencia van codificados en `ref` (JSON) mientras no
  exista una columna para ellos (ver docs/pendientes/w13-decisiones.md).
