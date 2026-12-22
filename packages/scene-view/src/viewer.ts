import type { Hit, PlanDoc, View } from "@arquiagent/plan-contract";
import {
  drawPattern,
  type FaceName,
  type Material,
  type Patch,
  patchContext,
  type Phase,
  planSolids,
  type SceneDoc,
  type Solid,
  solidPatches,
  type SolidWarning,
  type SpaceInfo,
  spacesOf,
} from "@arquiagent/scene-core";

import { Fingers, type Touch } from "./fingers.ts";
import { watchLoss } from "./loss.ts";
import { eyeOf, homePose, insidePose, pan, type Pose, rotate, type Vec, zoom } from "./orbit.ts";
import { type ScreenBox, screenBox } from "./screen.ts";
import type { Object3, Three } from "./three.ts";

/** The colours of the 2D plan. They mean the same here. */
export const INK = {
  paper: 0xf5f3ee,
  line: 0x17222a,
  proposal: 0x1d66c2,
  removed: 0xb3372b,
  assumed: 0xc47f00,
} as const;

export interface ViewerOptions {
  readonly three: Three;
  readonly container: HTMLElement;
  /** Something was touched, or nothing (undefined). */
  readonly onPick?: (hit: Hit | undefined) => void;
  /**
   * The browser took the drawing memory away and did not give it back in about two seconds (`true`):
   * nothing is seen until the viewer is made again. `false` if it comes back after that.
   */
  readonly onStopped?: (stopped: boolean) => void;
  /** Pixels of one repeat of a finish. 512 is enough at the distance of a room. */
  readonly textureSize?: number;
}

export interface Viewer {
  /** Draws a plan with its finishes. Only the pieces that changed are made again. */
  show(plan: PlanDoc, scene: SceneDoc, options?: { phase?: Phase }): readonly SolidWarning[];
  /** Draws the change on top, in blue, without touching the plan. `undefined` takes it away. */
  propose(plan: PlanDoc | undefined): readonly string[];
  select(entity: string | undefined): void;
  home(): void;
  /** Stands inside a space; without one, in the biggest. */
  enter(space?: string): void;
  lookFrom(camera: { position: Vec; target: Vec; fov_deg: number }): void;
  /** Whether the person is standing in the model or looking at it from outside. */
  readonly inside: boolean;
  /** From where the person is looking, as the plan commands need it. */
  view(): Extract<View, { kind: "scene" }>;
  /**
   * Touches the screen at a place, as a finger would. What is proposed can be touched too: a piece
   * that is still not in the plan comes with the id it has in the proposal.
   */
  pickAt(x: number, y: number): Hit | undefined;
  /** Where a piece is in the container, in CSS pixels, or `null` when it is out of view. */
  boxOf(entity: string): ScreenBox | null;
  picture(): string;
  readonly stats: { entities: number; triangles: number; lastShowMs: number };
  dispose(): void;
}

interface Piece {
  readonly solid: Solid;
  readonly key: string;
  readonly mesh: Object3;
  readonly edges: Object3;
  /** Which triangles belong to which face, in order. */
  readonly ranges: readonly { until: number; patch: Patch }[];
}

const FOV = 45;

export function createViewer(options: ViewerOptions): Viewer {
  const { three: THREE, container } = options;
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Shadows are worked out again only when a piece or the light changes, not when the view turns.
  renderer.shadowMap.autoUpdate = false;
  const canvas: HTMLCanvasElement = renderer.domElement;
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none";
  container.append(canvas);

  const world = new THREE.Scene();
  world.background = new THREE.Color(INK.paper);
  world.environment = studioLight(THREE, renderer);
  world.environmentIntensity = 0.62;
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 300);
  const sun = new THREE.DirectionalLight(0xfff6ea, 1.7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  const lamps = new THREE.Group();
  const model = new THREE.Group();
  const ghost = new THREE.Group();
  const marks = new THREE.Group();
  world.add(sun, sun.target, lamps, model, ghost, marks);

  const pieces = new Map<string, Piece>();
  const materials = new MaterialShelf(THREE, renderer, options.textureSize ?? 512);
  let shown: { plan: PlanDoc; scene: SceneDoc; phase: Phase } | undefined;
  let spaces: SpaceInfo[] = [];
  let standing: SpaceInfo | undefined;
  let pose: Pose | undefined;
  /** The last whole view given. While the person does not move it, it follows the size of the screen. */
  let whole: Pose | undefined;
  let selected: string | undefined;
  let proposed = new Set<string>();
  /** What is drawn for the proposal: in blue what would be there, in red what would go. */
  let ghosts: Piece[] = [];
  let frame = 0;
  const stats = { entities: 0, triangles: 0, lastShowMs: 0 };

  // --- Drawing, only when something changed ---

  const redraw = (): void => {
    if (frame === 0) frame = requestAnimationFrame(render);
  };
  const render = (): void => {
    frame = 0;
    if (pose !== undefined) {
      const { position, target } = eyeOf(pose);
      camera.position.set(position.x, position.y, position.z);
      camera.lookAt(target.x, target.y, target.z);
      openUp(position);
    }
    renderer.render(world, camera);
  };
  const resize = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = container;
    if (w === 0 || h === 0) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    if (pose !== undefined && pose === whole) pose = whole = wholeView();
    camera.updateProjectionMatrix();
    redraw();
  });
  resize.observe(container);
  /**
   * An iPad takes the drawing memory away while the app is in the background. three.js sends shapes
   * and finishes again on its own; what was drawn in advance has to be drawn again, and nobody asks
   * for the first picture.
   */
  const restored = (): void => {
    world.environment = studioLight(THREE, renderer);
    renderer.shadowMap.needsUpdate = true;
    redraw();
  };
  const unwatch = watchLoss(canvas, {
    onBack: restored,
    onStopped: (stopped) => options.onStopped?.(stopped),
    hidden: () => document.hidden,
  });

  /** From outside, the ceilings and the walls in front would hide everything: they step aside. */
  let hidden = "";
  const openUp = (eye: Vec): void => {
    const outside = pose?.mode === "around";
    let now = outside ? "out" : "in";
    for (const { solid, mesh, edges } of pieces.values()) {
      const hide = outside && inTheWay(solid, eye);
      const gone = proposed.has(solid.id);
      mesh.visible = !hide && !gone;
      if (!mesh.visible) now += `,${solid.id}`;
      // From outside the ceiling lets the sun in: shadows show how things stand on the floor.
      if (solid.entity_type === "ceiling") mesh.castShadow = !outside;
      edges.visible = !hide || solid.entity_type === "wall";
      edges.material = lineOf(solid, hide || gone);
    }
    // A wall that steps aside stops making shadow.
    if (now !== hidden) renderer.shadowMap.needsUpdate = true;
    hidden = now;
  };
  const fronts = new Map<string, { at: Vec; out: Vec }>();
  const inTheWay = (solid: Solid, eye: Vec): boolean => {
    if (solid.entity_type === "ceiling") return true;
    const wall =
      solid.entity_type === "opening" ? shown?.plan.openings[solid.entity]?.wall_id : solid.entity;
    const front = wall === undefined ? undefined : fronts.get(wall);
    if (front === undefined) return false;
    return (eye.x - front.at.x) * front.out.x + (eye.z - front.at.z) * front.out.z > 0;
  };

  const lines = {
    normal: new THREE.LineBasicMaterial({ color: INK.line, transparent: true, opacity: 0.35 }),
    faint: new THREE.LineBasicMaterial({ color: INK.line, transparent: true, opacity: 0.12 }),
    assumed: new THREE.LineBasicMaterial({ color: INK.assumed }),
    proposal: new THREE.LineBasicMaterial({ color: INK.proposal }),
    removed: new THREE.LineBasicMaterial({ color: INK.removed }),
    selected: new THREE.LineBasicMaterial({ color: INK.line, depthTest: false }),
  };
  const lineOf = (solid: Solid, faint: boolean): Object3 =>
    faint
      ? lines.faint
      : solid.state === "demolish" && shown?.phase === "works"
        ? lines.removed
        : solid.assumed
          ? lines.assumed
          : lines.normal;

  // --- The model ---

  const build = (solid: Solid, patches: readonly Patch[], paint?: Object3): Piece => {
    const geometry = new THREE.BufferGeometry();
    const total = patches.reduce((sum, p) => sum + p.position.length / 3, 0);
    const position = new Float32Array(total * 3);
    const normal = new Float32Array(total * 3);
    const uv = new Float32Array(total * 2);
    const used: Object3[] = [];
    const ranges: { until: number; patch: Patch }[] = [];
    let at = 0;
    for (const patch of patches) {
      const count = patch.position.length / 3;
      position.set(patch.position, at * 3);
      normal.set(patch.normal, at * 3);
      uv.set(patch.uv, at * 2);
      const material = paint ?? materials.get(patch.material, stateOf(solid));
      let index = used.indexOf(material);
      if (index < 0) index = used.push(material) - 1;
      geometry.addGroup(at, count, index);
      at += count;
      ranges.push({ until: at / 3, patch });
    }
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    const mesh = new THREE.Mesh(geometry, used);
    const glass = solid.look === "glass";
    mesh.castShadow = !glass && paint === undefined;
    mesh.receiveShadow = !glass;
    mesh.name = solid.id;
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 25), lines.normal);
    return { solid, key: "", mesh, edges, ranges };
  };
  const stateOf = (solid: Solid): "normal" | "removed" =>
    solid.state === "demolish" && shown?.phase === "works" ? "removed" : "normal";
  const drop = (piece: Piece): void => {
    piece.mesh.removeFromParent();
    piece.edges.removeFromParent();
    piece.mesh.geometry.dispose();
    piece.edges.geometry.dispose();
  };

  const show: Viewer["show"] = (plan, scene, { phase = shown?.phase ?? "design" } = {}) => {
    const started = performance.now();
    clearProposal();
    const empty = pieces.size === 0;
    shown = { plan, scene, phase };
    const { solids, warnings } = planSolids(plan, { phase });
    const context = patchContext(plan, phase);
    spaces = spacesOf(plan, phase);
    const looks = JSON.stringify(scene.materials);
    const alive = new Set(solids.map((s) => s.id));
    for (const [id, piece] of pieces) {
      if (alive.has(id)) continue;
      drop(piece);
      pieces.delete(id);
    }
    const outlines = JSON.stringify(spaces.map((s) => s.inside));
    for (const solid of solids) {
      // Surfaces of a space depend on its outline: that is where the tiles start.
      const around = ["wall", "floor", "ceiling"].includes(solid.entity_type) ? outlines : "";
      const key = [solid.hash, solid.state, solid.look, phase, looks, around].join("|");
      const old = pieces.get(solid.id);
      if (old?.key === key) continue;
      if (old !== undefined) drop(old);
      const piece = { ...build(solid, solidPatches(solid, scene, context)), key };
      pieces.set(solid.id, piece);
      model.add(piece.mesh, piece.edges);
    }
    findFronts(plan);
    stats.entities = new Set(solids.map((s) => s.entity)).size;
    stats.triangles = [...pieces.values()].reduce((n, p) => n + (p.ranges.at(-1)?.until ?? 0), 0);
    stats.lastShowMs = performance.now() - started;
    if (standing !== undefined) standing = spaces.find((s) => s.id === standing?.id);
    // With nothing drawn before, the person was looking at nowhere.
    if (empty || pose === undefined) home();
    else light();
    select(selected !== undefined && entityPieces(selected).length > 0 ? selected : undefined);
    redraw();
    return warnings;
  };

  /** For each outer wall, the middle of it and the way out. Walls between two spaces stay. */
  const findFronts = (plan: PlanDoc): void => {
    fronts.clear();
    for (const wall of Object.values(plan.walls)) {
      const at = { x: (wall.a.x + wall.b.x) / 2000, y: 0, z: (wall.a.y + wall.b.y) / 2000 };
      const length = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y) || 1;
      const n = { x: -(wall.b.y - wall.a.y) / length, z: (wall.b.x - wall.a.x) / length };
      const reach = wall.thickness / 2000 + 0.05;
      const sees = [1, -1].map((side) =>
        spaces.some((s) =>
          insideOutline({ x: at.x + n.x * reach * side, z: at.z + n.z * reach * side }, s.inside),
        ),
      );
      if (sees[0] === sees[1]) continue;
      const k = sees[0] ? -1 : 1;
      fronts.set(wall.id, { at, out: { x: n.x * k, y: 0, z: n.z * k } });
    }
  };

  const box = (): { min: Vec; max: Vec } => {
    const b = new THREE.Box3();
    for (const { solid, mesh } of pieces.values()) {
      if (solid.entity_type !== "ceiling") b.expandByObject(mesh);
    }
    return b.isEmpty() ? { min: { x: 0, y: 0, z: 0 }, max: { x: 4, y: 2.4, z: 4 } } : b;
  };

  const light = (): void => {
    const { min, max } = box();
    const middle = { x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 };
    const reach = Math.hypot(max.x - min.x, max.y - min.y, max.z - min.z) / 2 + 0.5;
    sun.position.set(middle.x - reach * 0.55, max.y + reach * 1.6, middle.z + reach * 0.8);
    sun.target.position.set(middle.x, 0, middle.z);
    Object.assign(sun.shadow.camera, {
      left: -reach,
      right: reach,
      top: reach,
      bottom: -reach,
      near: 0.1,
      far: reach * 5,
    });
    sun.shadow.camera.updateProjectionMatrix();
    for (const lamp of lamps.children) lamp.dispose();
    lamps.clear();
    renderer.shadowMap.needsUpdate = true;
    for (const space of spaces.slice(0, 4)) {
      const c = middleOf(space.inside);
      const lamp = new THREE.PointLight(0xfff1de, 4.5, 0, 1.6);
      lamp.position.set(c.x, (space.floor_z + space.height * 0.62) / 1000, c.z);
      // Only the lamp of the space the person is in: each one costs six shadow maps.
      lamp.castShadow = pose?.mode === "inside" && standing?.id === space.id;
      lamp.shadow.mapSize.set(1024, 1024);
      lamp.shadow.bias = -0.002;
      lamp.shadow.radius = 4;
      lamps.add(lamp);
    }
  };

  // --- Proposal and selection ---

  const ghostPaint = new THREE.MeshStandardMaterial({
    color: INK.proposal,
    roughness: 0.6,
    transparent: true,
    opacity: 0.88,
  });
  const removedPaint = new THREE.MeshStandardMaterial({
    color: INK.removed,
    roughness: 0.8,
    transparent: true,
    opacity: 0.45,
  });

  const clearProposal = (): void => {
    for (const piece of ghosts) drop(piece);
    ghosts = [];
    proposed = new Set();
  };

  const propose: Viewer["propose"] = (plan) => {
    clearProposal();
    if (plan === undefined || shown === undefined) {
      select(selected);
      return [];
    }
    const { solids } = planSolids(plan, { phase: shown.phase });
    const context = patchContext(plan, shown.phase);
    const after = new Map(solids.map((s) => [s.id, s]));
    const entities = new Set<string>();
    for (const { solid } of pieces.values()) {
      const next = after.get(solid.id);
      if (next?.hash === solid.hash && next.state === solid.state) continue;
      proposed.add(solid.id);
      entities.add(solid.entity);
      if (next !== undefined) continue;
      const gone = build(solid, solidPatches(solid, shown.scene, context), removedPaint);
      gone.edges.material = lines.removed;
      ghost.add(gone.mesh, gone.edges);
      ghosts.push(gone);
    }
    for (const solid of solids) {
      const old = pieces.get(solid.id)?.solid;
      if (old?.hash === solid.hash && old.state === solid.state) continue;
      entities.add(solid.entity);
      const made = build(solid, solidPatches(solid, shown.scene, context), ghostPaint);
      made.edges.material = lines.proposal;
      ghost.add(made.mesh, made.edges);
      ghosts.push(made);
    }
    select(selected);
    return [...entities];
  };

  /** As they are seen now: where the proposal puts them, when it moves them. */
  const entityPieces = (entity: string): Piece[] =>
    seenPieces().filter(({ solid }) => solid.entity === entity);
  const seenPieces = (): Piece[] => [
    ...[...pieces.values()].filter(({ solid }) => !proposed.has(solid.id)),
    ...ghosts,
  ];

  const glow = new THREE.MeshBasicMaterial({
    color: INK.proposal,
    transparent: true,
    opacity: 0.07,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const select = (entity: string | undefined): void => {
    selected = entity;
    marks.clear();
    if (entity !== undefined) {
      for (const { mesh, edges } of entityPieces(entity)) {
        const over = new THREE.Mesh(mesh.geometry, glow);
        const outline = new THREE.LineSegments(edges.geometry, lines.selected);
        outline.renderOrder = 2;
        marks.add(over, outline);
      }
    }
    redraw();
  };

  // --- Camera ---

  // From the size of the container: the first model can arrive before the camera knows it.
  const wholeView = (): Pose =>
    homePose(box(), FOV, container.clientWidth / container.clientHeight || 1);
  const home = (): void => {
    standing = undefined;
    pose = whole = wholeView();
    camera.fov = FOV;
    camera.updateProjectionMatrix();
    light();
    redraw();
  };
  const outlineOf = (space: SpaceInfo): { x: number; z: number }[] =>
    space.inside.map((p) => ({ x: p.x / 1000, z: p.y / 1000 }));
  const enter: Viewer["enter"] = (id) => {
    const biggest = [...spaces].sort((a, b) => areaOf(b.inside) - areaOf(a.inside))[0];
    const space = spaces.find((s) => s.id === id) ?? biggest;
    if (space === undefined) return;
    standing = space;
    pose = insidePose(outlineOf(space), space.floor_z / 1000, space.height / 1000);
    camera.fov = 62;
    camera.updateProjectionMatrix();
    light();
    redraw();
  };
  const lookFrom: Viewer["lookFrom"] = ({ position, target, fov_deg }) => {
    const [dx, dy, dz] = [target.x - position.x, target.y - position.y, target.z - position.z];
    pose = {
      mode: "inside",
      anchor: position,
      turn: Math.atan2(-dx, -dz),
      tilt: Math.atan2(dy, Math.hypot(dx, dz)),
      distance: 1,
    };
    camera.fov = fov_deg;
    camera.updateProjectionMatrix();
    redraw();
  };

  // --- Fingers, mouse and pencil ---

  const fingers = new Fingers();
  const touchOf = (event: PointerEvent): Touch => ({
    id: event.pointerId,
    type: event.pointerType,
    x: event.clientX,
    y: event.clientY,
    time: event.timeStamp,
    slide: (event.buttons & 2) !== 0 || event.shiftKey,
  });
  const down = (event: PointerEvent): void => {
    canvas.setPointerCapture(event.pointerId);
    fingers.start(touchOf(event));
  };
  const move = (event: PointerEvent): void => {
    const gesture = fingers.move(touchOf(event));
    if (gesture === undefined || pose === undefined) return;
    const { dx, dy } = gesture;
    if (gesture.kind === "turn") pose = rotate(pose, dx, dy);
    else pose = pan(pose, dx, dy, perPixel());
    if (gesture.kind === "pinch") {
      pose = zoom(pose, gesture.scale, standing && outlineOf(standing));
    }
    redraw();
  };
  const up = (event: PointerEvent): void => {
    if (!fingers.end(touchOf(event), event.type === "pointercancel")) return;
    const rect = canvas.getBoundingClientRect();
    options.onPick?.(pickAt(event.clientX - rect.left, event.clientY - rect.top));
  };
  const wheel = (event: WheelEvent): void => {
    event.preventDefault();
    if (pose === undefined) return;
    pose = zoom(pose, Math.exp(-event.deltaY * 0.0015), standing && outlineOf(standing));
    redraw();
  };
  const noMenu = (event: Event): void => event.preventDefault();
  const perPixel = (): number =>
    (2 * Math.tan((camera.fov * Math.PI) / 360) * (pose?.distance ?? 1)) / container.clientHeight;
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", wheel, { passive: false });
  canvas.addEventListener("contextmenu", noMenu);

  const ray = new THREE.Raycaster();
  const pickAt: Viewer["pickAt"] = (x, y) => {
    if (frame !== 0) {
      cancelAnimationFrame(frame);
      render();
    }
    const spot = new THREE.Vector2(
      (x / container.clientWidth) * 2 - 1,
      1 - (y / container.clientHeight) * 2,
    );
    ray.setFromCamera(spot, camera);
    const seen = seenPieces().filter((p) => p.mesh.visible);
    const [found] = ray.intersectObjects(
      seen.map((p) => p.mesh),
      false,
    );
    if (found === undefined) return undefined;
    const piece = seen.find((p) => p.mesh === found.object);
    const patch = piece?.ranges.find((r) => found.faceIndex < r.until)?.patch;
    if (piece === undefined || patch === undefined) return undefined;
    return hitOf(piece.solid, patch, found.point as Vec);
  };

  return {
    show,
    propose,
    select,
    home,
    enter,
    lookFrom,
    get inside() {
      return pose?.mode === "inside";
    },
    view: () => {
      const { position, target } = eyeOf(pose ?? homePose(box(), FOV, 1));
      return {
        kind: "scene",
        camera: { position: toPlan(position), target: toPlan(target), fov_deg: camera.fov },
      };
    },
    pickAt,
    boxOf: (entity) => {
      const around = new THREE.Box3();
      for (const { mesh } of entityPieces(entity)) around.expandByObject(mesh);
      if (around.isEmpty() || pose === undefined) return null;
      const { clientWidth: width, clientHeight: height } = container;
      return screenBox(around, { ...eyeOf(pose), fov_deg: camera.fov, width, height });
    },
    picture: () => {
      render();
      return canvas.toDataURL("image/png");
    },
    stats,
    dispose: () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      unwatch();
      clearProposal();
      for (const piece of pieces.values()) drop(piece);
      pieces.clear();
      for (const made of [glow, ghostPaint, removedPaint, ...Object.values(lines)]) made.dispose();
      materials.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}

const toPlan = (p: Vec): { x: number; y: number; z: number } => ({
  x: p.x * 1000,
  y: p.z * 1000,
  z: p.y * 1000,
});

const FACES = new Set<FaceName>(["left", "right", "top", "bottom", "start", "end", "reveal"]);

/** The inside of an opening is the opening, not the wall. */
export function hitOf(solid: Solid, patch: Pick<Patch, "face" | "cut">, point: Vec): Hit {
  const part = solid.id.split("/")[1];
  return {
    entity_id: patch.cut ?? solid.entity,
    ...(part === undefined ? {} : { part }),
    ...(FACES.has(patch.face) ? { face: patch.face as Exclude<FaceName, "side"> } : {}),
    point: toPlan(point),
  };
}

const areaOf = (outline: readonly { x: number; y: number }[]): number =>
  Math.abs(
    outline.reduce((sum, p, i) => {
      const q = outline[(i + 1) % outline.length] as { x: number; y: number };
      return sum + p.x * q.y - q.x * p.y;
    }, 0),
  );

const middleOf = (outline: readonly { x: number; y: number }[]): { x: number; z: number } => ({
  x: outline.reduce((sum, p) => sum + p.x, 0) / outline.length / 1000,
  z: outline.reduce((sum, p) => sum + p.y, 0) / outline.length / 1000,
});

function insideOutline(
  p: { x: number; z: number },
  outline: readonly { x: number; y: number }[],
): boolean {
  let inside = false;
  const [x, y] = [p.x * 1000, p.z * 1000];
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i, i += 1) {
    const a = outline[i] as { x: number; y: number };
    const b = outline[j] as { x: number; y: number };
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Finishes as three.js materials. Each one is drawn once. */
class MaterialShelf {
  private readonly made = new Map<string, Object3>();
  private readonly THREE: Three;
  private readonly renderer: Object3;
  private readonly size: number;

  constructor(THREE: Three, renderer: Object3, size: number) {
    this.THREE = THREE;
    this.renderer = renderer;
    this.size = size;
  }

  get(material: Material, state: "normal" | "removed"): Object3 {
    const key = `${material.key}|${state}`;
    const known = this.made.get(key);
    if (known !== undefined) return known;
    const made = state === "removed" ? this.removed() : this.draw(material);
    this.made.set(key, made);
    return made;
  }

  private removed(): Object3 {
    return new this.THREE.MeshStandardMaterial({
      color: INK.removed,
      roughness: 0.9,
      transparent: true,
      opacity: 0.4,
    });
  }

  private draw(material: Material): Object3 {
    const { THREE } = this;
    const [r, g, b] = material.color;
    const base = {
      metalness: material.metalness,
      roughness: material.roughness,
      ...(material.opacity !== undefined && material.opacity < 1
        ? { transparent: true, opacity: material.opacity, depthWrite: false }
        : {}),
    };
    if (material.texture === undefined) {
      const color = new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
      return new THREE.MeshStandardMaterial({ ...base, color });
    }
    const image = drawPattern(material, this.size);
    const rough =
      image.roughness && this.texture(image.roughness, image.width, image.height, false);
    return new THREE.MeshStandardMaterial({
      ...base,
      map: this.texture(image.color, image.width, image.height, true),
      ...(rough ? { roughnessMap: rough, metalnessMap: rough, roughness: 1, metalness: 1 } : {}),
      ...(image.normal
        ? { normalMap: this.texture(image.normal, image.width, image.height, false) }
        : {}),
    });
  }

  private texture(data: Uint8ClampedArray, w: number, h: number, colour: boolean): Object3 {
    const { THREE } = this;
    // Row 0 of the drawing is its top, and a data texture ignores `flipY`: turn the rows here.
    const rows = new Uint8Array(data.length);
    for (let y = 0; y < h; y += 1) {
      rows.set(data.subarray(y * w * 4, (y + 1) * w * 4), (h - 1 - y) * w * 4);
    }
    const texture = new THREE.DataTexture(rows, w, h, THREE.RGBAFormat);
    if (colour) texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    texture.needsUpdate = true;
    return texture;
  }

  dispose(): void {
    for (const material of this.made.values()) {
      for (const map of [material.map, material.roughnessMap, material.normalMap]) map?.dispose();
      material.dispose();
    }
    this.made.clear();
  }
}

/** Soft light of a white room with a big window: gives steel something to reflect. */
function studioLight(THREE: Three, renderer: Object3): Object3 {
  const room = new THREE.Scene();
  const wall = (colour: number, power: number): Object3 =>
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(colour).multiplyScalar(power),
      side: THREE.DoubleSide,
    });
  const add = (
    w: number,
    h: number,
    colour: number,
    power: number,
    place: (m: Object3) => void,
  ) => {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wall(colour, power));
    place(plane);
    room.add(plane);
  };
  room.add(new THREE.Mesh(new THREE.BoxGeometry(20, 10, 20), wall(0xe4e2dd, 1.25)));
  add(14, 14, 0xffffff, 2.6, (m) => {
    m.position.y = 4.9;
    m.rotation.x = Math.PI / 2;
  });
  add(12, 5, 0xeaf3ff, 3.2, (m) => m.position.set(0, 1, -9.8));
  add(20, 20, 0xb8b3a8, 1.1, (m) => {
    m.position.y = -4.9;
    m.rotation.x = -Math.PI / 2;
  });
  const maker = new THREE.PMREMGenerator(renderer);
  const { texture } = maker.fromScene(room, 0.03);
  maker.dispose();
  return texture;
}
