import { describe, expect, it } from "vitest";

import { planBackgroundUpload } from "../lib/projects/background-upload";
import { isPathInProject } from "../lib/projects/storage-paths";

const base = {
  orgId: "11111111-1111-4111-8111-111111111111",
  projectId: "22222222-2222-4222-8222-222222222222",
  fileName: "planta.pdf",
  mime: "application/pdf",
  size: 1024,
  token: "abc123",
};

describe("planBackgroundUpload", () => {
  it("plans a path under the project when the request is valid", () => {
    const plan = planBackgroundUpload(base);
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(isPathInProject(plan.path, base.orgId, base.projectId)).toBe(true);
      expect(plan.path.endsWith(".pdf")).toBe(true);
    }
  });

  it("refuses a disallowed type before any upload", () => {
    expect(planBackgroundUpload({ ...base, mime: "text/html" }).ok).toBe(false);
  });

  it("refuses empty and oversized files", () => {
    expect(planBackgroundUpload({ ...base, size: 0 }).ok).toBe(false);
    expect(planBackgroundUpload({ ...base, size: 100 * 1024 * 1024 + 1 }).ok).toBe(false);
  });

  it("refuses an empty token", () => {
    expect(planBackgroundUpload({ ...base, token: "---" }).ok).toBe(false);
  });
});
