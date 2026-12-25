import type { Doc } from "@arquiagent/plan-core";

import { type Finding, reviewPlan, type Written } from "./review";

export interface ReviewAsk {
  doc: Doc;
  written: readonly Written[];
}

export interface ReviewAnswer {
  findings: Finding[];
}

addEventListener("message", ({ data }: MessageEvent<ReviewAsk>) => {
  const answer: ReviewAnswer = { findings: reviewPlan(data.doc, data.written) };
  postMessage(answer);
});
