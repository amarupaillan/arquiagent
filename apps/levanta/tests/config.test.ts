import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readConfig } from "../src/logic/config.ts";
import { inParts, PART } from "../src/logic/secret-parts.ts";

const url = "https://ejemplo.supabase.co";
const key = "sb_publishable_abc123";

describe("uploading is off until somebody turns it on (AC-D5)", () => {
  it("off without anything, and with anything that is not exactly «on»", () => {
    expect(readConfig({})).toEqual({ uploads: false });
    for (const uploads of ["", "off", "true", "1", "ON", "false"]) {
      expect(readConfig({ uploads, url, key })).toEqual({ uploads: false });
    }
  });
  it("on with an address and a public key", () => {
    expect(readConfig({ uploads: "on", url, key })).toEqual({ uploads: { url, key } });
  });
  it("off when something is missing or the address is not safe", () => {
    expect(readConfig({ uploads: "on", url })).toEqual({ uploads: false });
    expect(readConfig({ uploads: "on", key })).toEqual({ uploads: false });
    expect(readConfig({ uploads: "on", url: "http://ejemplo.cl", key })).toEqual({
      uploads: false,
    });
  });
});

describe("no secret key fits in the app (AC-D10)", () => {
  it("refuses a secret one, old or new", () => {
    for (const secret of [
      "sb_secret_abc123",
      "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.x",
    ]) {
      expect(readConfig({ uploads: "on", url, key: secret })).toEqual({ uploads: false });
    }
  });

  it("the code only reads the three public variables", () => {
    const src = new URL("../src/", import.meta.url);
    const code = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((name) => /\.tsx?$/.test(name))
      .map((name) => readFileSync(new URL(name, src), "utf8"))
      .join("\n");
    const used = new Set([...code.matchAll(/process\.env\.(\w+)/g)].map(([, name]) => name));
    expect([...used].sort()).toEqual([
      "EXPO_PUBLIC_LEVANTA_UPLOADS",
      "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "EXPO_PUBLIC_SUPABASE_URL",
    ]);
  });
});

describe("the session in the phone's safe store", () => {
  function safe() {
    const kept = new Map<string, string>();
    return {
      kept,
      storage: inParts({
        get: async (name) => kept.get(name) ?? null,
        set: async (name, value) => void kept.set(name, value),
        remove: async (name) => void kept.delete(name),
      }),
    };
  }
  const session = (size: number) => JSON.stringify({ name: "Ñuñoa", token: "x".repeat(size) });

  it("fits in small parts and comes back the same", async () => {
    const { kept, storage } = safe();
    await storage.setItem("s", session(5_000));
    expect(
      Math.max(...[...kept.values()].map((part) => new TextEncoder().encode(part).length)),
    ).toBeLessThanOrEqual(PART);
    expect(JSON.parse((await storage.getItem("s")) ?? "")).toEqual(JSON.parse(session(5_000)));
  });
  it("a shorter one leaves nothing of the longer", async () => {
    const { kept, storage } = safe();
    await storage.setItem("s", session(5_000));
    await storage.setItem("s", session(1));
    expect(kept.size).toBe(2);
    await storage.removeItem("s");
    expect(kept.size).toBe(0);
    expect(await storage.getItem("s")).toBeNull();
  });
  it("half a session is no session", async () => {
    const { kept, storage } = safe();
    await storage.setItem("s", session(5_000));
    kept.delete("s.1");
    expect(await storage.getItem("s")).toBeNull();
  });
});
