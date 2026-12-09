import { describe, expect, it } from "vitest";

import { modelOutputJsonSchema } from "../../lib/interpret/model-output";

describe("JSON Schema de la salida del modelo", () => {
  it("es un objeto con ops, confidence, question y reading, sin $schema", () => {
    const schema = modelOutputJsonSchema() as {
      type?: string;
      properties?: Record<string, unknown>;
      $schema?: string;
      required?: string[];
    };
    expect(schema.$schema).toBeUndefined();
    expect(schema.type).toBe("object");
    expect(Object.keys(schema.properties ?? {})).toEqual(
      expect.arrayContaining(["ops", "confidence", "question", "reading"]),
    );
    expect(schema.required).toEqual(expect.arrayContaining(["ops", "confidence"]));
  });
});
