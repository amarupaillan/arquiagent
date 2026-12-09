export { apply, type ApplyOptions } from "./apply.ts";
export {
  allocId,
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
export { type PlanError, type PlanErrorCode, type Result } from "./errors.ts";
export { invert } from "./invert.ts";
export { detectRooms, type DetectedRoom, type DetectRoomsOptions } from "./rooms.ts";
export { render } from "./render.ts";
export { resolveRef } from "./refs.ts";
export {
  validate,
  type ValidateOptions,
  type ValidationWarning,
  type WarningCode,
} from "./validate.ts";
export const PACKAGE_NAME = "@arquiagent/plan-core" as const;
