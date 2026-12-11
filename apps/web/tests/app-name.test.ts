import { expect, it } from "vitest";

import { APP_NAME } from "../lib/app-name";

it("uses the Spanish product name", () => {
  expect(APP_NAME).toBe("ArquiAgent");
});
