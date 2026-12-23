import type { ServiceKind, ServicePoint } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import { runPolygon, SERVICES, servicePlace, serviceState } from "@arquiagent/plan-core";

import { serviceLook } from "../materials.ts";
import type { FaceName, Shape, Solid, SolidWarning, State, Vec2, Vec3 } from "../types.ts";

/**
 * Where a point is drawn on its wall while nobody says how high it goes. It is only to see it: the
 * mark comes out as assumed.
 */
const MARK_Z: Readonly<Record<ServiceKind, number>> = {
  water_cold: 500,
  water_hot: 500,
  drain: 400,
  gas: 500,
  power: 1200,
  exhaust: 2000,
};

/** Size of the marks. They are signs to find the point: they say nothing about its diameter. */
const PLATE = { half: 60, deep: 15 } as const;
const STUB = { radius: 20, long: 70 } as const;
const DISC = { radius: 60, high: 12 } as const;
const DROP = { radius: 90, long: 250 } as const;
const CHANNEL = { deep: 60, proud: 3 } as const;

export interface Around {
  /** Which ones are there in this view of the plan. */
  readonly drawn: (state: State) => boolean;
  readonly floorAt: (p: Vec2) => number;
  readonly ceilingAt: (p: Vec2) => number;
  readonly warn: (warning: SolidWarning) => void;
}

/** The marks of the services, the ones of each point under its own id. */
export function serviceSolids(plan: PlanDoc, around: Around): Omit<Solid, "hash">[] {
  const points = Object.values(plan.services ?? {}).sort((a, b) =>
    a.id.localeCompare(b.id, "en", { numeric: true }),
  );
  const high: string[] = [];
  const solids = points.flatMap((point) => {
    const state = serviceState(plan, point);
    if (!around.drawn(state)) return [];
    const { shapes, assumed } = marksOf(plan, point, around);
    if (assumed) high.push(point.id);
    return shapes.map(({ part, shape }) => ({
      id: `${point.id}/${part}`,
      entity: point.id,
      entity_type: "service" as const,
      state,
      look: serviceLook(point.service),
      assumed,
      shape,
    }));
  });
  if (high.length > 0) {
    const names = [...new Set(high.map((id) => plan.services?.[id]?.service))].flatMap((kind) =>
      kind ? [SERVICES[kind].name] : [],
    );
    around.warn({
      code: "HEIGHT_ASSUMED",
      entity_ids: high,
      message: `Falta la altura de los puntos de ${names.join(", ")} que van en un muro. Se dibujan con una supuesta.`,
    });
  }
  return solids;
}

interface Marks {
  readonly shapes: readonly { readonly part: string; readonly shape: Shape }[];
  readonly assumed: boolean;
}

function marksOf(plan: PlanDoc, point: ServicePoint, { floorAt, ceilingAt }: Around): Marks {
  const place = servicePlace(plan, point);
  if (place === undefined) return { shapes: [], assumed: false };
  const { at, to, normal } = place;
  if (normal !== undefined && point.host.on === "wall") {
    const inside = { x: at.x + normal.x * 20, y: at.y + normal.y * 20 };
    const z = floorAt(inside) + (point.host.z ?? MARK_Z[point.service]);
    const along = { x: -normal.y, y: normal.x };
    const corner = (s: number, k: number): Vec2 => ({
      x: at.x + along.x * s + normal.x * k,
      y: at.y + along.y * s + normal.y * k,
    });
    const tip = (k: number): Vec3 => ({ ...corner(0, k), z });
    const { half, deep } = PLATE;
    return {
      shapes: [
        {
          part: "plate",
          shape: prism(
            [corner(-half, 0), corner(half, 0), corner(half, deep), corner(-half, deep)],
            z - half,
            z + half,
          ),
        },
        {
          part: "stub",
          shape: {
            kind: "tube",
            from: tip(deep),
            to: tip(deep + STUB.long),
            r0: STUB.radius,
            r1: STUB.radius,
          },
        },
      ],
      assumed: point.host.z === undefined,
    };
  }
  if (to !== undefined && point.run !== undefined) {
    const z = Math.min(floorAt(at), floorAt(to));
    const shape = prism(runPolygon(at, to, point.run.width), z - CHANNEL.deep, z + CHANNEL.proud);
    return { shapes: [{ part: "channel", shape }], assumed: false };
  }
  const { x, y } = at;
  if (point.host.on === "ceiling") {
    const top = ceilingAt(at);
    const [from, end] = [
      { x, y, z: top - DROP.long },
      { x, y, z: top },
    ];
    const shape = { kind: "tube", from, to: end, r0: DROP.radius, r1: DROP.radius } as const;
    return { shapes: [{ part: "drop", shape }], assumed: false };
  }
  const z = floorAt(at);
  const from = { x, y, z };
  const end = { x, y, z: z + DISC.high };
  const shape = { kind: "tube", from, to: end, r0: DISC.radius, r1: DISC.radius } as const;
  return { shapes: [{ part: "disc", shape }], assumed: false };
}

const prism = (footprint: Vec2[], z0: number, z1: number): Shape => ({
  kind: "prism",
  footprint,
  edge_faces: footprint.map((): FaceName => "side"),
  z0,
  z1,
});
