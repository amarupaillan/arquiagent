import type { Drawing } from "@arquiagent/plan-core";

import { layoutTexts, type PlanTexts } from "./label-layout";

export interface LayoutAsk {
  drawing: Drawing;
  minSize: number;
}

export interface LayoutAnswer {
  texts: PlanTexts;
}

addEventListener("message", ({ data }: MessageEvent<LayoutAsk>) => {
  const answer: LayoutAnswer = { texts: layoutTexts(data.drawing, data.minSize) };
  postMessage(answer);
});
