/**
 * The two ends of the IFC chain that live in TypeScript, for the end-to-end test of `cad-worker`:
 *
 *   job          stdin `{ops}` (what the plan importer answers) → stdout the input of `ifc_export`
 *   read <file>  reads an IFC with web-ifc, a reader that is not the one that wrote it
 */
import { apply, emptyDoc } from "@arquiagent/plan-core";
import { readFileSync } from "node:fs";
import * as WebIFC from "web-ifc";

import { ifcJob } from "../src/ifc.ts";

const [command, path] = process.argv.slice(2);

if (command === "job") {
  const { ops } = JSON.parse(readFileSync(0, "utf8"));
  const built = apply(emptyDoc(), ops);
  if (!built.ok) throw new Error(built.error.message);
  const title = { company: "PRUEBA", name: "Prueba", version: 1 };
  console.log(JSON.stringify(ifcJob(built.value as never, "prueba", title)));
} else if (command === "read" && path) {
  const api = new WebIFC.IfcAPI();
  await api.Init();
  api.SetLogLevel(WebIFC.LogLevel.LOG_LEVEL_OFF);
  const model = api.OpenModel(new Uint8Array(readFileSync(path)));
  const count: Record<string, number> = {};
  for (const [name, type] of Object.entries({
    IfcWall: WebIFC.IFCWALL,
    IfcOpeningElement: WebIFC.IFCOPENINGELEMENT,
    IfcDoor: WebIFC.IFCDOOR,
    IfcWindow: WebIFC.IFCWINDOW,
    IfcSlab: WebIFC.IFCSLAB,
    IfcCovering: WebIFC.IFCCOVERING,
    IfcSpace: WebIFC.IFCSPACE,
    IfcColumn: WebIFC.IFCCOLUMN,
    IfcFurniture: WebIFC.IFCFURNITURE,
    IfcBuildingElementProxy: WebIFC.IFCBUILDINGELEMENTPROXY,
  })) {
    count[name] = api.GetLineIDsWithType(model, type).size();
  }
  // Volume of every piece as web-ifc builds it (m³): holes already taken out of the walls.
  let triangles = 0;
  const volumes: Record<string, number> = {};
  api.StreamAllMeshes(model, (mesh) => {
    const name = api.GetLine(model, mesh.expressID).GlobalId.value;
    for (let i = 0; i < mesh.geometries.size(); i += 1) {
      const placed = mesh.geometries.get(i);
      const geometry = api.GetGeometry(model, placed.geometryExpressID);
      const points = api.GetVertexArray(
        geometry.GetVertexData(),
        geometry.GetVertexDataSize(),
      ) as Float32Array;
      const indices = api.GetIndexArray(
        geometry.GetIndexData(),
        geometry.GetIndexDataSize(),
      ) as Uint32Array;
      const m = placed.flatTransformation;
      // Six floats per vertex: position and normal.
      const at = (v: number): number[] => {
        const [x, y, z] = [points[v * 6] ?? 0, points[v * 6 + 1] ?? 0, points[v * 6 + 2] ?? 0];
        return [0, 1, 2].map(
          (row) =>
            (m[row] ?? 0) * x + (m[row + 4] ?? 0) * y + (m[row + 8] ?? 0) * z + (m[row + 12] ?? 0),
        );
      };
      for (let t = 0; t < indices.length; t += 3) {
        const [a, b, c] = [at(indices[t] ?? 0), at(indices[t + 1] ?? 0), at(indices[t + 2] ?? 0)];
        const [ax = 0, ay = 0, az = 0] = a;
        const [bx = 0, by = 0, bz = 0] = b;
        const [cx = 0, cy = 0, cz = 0] = c;
        const six = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
        volumes[name] = (volumes[name] ?? 0) + six / 6;
      }
      triangles += indices.length / 3;
    }
  });
  console.log(JSON.stringify({ count, triangles, volumes }));
} else {
  throw new Error("uso: ifc-cli.ts job | read <archivo>");
}
