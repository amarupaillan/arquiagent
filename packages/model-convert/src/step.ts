import occt from "occt-import-js";

import type { Part } from "./glb.ts";
import { Refused } from "./glb.ts";

export type Corner = readonly [number, number, number];
export type Take = (color: Part["color"] | undefined, position: Corner[], normal: Corner[]) => void;

/** STEP and IGES say their units, and OpenCASCADE turns them into metres. It runs in WebAssembly. */
export async function readStep(
  bytes: Uint8Array,
  format: "step" | "iges",
  take: Take,
): Promise<void> {
  // The program prints its progress; what goes to stdout here is the answer.
  const engine = await occt({ print: () => undefined, printErr: () => undefined });
  const open = format === "step" ? engine.ReadStepFile : engine.ReadIgesFile;
  const read = open(bytes, {
    linearUnit: "meter",
    // A curve strays at most this much of the size of the piece: under 1 mm in an oven.
    linearDeflectionType: "bounding_box_ratio",
    linearDeflection: 0.001,
    angularDeflection: 0.35,
  });
  if (!read.success) throw new Refused("damaged");
  for (const mesh of read.meshes) {
    const position = mesh.attributes.position.array;
    const normal = mesh.attributes.normal?.array;
    const at = (list: readonly number[], i: number): Corner => [
      list[i * 3] ?? NaN,
      list[i * 3 + 1] ?? NaN,
      list[i * 3 + 2] ?? NaN,
    ];
    const colors = new Map<number, Part["color"]>();
    for (const { first, last, color } of mesh.brep_faces ?? []) {
      if (color) for (let t = first; t <= last; t += 1) colors.set(t, color);
    }
    const index = mesh.index.array;
    for (let t = 0; t * 3 + 2 < index.length; t += 1) {
      const corners = [0, 1, 2].map((k) => index[t * 3 + k] ?? -1);
      take(
        colors.get(t) ?? mesh.color,
        corners.map((i) => at(position, i)),
        normal ? corners.map((i) => at(normal, i)) : [],
      );
    }
  }
}
