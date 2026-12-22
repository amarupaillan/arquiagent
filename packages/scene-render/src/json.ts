import { checkScene } from "./pack.ts";
import type { RenderMaterial, RenderScene, RenderTexture } from "./types.ts";

type Loose = Record<string, unknown>;

const record = (name: string, v: unknown): Loose => {
  if (typeof v !== "object" || v === null || Array.isArray(v))
    throw new TypeError(`scene: ${name} is missing or is not an object`);
  return v as Loose;
};
const list = (name: string, v: unknown): unknown[] => {
  if (!Array.isArray(v)) throw new TypeError(`scene: ${name} is missing or is not a list`);
  return v;
};
const bytes = (name: string, v: unknown): Uint8Array =>
  typeof v === "string"
    ? new Uint8Array(Buffer.from(v, "base64"))
    : Uint8Array.from(list(name, v) as number[]);

/** A scene written as JSON: numbers in lists, texture bytes as base64 (or lists). */
export function sceneFromJson(text: string): RenderScene {
  const raw = record("the file", JSON.parse(text));
  const t = record("triangles", raw["triangles"]);
  const triangles = {
    positions: Float32Array.from(list("triangles.positions", t["positions"]) as number[]),
    material: Uint32Array.from(list("triangles.material", t["material"]) as number[]),
    ...(t["uvs"] ? { uvs: Float32Array.from(list("triangles.uvs", t["uvs"]) as number[]) } : {}),
  };
  const materials = list("materials", raw["materials"]).map((m, i) => {
    const { texture, ...rest } = record(`materials[${i}]`, m);
    if (!texture) return rest as unknown as RenderMaterial;
    const x = record(`materials[${i}].texture`, texture);
    const read = {
      ...x,
      rgba: bytes("texture.rgba", x["rgba"]),
      ...(x["roughness"] ? { roughness: bytes("texture.roughness", x["roughness"]) } : {}),
      ...(x["normal"] ? { normal: bytes("texture.normal", x["normal"]) } : {}),
    } as unknown as RenderTexture;
    return { ...rest, texture: read } as unknown as RenderMaterial;
  });
  list("lights", raw["lights"]);
  record("camera", raw["camera"]);
  const scene = { ...raw, triangles, materials } as unknown as RenderScene;
  checkScene(scene);
  return scene;
}
