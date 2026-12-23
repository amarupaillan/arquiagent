import type { Op } from "@arquiagent/ops-schema";
import { Luminaire as LuminaireSchema } from "@arquiagent/ops-schema";

import { hasId, retireId, takeId } from "./doc.ts";
import { fail } from "./errors.ts";
import { type Ctx, omitUndefined, parseEntity, patched } from "./shared.ts";

type Add = Extract<Op, { op: "light.add" }>;
type Patch = Extract<Op, { op: "light.set" }>["patch"];

const gone = () => fail("NOT_FOUND", "Esa luz ya no está en el plano.");

export function lightAdd({ doc }: Ctx, add: Add): void {
  const { op, ...light } = add;
  void op;
  const lights = doc.lights ?? {};
  const id = light.id ?? takeId(doc, "l", lights);
  if (hasId(lights, id)) throw fail("ID_EXISTS", `Ya existe una luz con id "${id}".`);
  const made = parseEntity(LuminaireSchema, omitUndefined({ ...light, id }), "luz");
  doc.lights = { ...lights, [id]: made };
}

export function lightSet({ doc }: Ctx, id: string, patch: Patch): void {
  const light = doc.lights && hasId(doc.lights, id) ? doc.lights[id] : undefined;
  if (!doc.lights || !light) throw gone();
  doc.lights[id] = parseEntity(LuminaireSchema, patched(light, patch), "luz");
}

/** Sin la última, la colección se va: el plano queda igual que antes de poner la primera. */
export function lightDelete({ doc }: Ctx, id: string): void {
  if (!doc.lights || !hasId(doc.lights, id)) throw gone();
  delete doc.lights[id];
  if (Object.keys(doc.lights).length === 0) delete doc.lights;
  retireId(doc, "l", id);
}
