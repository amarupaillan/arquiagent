/**
 * Contact sheet of the parametric equipment, to look at it.
 *
 *   node scripts/equipment-sheet.ts <out-dir> [kind…]
 *
 * It writes one Sculta script per sheet and renders it with the Sculta that is already on this
 * computer (SCULTA_BIN, or the cargo checkout). Sculta is GPL-3.0: it only runs as a separate
 * process and nothing here imports it.
 */
import type { Equipment } from "@arquiagent/ops-schema";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { classifyEquipment, defaultSize, equipmentSolids } from "../src/equipment.ts";
import type { SimpleShape, Solid } from "../src/types.ts";

const SCULTA =
  process.env["SCULTA_BIN"] ??
  join(homedir(), ".cargo/git/checkouts/sculta-2da862bdadb2fd05/739a894/bin/sculta.mjs");

/** Label, width, depth, and what differs from the usual piece. */
const PIECES: readonly (readonly [string, number, number, Partial<Equipment>?])[] = [
  ["cocina 6 quemadores", 1200, 800],
  ["cocina 4 platos", 800, 800],
  ["anafe 2 platos", 400, 700, { height: 300 }],
  ["campana mural", 1500, 1000],
  ["lavafondos 2 tazas", 1400, 700],
  ["lavafondos 1 taza", 1400, 700],
  ["lavamanos", 450, 400],
  ["refrigerador 2 puertas", 1400, 800],
  ["refrigerador 4 puertas vidrio", 1400, 800],
  ["congelador", 700, 800],
  ["congelador horizontal", 1300, 700],
  ["mesón de trabajo", 1600, 700],
  ["mesa refrigerada", 1800, 700],
  ["horno combi", 900, 800],
  ["horno convección", 900, 900],
  ["freidora", 400, 800],
  ["freidora 2 canastillos", 800, 800],
  ["plancha", 800, 800],
  ["parrilla", 800, 800],
  ["lavavajillas de capota", 700, 800],
  ["lavavajillas bajo mesón", 600, 600, { height: 850 }],
  ["repisa mural", 1200, 350],
  ["estantería", 1200, 500],
  ["vitrina", 1300, 750],
  ["máquina de hielo", 760, 800],
  ["amasadora", 600, 900],
  ["salamandra", 800, 450],
  ["baño maría", 1200, 700],
  ["carro bandejero", 500, 650],
  ["basurero", 500, 500],
  ["caja", 700, 700],
  ["campana central", 1800, 1400, { mount: "ceiling" }],
  ["campana mural", 1500, 1000, { rotation: 30 }],
  ["refrigerador 1 puerta", 700, 800, { rotation: -30 }],
  ["cocina 10 quemadores", 2000, 900],
  ["freidora", 200, 400, { height: 350 }],
  // Changed part by part.
  [
    "estantería",
    1400,
    600,
    {
      component: {
        parts: {
          shelf: { count: 4 },
          shelf_1: { surface: { kind: "grid" } },
          shelf_3: { surface: { kind: "perforated", pitch: 60 } },
          shelf_4: { surface: { kind: "hooks" } },
        },
      },
    },
  ],
  [
    "mesón de trabajo",
    1600,
    700,
    {
      component: {
        parts: {
          splashback: { count: 1, size: { h: 300 } },
          shelf: { count: 2 },
          shelf_2: { surface: { kind: "bars", pitch: 50 } },
          divider: {
            shape: {
              kind: "tube",
              x: { at: "start", gap: 100, size: 20 },
              y: { at: "start", gap: 60, size: 20 },
              z: { at: "after", size: 400 },
              repeat: { along: "x", count: 4 },
            },
          },
        },
      },
    },
  ],
  [
    "refrigerador 2 puertas",
    1400,
    800,
    {
      component: {
        parts: {
          door_1: { surface: { kind: "grid", pitch: 60, bar: 8 } },
          window: {
            shape: {
              kind: "box",
              x: { at: "end", gap: 150, size: 400 },
              y: { at: "end", size: 20 },
              z: { at: "start", gap: 700, size: 700 },
            },
          },
        },
      },
    },
  ],
  [
    "campana mural",
    1500,
    1000,
    { component: { parts: { filter: { count: 4, surface: { kind: "bars", pitch: 40 } } } } },
  ],
  ["lavafondos 1 taza", 1400, 700, { component: { parts: { bowl: { count: 2 } } } }],
  [
    "estantería",
    1400,
    600,
    {
      component: {
        parts: {
          shelf: { count: 3, surface: { kind: "rails", bar: 4 } },
          shelf_1: { surface: { kind: "frame" } },
        },
      },
    },
  ],
];

const COLORS: Readonly<Record<string, string>> = {
  steel: "color=(0.74,0.76,0.78), metallic=0.3, roughness=0.45",
  steel_dark: "color=(0.36,0.38,0.41), metallic=0.3, roughness=0.5",
  glass: "color=(0.42,0.62,0.72), roughness=0.1, alpha=0.4",
  rubber: "color=(0.08,0.08,0.09), roughness=0.8",
  burner: "color=(0.78,0.36,0.14), roughness=0.7",
  white_appliance: "color=(0.95,0.95,0.94), roughness=0.4",
  counter: "color=(0.86,0.86,0.83), roughness=0.4",
  unknown: "color=(0.85,0.6,0.3), roughness=0.8",
};

const num = (value: number): string => (Math.abs(value) < 1e-6 ? "0" : value.toFixed(4));

/** One solid as Sculta text. Sculta's axes are (x, -y, z). */
const toSculta = ({ shape }: Solid): string =>
  shape.kind === "group" ? `union([${shape.shapes.map(simple).join(", ")}])` : simple(shape);

function simple(shape: SimpleShape): string {
  if (shape.kind === "prism") {
    const points = shape.footprint.map((p) => `(${num(p.x)},${num(-p.y)})`).join(", ");
    return `extrude2d([${points}], ${num(shape.z0)}, ${num(shape.z1)})`;
  }
  if (shape.kind === "extrusion") {
    const { from, to, section } = shape;
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const dir = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
    const points = section.map((p) => `(${num(-p.s)},${num(p.z)})`).join(", ");
    // Section in xy, dragged up; then stood so that it runs along x with its front (+s) to -y.
    const turn = (-Math.atan2(dir.y, dir.x) * 180) / Math.PI;
    return (
      `extrude2d([${points}], 0, ${num(length)}) | rot(90, 0, 0) | rot(0, 0, 90)` +
      ` | rot(0, 0, ${num(turn)}) | move(${num(from.x)}, ${num(-from.y)}, ${num(from.z)})`
    );
  }
  const { from, to, r0, r1 } = shape;
  const v = { x: to.x - from.x, y: -(to.y - from.y), z: to.z - from.z };
  const length = Math.hypot(v.x, v.y, v.z);
  const tilt = (Math.acos(v.z / length) * 180) / Math.PI;
  const turn = (Math.atan2(v.y, v.x) * 180) / Math.PI;
  return (
    `revolve([(0,0), (${num(r0)},0), (${num(r1)},${num(length)}), (0,${num(length)})], segs=24)` +
    ` | rot(0, ${num(tilt)}, 0) | rot(0, 0, ${num(turn)})` +
    ` | move(${num(from.x)}, ${num(-from.y)}, ${num(from.z)})`
  );
}

function render(out: string, name: string, solids: readonly Solid[], view: string): void {
  const text = solids
    .map((s) => {
      const id = s.id.replace(/[^a-z0-9]+/gi, "_");
      return `${id} = ${toSculta(s)} | mat("${s.look}", ${COLORS[s.look] ?? COLORS["unknown"]})`;
    })
    .join("\n");
  const script = join(out, `${name}.sculta`);
  const png = join(out, `${name}-${view}.png`);
  writeFileSync(script, `${text}\n`);
  const flags = ["--scene", "--unit", "mm", "--pivot", "origin", "--json", "--size", "1400"];
  const files = ["--out", join(out, `${name}.glb`), "--render", png, "--view", view, script];
  execFileSync(process.execPath, [SCULTA, "eval", ...flags, ...files], {
    stdio: ["ignore", "ignore", "inherit"],
  });
  console.log(png);
}

const [dir, ...only] = process.argv.slice(2);
if (dir === undefined) throw new Error("Usage: node scripts/equipment-sheet.ts <out-dir> [kind…]");
const out = resolve(dir);
mkdirSync(out, { recursive: true });

const kindOf = (label: string) => classifyEquipment({ label });
const chosen = PIECES.filter(([label]) => only.length === 0 || only.includes(kindOf(label)));
const PER_SHEET = 6;
for (let sheet = 0; sheet * PER_SHEET < chosen.length; sheet++) {
  const pieces = chosen.slice(sheet * PER_SHEET, (sheet + 1) * PER_SHEET);
  const solids = pieces.flatMap(([label, w, d, over], i) => {
    const usual = defaultSize(kindOf(label));
    const eq: Equipment = {
      id: `p${i}`,
      label,
      footprint: { w, d },
      // Seen from the front right: the second row stands behind the first one.
      position: { x: (i % 3) * 2300, y: -Math.floor(i / 3) * 3200 },
      rotation: 0,
      provisional: true,
      // Wall pieces come down here, so that the sheet is not mostly air.
      base_z: Math.min(usual.base_z, 600),
      ...over,
    };
    return equipmentSolids(eq).solids;
  });
  console.log(`sheet ${sheet + 1}: ${pieces.map(([label]) => label).join(" | ")}`);
  render(out, `sheet-${sheet + 1}`, solids, "iso");
}
