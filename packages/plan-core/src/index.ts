export { apply, type ApplyOptions } from "./apply.ts";
export {
  canonicalEntities,
  canonicalJson,
  cloneDoc,
  docsEqual,
  type Doc,
  emptyDoc,
  entitiesOf,
} from "./doc.ts";
export {
  DEFAULT_DIMENSION_OFFSET_MM,
  DEFAULT_MIN_AISLE_MM,
  DEFAULT_SNAP_TOLERANCE_MM,
} from "./defaults.ts";
export { type PlanError, type PlanErrorCode, type PlanNotice, type Result } from "./errors.ts";
export { ceilingHeightAt } from "./ceiling.ts";
export { isProvisional, type Need, needsOf, SERVICE_KINDS, SERVICES } from "./services/kinds.ts";
export { missingFor, type MissingService, missingServices, servedBy } from "./services/missing.ts";
export { runPolygon, type ServicePlace, servicePlace, serviceState } from "./services/place.ts";
export type { DrawingService } from "./services/draw.ts";
export { type DrawingLevel, levelText } from "./levels/draw.ts";
export {
  type FloorAt,
  floorSampler,
  levelsInOrder,
  standingOf,
  standsOnFloor,
} from "./levels/floor.ts";
export { nameOf } from "./names.ts";
export { type LevelPart, partHeight, partsOf } from "./levels/shape.ts";
export { invert } from "./invert.ts";
export type { UndoToken } from "./undo.ts";
export { detectRooms, type DetectedRoom, type DetectRoomsOptions } from "./rooms.ts";
export { render } from "./render.ts";
export { type DocDiff, diffDocs, type EntityChange, type EntityRef } from "./diff.ts";
export { pointInPolygon } from "./geometry.ts";
export {
  BOWL_WORDS,
  BURNER_WORDS,
  classifyEquipment,
  countInLabel,
  DOOR_WORDS,
  EQUIPMENT_KINDS,
  type EquipmentKind,
  plain,
} from "./kinds.ts";
export { clearLengthsOf, interiorRooms, type InteriorRoom, type RoomSide } from "./interior.ts";
export {
  checkMeasure,
  looseEnds,
  type LooseEnd,
  measure,
  MEASURE_TOLERANCE_MM,
  type MeasureCheck,
  type MeasureTarget,
  type WrongDimension,
  wrongDimensions,
} from "./measure.ts";
export {
  planDrawing,
  type Drawing,
  type DrawingDim,
  type DrawingOpening,
  type DrawingOptions,
} from "./drawing.ts";
export type { DrawingLabel } from "./labels.ts";
export { type LabelScene, type LabelSizes, placeLabels, symbolsOf, textWidth } from "./labels.ts";
export { planSheet, type Sheet } from "./sheet.ts";
export { resolveRef } from "./refs.ts";
export { pieceCenter, resolveCommand } from "./resolve/index.ts";
export { type Gap, gapsOf } from "./resolve/gaps.ts";
export { type Hold, holdOf } from "./resolve/hold.ts";
export {
  BLOCKING_CODES,
  validate,
  type ValidateOptions,
  type ValidationWarning,
  type WarningCode,
} from "./validate.ts";
export const PACKAGE_NAME = "@arquiagent/plan-core" as const;
