declare module "occt-import-js" {
  type Rgb = [number, number, number];
  interface Mesh {
    name: string;
    color?: Rgb;
    attributes: { position: { array: number[] }; normal?: { array: number[] } };
    index: { array: number[] };
    brep_faces?: Array<{ first: number; last: number; color: Rgb | null }>;
  }
  interface Engine {
    ReadStepFile(
      content: Uint8Array,
      params: Record<string, string | number> | null,
    ): { success: boolean; meshes: Mesh[] };
  }
  export default function occt(options?: Record<string, unknown>): Promise<Engine>;
}
