import { expect, it } from "vitest";
import { PACKAGE_NAME } from "../src/index.ts";

it("has a name", () => {
  expect(PACKAGE_NAME).toBe("@arquiagent/scale-engine");
});
