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
  /** Altura libre de un cielo, medida desde el piso terminado. */
  ceilingHeightMm: { min: 1500, max: 15_000 },
  ceilingProfilePoints: { min: 2, max: 50 },
  ceilingVertices: { min: 3, max: 200 },
  /** Tangente de un cuarto del ángulo del arco: 1 es medio círculo. */
  bulge: { min: -1, max: 1 },
  /** Altura de un equipo o elemento, y de su base sobre el piso. */
  heightMm: { min: 1, max: 15_000 },
  baseZMm: { min: -5000, max: 15_000 },
  floorZMm: { min: -5000, max: 5000 },
  slabThicknessMm: { min: 1, max: 1000 },
  sectionSideMm: { min: 5, max: 5000 },
  elementPathPoints: { min: 1, max: 200 },
  edgeSizeMm: { min: 1, max: 1000 },
  attachGapMm: { min: 0, max: 20_000 },
  profileOffsetAbsMm: 1_000_000,
  /** Altura de un punto de instalación sobre el piso. */
  serviceHeightMm: { min: 0, max: 10_000 },
  channelWidthMm: { min: 50, max: 1000 },
  servicePointEquipment: { min: 0, max: 50 },
  needTextLength: { min: 1, max: 300 },
  floorLevelVertices: { min: 3, max: 200 },
  stepCount: { min: 1, max: 50 },
  /** Caída del piso hacia una canaleta. Son topes para no aceptar un disparate, no una norma. */
  fallPercent: { min: 0.1, max: 10 },
  /** Lado de una palmeta o una tabla: de un mosaico a una lámina entera. */
  tileSideMm: { min: 10, max: 3600 },
  jointMm: { min: 0, max: 30 },
  floorZoneVertices: { min: 3, max: 8 },
  /** Lado de una luminaria, y lo que da: de un foco a un campanazo de bodega. */
  luminaireSideMm: { min: 30, max: 5000 },
  lumens: { min: 50, max: 50_000 },
  kelvin: { min: 1800, max: 10_000 },
} as const;
