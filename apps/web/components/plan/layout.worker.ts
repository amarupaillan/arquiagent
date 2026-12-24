import type { Drawing } from "@arquiagent/plan-core";

import { layoutTexts, type PlanTexts } from "./label-layout";

export interface LayoutAsk {
  id: number;
  drawing: Drawing;
  minSize: number;
}

export interface LayoutAnswer {
  id: number;
  texts: PlanTexts;
}

addEventListener("message", ({ data }: MessageEvent<LayoutAsk>) => {
  const answer: LayoutAnswer = { id: data.id, texts: layoutTexts(data.drawing, data.minSize) };
  postMessage(answer);
});
