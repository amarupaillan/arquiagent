import type { PlanDoc } from "@arquiagent/plan-contract";

import { finishName, normalFinish } from "../src/materials.ts";
import type { Finish, SceneDoc } from "../src/scene.ts";
import { type FinishAnswer, finishOrder, type OrderTalk } from "../src/talk/index.ts";
import { room } from "./room.ts";

/** A finish as the person reads it: these tests are about what was understood, not about hex codes. */
const read = (finish: Finish): object => ({
  name: finishName({ ...normalFinish(finish), joint: undefined } as Finish),
  ...(finish.up_to_z === undefined ? {} : { up_to_z: finish.up_to_z }),
});
export const set = (target: string, material: string, rest: Partial<Finish> = {}) => ({
  op: "finish.set",
  target,
  finish: read({ material, ...rest }),
});

type Read<T> = T extends { ops: unknown }
  ? Omit<T, "ops"> & { ops: { op: string; target?: string; finish?: object }[] }
  : T;
type ReadAnswer =
  | Read<Extract<FinishAnswer, { kind: "ops" }>>
  | {
      kind: "question";
      text: string;
      options: { label: string; ops: { op: string; target?: string; finish?: object }[] }[];
    }
  | Extract<FinishAnswer, { kind: "partial" }>;

export function order(
  phrase: string,
  talk: Omit<OrderTalk, "plan" | "scene"> & {
    plan?: PlanDoc;
    scene: Pick<SceneDoc, "materials">;
  },
): ReadAnswer | undefined {
  const plan = talk.plan ?? room({ finishes: talk.scene.materials });
  const answer = finishOrder(phrase, {
    ...talk,
    plan: { ...plan, finishes: talk.scene.materials },
    scene: talk.scene as SceneDoc,
  });
  const ops = (list: readonly object[]) =>
    list.map((op) => ("finish" in op ? { ...op, finish: read(op.finish as Finish) } : op)) as {
      op: string;
      target?: string;
      finish?: object;
    }[];
  if (answer?.kind === "ops") return { ...answer, ops: ops(answer.ops) };
  if (answer?.kind !== "question") return answer;
  return { ...answer, options: answer.options.map((o) => ({ ...o, ops: ops(o.ops) })) };
}
