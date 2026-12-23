export { ScaleError, type ScaleErrorCode } from "./errors.ts";
export {
  readHistory,
  restoreVersion,
  type ScaleHistory,
  type ScaleVersion,
  updateScale,
} from "./history.ts";
export { compareProportions, type ProductSize, type ProportionCheck } from "./proportions.ts";
export { type Ask, type RankedReference, type Ranking, rankReferences } from "./ranking.ts";
export {
  type CeilingCheck,
  type Conflict,
  type Scale,
  type ScaleState,
  solveScale,
} from "./scale.ts";
export { toSurveyResult } from "./survey.ts";
