import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { photoStore } from "../src/logic/bucket.ts";

const token = (payload: object) =>
  ["{}", JSON.stringify(payload), "x"]
    .map((part) => Buffer.from(part).toString("base64url"))
    .join(".");
const expires_at = Math.floor(Date.now() / 1000) + 3600;
const session = JSON.stringify({
  access_token: token({ sub: "u", exp: expires_at }),
  refresh_token: "r",
  token_type: "bearer",
  expires_in: 3600,
  expires_at,
  user: { id: "u" },
});

/** The real client against a made-up server: nothing leaves this computer. */
function server(answer: () => Response, stored: string | null = session) {
  const requests: Request[] = [];
  const client = createClient("https://ejemplo.invalid", "sb_publishable_prueba", {
    auth: {
      storageKey: "s",
      autoRefreshToken: false,
      storage: { getItem: async () => stored, setItem: async () => {}, removeItem: async () => {} },
    },
    global: {
      fetch: async (input, init) => {
        requests.push(new Request(input, init));
        return answer();
      },
    },
  });
  return { requests, store: photoStore(client) };
}
const failure =
  (statusCode: string, message: string, status = 400) =>
  () =>
    Response.json({ statusCode, error: message, message }, { status });

describe("the bucket (AC-D5)", () => {
  it("uploads to `levanta` with the person's session, without overwriting", async () => {
    const { requests, store } = server(() => Response.json({ Key: "k", Id: "i" }));
    await store.putPhoto("o/r/s-1.jpg", new Uint8Array([1, 2]));
    const [request] = requests;
    expect(new URL(request?.url ?? "").pathname).toBe("/storage/v1/object/levanta/o/r/s-1.jpg");
    expect(request?.headers.get("authorization")).toBe(
      `Bearer ${(JSON.parse(session) as { access_token: string }).access_token}`,
    );
    expect(request?.headers.get("x-upsert")).toBe("false");
    expect(request?.headers.get("content-type")).toBe("image/jpeg");
  });

  it("a photo that is already there is a photo that arrived", async () => {
    const { store } = server(failure("409", "The resource already exists"));
    await expect(store.putPhoto("o/r/s-1.jpg", new Uint8Array([1]))).resolves.toBeUndefined();
  });

  it("without a session it does not even ask", async () => {
    const { requests, store } = server(() => Response.json({}), null);
    await expect(store.putPhoto("p", new Uint8Array())).rejects.toMatchObject({ kind: "session" });
    expect(requests).toEqual([]);
  });

  it.each([
    [
      "no signal",
      () => {
        throw new TypeError("Network request failed");
      },
      "network",
    ],
    ["server down", failure("503", "down", 503), "network"],
    ["session over", failure("401", "jwt expired"), "session"],
    ["not allowed", failure("403", "new row violates row-level security policy"), "refused"],
    ["too large", failure("413", "Payload too large"), "refused"],
  ] as [string, () => Response, string][])("%s", async (_, answer, kind) => {
    await expect(server(answer).store.putPhoto("p", new Uint8Array([1]))).rejects.toMatchObject({
      kind,
    });
  });
});
