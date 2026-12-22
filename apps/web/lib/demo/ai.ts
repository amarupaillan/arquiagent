import type { Op } from "@arquiagent/ops-schema";

import type { SketchAiConfig } from "../plans/ai.ts";
import { fakeAi } from "./flag.ts";
import type { SketchReply } from "../sketch/reply.ts";

/**
 * Lector de mentira de la demostración (salvo con `ARQUIAGENT_DEMO_AI=real`): responde siempre lo mismo a lo mismo, sin red ni
 * costo. Lee el pedido que recibiría la IA de verdad. null: se usa el proveedor del entorno.
 */
export function demoReader(
  env: Readonly<Record<string, string | undefined>> = process.env,
): SketchAiConfig | null {
  if (!fakeAi(env)) return null;
  const delay = Number(env.ARQUIAGENT_DEMO_DELAY_MS ?? 1200);
  return {
    model: "demo",
    effort: "low",
    ai: {
      async generateObject({ prompt }) {
        await new Promise((done) => setTimeout(done, delay));
        return { output: cannedReply(prompt), model: "demo" };
      },
    },
  };
}

interface SeenWall {
  id: string;
  a: [number, number];
  b: [number, number];
}
/** Lo que el pedido cuenta del plano (`describePlan` en lib/sketch/prompt.ts). */
interface SeenPlan {
  walls: SeenWall[];
  openings: Array<{ id: string; wall_id: string; type: string; offset: number; width: number }>;
  equipment: Array<{ id: string }>;
}

export function cannedReply(prompt: string): SketchReply {
  const said = /El arquitecto dice ahora: «([^»]*)»/.exec(prompt)?.[1] ?? "";
  const plan = /^Plano actual:\n(.*)$/m.exec(prompt)?.[1];
  if (plan === undefined) return KITCHEN;
  return correction(said.toLowerCase(), JSON.parse(plan) as SeenPlan);
}

const reply = (understood: string, over: Partial<SketchReply> = {}): SketchReply => ({
  understood,
  ops: [],
  measurements: [],
  assumptions: [],
  questions: [],
  lessons: [],
  ...over,
});

const wall = (id: string, a: [number, number], b: [number, number]): Op => ({
  op: "wall.add",
  id,
  a: { x: a[0], y: a[1] },
  b: { x: b[0], y: b[1] },
  thickness: 150,
  kind: "existing",
});

const KITCHEN = reply("Es una cocina de 5,20 por 3,80 m con una puerta abajo y un mesón arriba.", {
  ops: [
    wall("w1", [-75, -75], [5275, -75]),
    wall("w2", [5275, -75], [5275, 3875]),
    wall("w3", [-75, 3875], [5275, 3875]),
    wall("w4", [-75, -75], [-75, 3875]),
    {
      op: "opening.add",
      id: "p1",
      wall_id: "w3",
      offset: 675,
      width: 900,
      type: "door",
      swing: "right",
      hinge: "start",
    },
    {
      op: "equipment.place",
      id: "e1",
      label: "mesón",
      position: { x: 1300, y: 350 },
      rotation: 0,
      footprint: { w: 2600, d: 700 },
    },
    { op: "note.add", id: "n1", text: "Cocina", position: { x: 2600, y: 2000 } },
  ],
  measurements: [
    {
      text: "5,20",
      mm: 5200,
      what: "ancho de la cocina",
      sure: true,
      fits: true,
      target: { kind: "room_side", wall_id: "w1" },
    },
    {
      text: "3,80",
      mm: 3800,
      what: "fondo de la cocina",
      sure: true,
      fits: true,
      target: { kind: "room_side", wall_id: "w4" },
    },
  ],
  assumptions: ["Puse los muros de 15 cm."],
  questions: [
    { text: "¿La puerta abre hacia adentro o hacia afuera?", options: ["Adentro", "Afuera"] },
  ],
});

function correction(said: string, plan: SeenPlan): SketchReply {
  // Una respuesta llega con su pregunta delante: vale lo que viene después.
  const chosen = said.slice(said.lastIndexOf("?") + 1);
  const door = plan.openings.find((opening) => opening.type === "door");
  if (door && /adentro|afuera/.test(chosen)) {
    const inside = chosen.includes("adentro");
    return reply(`Listo: la puerta abre hacia ${inside ? "adentro" : "afuera"}.`, {
      ops: [{ op: "opening.set", id: door.id, patch: { swing: inside ? "right" : "left" } }],
    });
  }
  const side = /derecha|izquierda/.exec(chosen)?.[0];
  if (door && side) return moveDoor(said, side, door, plan);
  if (door && said.includes("puerta")) {
    return reply("Puedo correr la puerta, pero me falta un dato.", {
      questions: [
        {
          text: `¿Hacia qué lado corro la puerta ${distance(said) / 10} cm?`,
          options: ["A la derecha", "A la izquierda"],
        },
      ],
    });
  }
  const last = plan.equipment.at(-1);
  if (last && /sáquelo|saque|quite/.test(chosen)) {
    return reply("Listo, lo saqué.", { ops: [{ op: "equipment.remove", id: last.id }] });
  }
  if (/mes[oó]n/.test(chosen)) return addCounter(plan);
  if (said.includes("?")) return reply("Perfecto, queda así.");
  return reply(
    "Esta es una demostración: sé leer un croquis, correr o girar la puerta y agregar un mesón.",
  );
}

function moveDoor(
  said: string,
  side: string,
  door: SeenPlan["openings"][number],
  plan: SeenPlan,
): SketchReply {
  const host = plan.walls.find((item) => item.id === door.wall_id);
  if (!host) return reply("No encontré el muro de la puerta.");
  const length = Math.hypot(host.b[0] - host.a[0], host.b[1] - host.a[1]);
  const forward = (side === "derecha") === host.b[0] >= host.a[0];
  const wanted = door.offset + (forward ? 1 : -1) * distance(said);
  const offset = Math.min(Math.max(wanted, 150), length - door.width - 150);
  const moved = Math.round(Math.abs(offset - door.offset) / 10);
  return reply(`Corrí la puerta ${moved} cm a la ${side}.`, {
    ops: [{ op: "opening.set", id: door.id, patch: { offset } }],
  });
}

/** Cuánto correr, en mm: "80 cm", "0,8 m". Sin número, 50 cm. */
function distance(said: string): number {
  const found = /(\d+(?:[.,]\d+)?)\s*(cm|m)\b/.exec(said);
  if (!found) return 500;
  return Math.round(Number(found[1]?.replace(",", ".")) * (found[2] === "m" ? 1000 : 10));
}

function addCounter(plan: SeenPlan): SketchReply {
  const xs = plan.walls.flatMap((item) => [item.a[0], item.b[0]]);
  const ys = plan.walls.flatMap((item) => [item.a[1], item.b[1]]);
  const along = (values: number[], share: number): number =>
    Math.round(Math.min(...values) + share * (Math.max(...values) - Math.min(...values)));
  let n = plan.equipment.length + 1;
  while (plan.equipment.some((item) => item.id === `e${n}`)) n += 1;
  return reply("Puse un mesón de 1,40 por 0,70 m.", {
    ops: [
      {
        op: "equipment.place",
        id: `e${n}`,
        label: "mesón",
        // Más abajo del centro, donde va el nombre del recinto.
        position: { x: along(xs, 0.5), y: along(ys, 0.72) },
        rotation: 0,
        footprint: { w: 1400, d: 700 },
      },
    ],
    assumptions: ["El mesón es de 1,40 por 0,70 m."],
    questions: [{ text: "¿Lo dejo ahí?", options: ["Sí", "No, sáquelo"] }],
  });
}
