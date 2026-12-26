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
  let triangles = 0;
  api.StreamAllMeshes(model, (mesh) => {
    for (let i = 0; i < mesh.geometries.size(); i += 1) {
      const id = mesh.geometries.get(i).geometryExpressID;
      triangles += api.GetGeometry(model, id).GetIndexDataSize() / 3;
    }
  });
  console.log(JSON.stringify({ count, triangles }));
} else {
  throw new Error("uso: ifc-cli.ts job | read <archivo>");
}
