import { type Command, type Hit, type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import { apply, resolveCommand } from "@arquiagent/plan-core";
import {
  applySceneOps,
  drawPattern,
  emptyScene,
  finishTalk,
  type Material,
  MATERIALS,
  type Phase,
  type Picked,
  pickedAt,
  planSolids,
  type SceneDoc,
  type SceneOp,
  type Solid,
  solidAt,
  spacesOf,
  targetAt,
  wallSpaces,
} from "@arquiagent/scene-core";
import * as THREE from "three";

import { quickCommand } from "../../../apps/web/lib/understand/quick.ts";
import type { PieceType } from "../../../apps/web/lib/understand/types.ts";
import { createViewer } from "../src/index.ts";

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

interface Moment {
  plan: PlanDoc;
  scene: SceneDoc;
}
let now: Moment | undefined;
const past: Moment[] = [];
let phase: Phase = "design";
let hit: Hit | undefined;
let solids: readonly Solid[] = [];
/** The plan as it would be. Nothing changes until it is accepted. */
let proposal: { plan: PlanDoc; said: string } | undefined;

const viewer = createViewer({
  three: THREE,
  container: $("stage"),
  onPick: (found) => {
    dismiss();
    hit = found;
    viewer.select(found?.entity_id);
    describe();
    say("");
  },
});

async function open(name: string): Promise<void> {
  const response = await fetch(`/pkg/plan-contract/fixtures/${name}.json`);
  const read = readPlan(await response.json());
  if (!read.ok) return say(`No se pudo leer el plano: ${read.detail}`);
  past.length = 0;
  hit = undefined;
  now = { plan: read.plan, scene: emptyScene(name) };
  draw();
  viewer.home();
  describe();
}

function draw(): void {
  if (now === undefined) return;
  proposal = undefined;
  solids = planSolids(now.plan, { phase }).solids;
  const warnings = viewer.show(now.plan, now.scene, { phase });
  $<HTMLButtonElement>("undo").disabled = past.length === 0;
  say(warnings.map((w) => w.message).join(" "));
  document.body.dataset.ready = String(viewer.stats.entities);
}

function change(next: Moment, said: string): void {
  if (now === undefined) return;
  past.push(now);
  now = next;
  draw();
  describe();
  say(said);
}

function changeScene(ops: readonly SceneOp[], said: string): void {
  if (now === undefined) return;
  const result = applySceneOps(now.scene, ops);
  if (!result.ok) return say(result.message);
  change({ plan: now.plan, scene: result.scene }, said);
}

const picked = (): Picked | undefined => now && pickedAt(now.plan, hit, phase);

/** What the finishes do not understand is a change of the plan: same interpreter as the 2D side. */
function askPlan(phrase: string): void {
  if (now === undefined) return;
  const type = solidAt(solids, hit)?.entity_type;
  const said = quickCommand(phrase, {
    selected:
      hit && type && type !== "floor" ? [{ id: hit.entity_id, type: type as PieceType }] : [],
    doc: now.plan,
    view: viewer.view(),
    awaiting: proposal ? "proposal" : null,
  });
  if (said.kind === "command") return command(said.command);
  if (said.kind === "unsure") {
    return say(
      hit ? "Eso todavía no lo entiendo sin IA." : "Toque primero la pieza que quiere cambiar.",
    );
  }
  if (said.kind === "question") {
    return say(
      said.text,
      said.options.map((o) => ({ label: o.label, run: () => command(o.command) })),
    );
  }
  if (said.action === "accept") accept();
  else undo();
}

function command(order: Command): void {
  if (now === undefined) return;
  dismiss();
  const view = { ...viewer.view(), ...(hit ? { hit } : {}) };
  const answer = resolveCommand(now.plan, order, view);
  if (answer.kind === "error") return say(answer.message);
  if (answer.kind === "question") {
    return say(
      answer.text,
      answer.options.map((o) => ({ label: o.label, run: () => command(o.command) })),
    );
  }
  if (answer.ops.length === 0) return say(answer.said);
  const result = apply(now.plan, answer.ops);
  if (!result.ok) return say("Ese cambio no se puede hacer.");
  proposal = { plan: result.value, said: answer.said };
  viewer.propose(proposal.plan);
  say(answer.said, [
    { label: "Aceptar", run: accept },
    { label: "No era eso", run: () => (dismiss(), say("Quedó como estaba.")) },
  ]);
}

function accept(): void {
  if (now === undefined || proposal === undefined) return;
  const { plan, said } = proposal;
  proposal = undefined;
  change({ plan, scene: now.scene }, said);
}

function dismiss(): void {
  if (proposal !== undefined) viewer.propose(undefined);
  proposal = undefined;
}

function ask(phrase: string): void {
  if (now === undefined) return;
  const { plan, scene } = now;
  const who = picked();
  const faces = wallSpaces(plan, phase);
  const space = who?.spaces[0] ?? spacesOf(plan, phase)[0]?.id;
  const answer = finishTalk(phrase, {
    scene,
    plan: now.plan,
    ...(who ? { picked: who } : {}),
    ...(space ? { space } : {}),
    facesOf: (id) => [...faces].filter(([, seen]) => seen.includes(id)).map(([key]) => key),
  });
  if (answer === undefined) return askPlan(phrase);
  dismiss();
  if (answer.kind === "ops") return changeScene(answer.ops, answer.said);
  say(
    answer.text,
    answer.options.map((o) => ({ label: o.label, run: () => changeScene(o.ops, o.label) })),
  );
}

function say(text: string, choices: readonly { label: string; run: () => void }[] = []): void {
  const line = $("answer");
  line.textContent = text;
  line.hidden = text === "";
  $("choices").replaceChildren(
    ...choices.map(({ label, run }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", run);
      return button;
    }),
  );
}

const TYPE = {
  wall: "Muro",
  opening: "Vano",
  floor: "Piso",
  ceiling: "Cielo",
  soffit: "Cenefa",
  service: "Instalación",
  equipment: "Equipo",
  element: "Elemento",
  light: "Luz",
} as const;
const cm = (mm: number): string => String(Math.round(mm / 10));

function describe(): void {
  const solid = solidAt(solids, hit);
  const box = $("piece");
  const strip = $("swatches");
  box.hidden = solid === undefined || now === undefined;
  strip.hidden = box.hidden;
  if (solid === undefined || now === undefined) return;
  const { plan } = now;
  const id = solid.entity;
  const machine = plan.equipment[id];
  const wall = plan.walls[id];
  const opening = plan.openings[id];
  const kind = opening && { door: "Puerta", window: "Ventana", pass: "Paso" }[opening.type];
  $("piece-name").textContent =
    machine?.label ?? plan.elements[id]?.label ?? kind ?? TYPE[solid.entity_type];
  $("piece-size").textContent = machine
    ? `${cm(machine.footprint.w)} × ${cm(machine.footprint.d)} cm`
    : opening
      ? `${cm(opening.width)} cm de ancho`
      : wall
        ? `${cm(Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y))} cm de largo, ${cm(wall.thickness)} de espesor`
        : "";
  swatches(solid);
}

const drawn = new Map<string, HTMLCanvasElement>();
function swatches(solid: Solid): void {
  const groups: readonly Material["group"][] = {
    wall: ["wall"] as const,
    floor: ["floor", "stone", "wood"] as const,
    ceiling: ["ceiling", "wall"] as const,
    soffit: ["wall", "wood"] as const,
    service: [] as const,
    opening: ["wood", "metal"] as const,
    equipment: ["metal", "stone", "wood"] as const,
    element: ["wall", "metal", "stone"] as const,
    light: ["metal"] as const,
  }[solid.entity_type];
  const list = groups.flatMap((g) => Object.values(MATERIALS).filter((m) => m.group === g));
  $("swatches").replaceChildren(
    ...list.map((material) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.material = material.key;
      button.append(swatch(material), material.name);
      button.addEventListener("click", () => {
        const who = picked();
        if (who === undefined) return;
        const finish = { material: material.key };
        changeScene([{ op: "finish.set", target: targetAt(who), finish }], `${material.name}.`);
      });
      return button;
    }),
  );
}

function swatch(material: Material): HTMLCanvasElement {
  const known = drawn.get(material.key);
  if (known !== undefined) return known;
  const canvas = document.createElement("canvas");
  canvas.width = 208;
  canvas.height = 112;
  const image = drawPattern(material, 256);
  const tile = new OffscreenCanvas(image.width, image.height);
  tile
    .getContext("2d")
    ?.putImageData(new ImageData(Uint8ClampedArray.from(image.color), image.width), 0, 0);
  const context = canvas.getContext("2d");
  const fill = context?.createPattern(tile, "repeat");
  if (context && fill) {
    context.fillStyle = fill;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  drawn.set(material.key, canvas);
  return canvas;
}

$("plan").addEventListener("change", (e) => void open((e.target as HTMLSelectElement).value));
$("home").addEventListener("click", () => viewer.home());
$("enter").addEventListener("click", () => viewer.enter(picked()?.spaces[0]));
/** With a proposal open, that is what is taken back: what was accepted before it stays. */
function undo(): void {
  if (proposal !== undefined) {
    dismiss();
    return say("Quedó como estaba.");
  }
  const before = past.pop();
  if (before === undefined) return say("No hay nada que deshacer.");
  now = before;
  draw();
  describe();
  say("Volvió a como estaba.");
}
$("undo").addEventListener("click", undo);
$("say").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = $<HTMLInputElement>("phrase");
  if (input.value.trim() !== "") ask(input.value);
  input.value = "";
});
for (const button of document.querySelectorAll<HTMLButtonElement>("[data-phase]")) {
  button.addEventListener("click", () => {
    phase = button.dataset.phase as Phase;
    for (const other of document.querySelectorAll("[data-phase]")) {
      other.setAttribute("aria-pressed", String(other === button));
    }
    draw();
    describe();
  });
}

const cameraButton = $<HTMLButtonElement>("photo");
const TAKING = "Sacando la foto. Demora cerca de un minuto; puede seguir trabajando.";
/** The photo ends whenever it ends: it never takes away a question or a proposal that is waiting. */
function photoDone(problem = ""): void {
  const line = $("answer");
  if (line.textContent === TAKING) return say(problem);
  if (problem !== "") {
    line.textContent = `${line.textContent} ${problem}`.trim();
    line.hidden = false;
  }
}
async function photograph(seconds?: number): Promise<void> {
  if (now === undefined) return;
  // From outside there are only walls.
  if (!viewer.inside) viewer.enter(picked()?.spaces[0]);
  const { camera } = viewer.view();
  cameraButton.disabled = true;
  say(TAKING);
  try {
    const response = await fetch("/api/photo", {
      method: "POST",
      body: JSON.stringify({ ...now, phase, camera, seconds }),
    });
    if (!response.ok) return photoDone(((await response.json()) as { error: string }).error);
    const image = $<HTMLImageElement>("picture-image");
    URL.revokeObjectURL(image.src);
    image.src = URL.createObjectURL(await response.blob());
    await image.decode();
    photoDone();
    $<HTMLDialogElement>("picture").showModal();
  } catch {
    photoDone("No se pudo sacar la foto. Pruebe de nuevo.");
  } finally {
    cameraButton.disabled = false;
  }
}
cameraButton.addEventListener("click", () => void photograph());

Object.assign(window, {
  lab: {
    viewer,
    ask,
    accept,
    photograph,
    state: () => now,
    hit: () => hit,
    proposal: () => proposal,
    touch: (found: Hit) => {
      hit = found;
      viewer.select(found.entity_id);
      describe();
    },
  },
});
const asked = new URLSearchParams(location.search).get("plano");
const chooser = $<HTMLSelectElement>("plan");
if (asked !== null && [...chooser.options].some((o) => o.value === asked)) chooser.value = asked;
await open(chooser.value);
