import { describe, expect, it } from "vitest";

import { signedBackgroundUrl, type SignedUrlBucket } from "../lib/projects/background-url";
import type { BackgroundSettings } from "../lib/projects/settings";
import { SIGNED_READ_SECONDS } from "../lib/projects/storage-paths";

const ORG = "11111111-1111-4111-8111-111111111111";
const PROJECT = "22222222-2222-4222-8222-222222222222";
const project = { id: PROJECT, org_id: ORG };

const background: BackgroundSettings = {
  type: "image",
  path: `${ORG}/${PROJECT}/background-abc-planta.png`,
  name: "planta.png",
  width: 600,
  height: 400,
  unit: "px",
};

/** Bucket falso: registra cada firma pedida y responde lo que se le indique. */
function fakeBucket(response: Awaited<ReturnType<SignedUrlBucket["createSignedUrl"]>>) {
  const calls: Array<{ path: string; expiresIn: number }> = [];
  const bucket: SignedUrlBucket = {
    async createSignedUrl(path, expiresIn) {
      calls.push({ path, expiresIn });
      return response;
    },
  };
  return { bucket, calls };
}

describe("SIGNED_READ_SECONDS", () => {
  it("es 15 minutos (D35)", () => {
    expect(SIGNED_READ_SECONDS).toBe(15 * 60);
  });
});

describe("signedBackgroundUrl (D35: archivos solo por URL firmada)", () => {
  it("firma la ruta del fondo por 15 minutos y devuelve la URL", async () => {
    const { bucket, calls } = fakeBucket({
      data: { signedUrl: "https://storage.example/sign/x?token=t" },
      error: null,
    });
    const result = await signedBackgroundUrl(bucket, project, background);
    expect(result).toEqual({ url: "https://storage.example/sign/x?token=t" });
    expect(calls).toEqual([{ path: background.path, expiresIn: 900 }]);
  });

  it("no firma una ruta de otro proyecto", async () => {
    const { bucket, calls } = fakeBucket({ data: { signedUrl: "https://x" }, error: null });
    const otherProject = {
      ...background,
      path: `${ORG}/33333333-3333-4333-8333-333333333333/a.png`,
    };
    const result = await signedBackgroundUrl(bucket, project, otherProject);
    expect(result.url).toBeUndefined();
    expect(result.error).toBeDefined();
    expect(calls).toEqual([]);
  });

  it("sin fondo no firma nada", async () => {
    const { bucket, calls } = fakeBucket({ data: { signedUrl: "https://x" }, error: null });
    const result = await signedBackgroundUrl(bucket, project, undefined);
    expect(result).toEqual({ error: "El proyecto no tiene fondo cargado." });
    expect(calls).toEqual([]);
  });

  it("si Storage niega la firma (RLS), devuelve un error y ninguna URL", async () => {
    const { bucket } = fakeBucket({ data: null, error: new Error("Object not found") });
    const result = await signedBackgroundUrl(bucket, project, background);
    expect(result.url).toBeUndefined();
    expect(result.error).toBe("No pudimos cargar el fondo. Recargue la página.");
  });
});
