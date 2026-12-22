import { z } from "zod";

import { Command } from "./commands.ts";
import { Correction } from "./corrections.ts";
import { PlanDoc } from "./plan.ts";

const toJson = (schema: z.ZodType, title: string): Record<string, unknown> => ({
  ...(z.toJSONSchema(schema, {
    target: "draft-2020-12",
    unrepresentable: "throw",
    reused: "inline",
  }) as Record<string, unknown>),
  title,
});

export const SCHEMAS = {
  "plan.schema.json": () => toJson(PlanDoc, "PlanDoc"),
  "command.schema.json": () => toJson(Command, "Command"),
  "correction.schema.json": () => toJson(Correction, "Correction"),
} as const;
