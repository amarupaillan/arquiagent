import { expect, it } from "vitest";

import { PACKAGE_NAME } from "../src/index.ts";

it("exposes its package name", () => {
  expect(PACKAGE_NAME).toBe("@arquiagent/ai-adapter");
});
