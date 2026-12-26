import { Refused } from "./glb.ts";
import { type Corner, readStep, type Take } from "./step.ts";

/** What `cad_worker.equipment` answers: loose triangles in millimetres, and the solids as a STEP. */
interface Answer {
  readonly meshes: ReadonlyArray<{ readonly color: Corner; readonly position: string }>;
  readonly step: string | null;
}

export async function readParts(bytes: Uint8Array, take: Take): Promise<void> {
  const { meshes, step } = JSON.parse(new TextDecoder().decode(bytes)) as Answer;
  for (const { color, position } of meshes) {
    const raw = Buffer.from(position, "base64");
    if (raw.length % 36 !== 0) throw new Refused("damaged");
    const metres = (at: number): number => raw.readFloatLE(at * 4) / 1000;
    for (let t = 0; t < raw.length / 4; t += 9) {
      const corner = (k: number): Corner => [metres(t + k), metres(t + k + 1), metres(t + k + 2)];
      take(color, [corner(0), corner(3), corner(6)], []);
    }
  }
  if (step !== null) await readStep(new TextEncoder().encode(step), "step", take);
}
