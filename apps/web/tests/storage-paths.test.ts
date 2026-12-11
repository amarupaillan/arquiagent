import { describe, expect, it } from "vitest";

import {
  backgroundObjectPath,
  extensionForMime,
  isSafeObjectPath,
  sanitizeFileName,
} from "../lib/projects/storage-paths";

const ORG = "11111111-1111-4111-8111-111111111111";
const PROJECT = "22222222-2222-4222-8222-222222222222";

describe("backgroundObjectPath", () => {
  it("builds <org>/<project>/<file> inside the sources bucket layout", () => {
    const path = backgroundObjectPath({
      orgId: ORG,
      projectId: PROJECT,
      fileName: "Planta Final.PDF",
      mime: "application/pdf",
      token: "abc123",
    });
    expect(path).toBe(`${ORG}/${PROJECT}/background-abc123-planta-final.pdf`);
    expect(isSafeObjectPath(path)).toBe(true);
  });

  it("does not trust the client file name extension", () => {
    const path = backgroundObjectPath({
      orgId: ORG,
      projectId: PROJECT,
      fileName: "plano.exe",
      mime: "image/png",
      token: "t1",
    });
    expect(path.endsWith(".png")).toBe(true);
  });

  it("rejects mime types that are not allowed", () => {
    expect(() =>
      backgroundObjectPath({
        orgId: ORG,
        projectId: PROJECT,
        fileName: "x.svg",
        mime: "image/svg+xml",
        token: "t1",
      }),
    ).toThrow();
  });
});

describe("sanitizeFileName", () => {
  it("drops path segments and dangerous characters", () => {
    expect(sanitizeFileName("../../etc/passwd")).not.toContain("/");
    expect(sanitizeFileName("../../etc/passwd")).not.toContain("..");
  });

  it("returns a non-empty name even for hostile input", () => {
    expect(sanitizeFileName("...")).toBe("archivo");
    expect(sanitizeFileName("")).toBe("archivo");
  });
});

describe("isSafeObjectPath", () => {
  it.each([
    ["", false],
    ["/abs/path.png", false],
    ["org//file.png", false],
    ["org/../file.png", false],
    ["org/./file.png", false],
    ["org/dir/", false],
    ["org/file name with spaces.png", false],
    [`${ORG}/${PROJECT}/background-1.png`, true],
  ])("isSafeObjectPath(%j) === %s", (value, expected) => {
    expect(isSafeObjectPath(value)).toBe(expected);
  });
});

describe("extensionForMime", () => {
  it("maps only the allowed background types", () => {
    expect(extensionForMime("image/png")).toBe("png");
    expect(extensionForMime("image/jpeg")).toBe("jpg");
    expect(extensionForMime("image/webp")).toBe("webp");
    expect(extensionForMime("application/pdf")).toBe("pdf");
    expect(extensionForMime("text/html")).toBeNull();
  });
});
