/**
 * Límites de validación. Todas las longitudes están en milímetros (mm) y los
 * ángulos en grados. Cambiar un límite cambia el contrato: actualizar el
 * JSON Schema (`pnpm --filter @arquiagent/ops-schema export:schema`) y los tests.
 */
export const LIMITS = {
  /** Coordenadas absolutas máximas del plano: ±1 km. */
  coordAbsMm: 1_000_000,
  /** Longitud de identificadores. */
  idMaxLength: 64,
  wallThicknessMm: { min: 10, max: 1000 },
  wallHeightMm: { min: 1000, max: 10000 },
  openingWidthMm: { min: 300, max: 6000 },
  openingSillHeadMm: { min: 0, max: 10000 },
  /** Lado mínimo y máximo del footprint de un equipo. */
  equipmentSideMm: { min: 50, max: 5000 },
  rotationDeg: { min: -360, max: 360 },
  soffitDropMm: { min: 0, max: 3000 },
  soffitDepthMm: { min: 20, max: 2000 },
  soffitVertices: { min: 3, max: 200 },
  dimensionOffsetAbsMm: 100_000,
  dimensionValueMm: { min: 1, max: 1_000_000 },
  noteTextLength: { min: 1, max: 500 },
  labelLength: { min: 1, max: 120 },
  roomNameLength: { min: 1, max: 120 },
  roomBoundaryWalls: { min: 3, max: 500 },
  underlaySideMm: { min: 1, max: 1_000_000 },
  underlayScale: { min: 0.0001, max: 100 },
  underlayOpacity: { min: 0, max: 1 },
  urlLength: { min: 1, max: 2048 },
} as const;
