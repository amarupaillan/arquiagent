import { z } from "zod";
import { ScanGeometry } from "./geometry.ts";
import { RecognisedRoom } from "./recognised.ts";
import { SurveyResultV2 } from "./result.ts";
import { ScaleReference } from "./scale.ts";

/** For Python and for the database tests. The checks between fields only live in the Zod version. */
export const schemas = () => ({
  "recognised-room": z.toJSONSchema(RecognisedRoom),
  "scan-geometry": z.toJSONSchema(ScanGeometry),
  "scale-reference": z.toJSONSchema(ScaleReference),
  "survey-result-v2": z.toJSONSchema(SurveyResultV2),
});
