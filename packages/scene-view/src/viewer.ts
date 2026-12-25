import type { Hit, PlanDoc, View } from "@arquiagent/plan-contract";
import {
  type FaceName,
  GLOW,
  insidePolygon,
  lampColour,
  type Patch,
  patchContext,
  type Phase,
  planSolids,
  type SceneDoc,
  sceneOf,
  type Solid,
  solidPatches,
  type SolidWarning,
  type SpaceInfo,
  spacesOf,
} from "@arquiagent/scene-core";

import { Batch, UNDRAWN } from "./batch.ts";
import { floorAt, type Grip, gripAt, slideOf } from "./carry.ts";
import { Fingers, type Touch } from "./fingers.ts";
import { INK } from "./ink.ts";
import { outlineOnly } from "./shells.ts";
import {
  type Candidate,
  type Enclosed,
  goneAround,
  hullOf,
  insideShare,
  mostlyOn,
  placesIn,
  type Spot,
} from "./lasso.ts";
import { watchLoss } from "./loss.ts";
import { eyeOf, homePose, insidePose, pan, type Pose, rotate, type Vec, zoom } from "./orbit.ts";
import { type Look, rayAt, type ScreenBox, screenBox, screenPoint } from "./screen.ts";
import { MaterialShelf } from "./shelf.ts";
import { type Models, Paints, placedCopy, type Standing, Stock } from "./stock.ts";
import type { Object3, Three } from "./three.ts";

/** A piece on its way with the hand. `by`: how much it has moved in the plan, millimetres. */
export type Carry =
  | { readonly kind: "move"; readonly entity: string; readonly by: { x: number; y: number } }
  | { readonly kind: "drop" | "cancel"; readonly entity: string };

export interface ViewerOptions {
  readonly three: Three;
  readonly container: HTMLElement;
  /** Something was touched, or nothing (undefined). */
  readonly onPick?: (hit: Hit | undefined) => void;
  /** Whether what was touched can be taken by the hand. `pointer`: "touch", "pen" or "mouse". */
  readonly mayCarry?: (hit: Hit, pointer: string) => boolean;
  /** The hand is taking a piece somewhere. Who listens decides where it can go, and draws it. */
  readonly onCarry?: (carry: Carry) => void;
  /** Whether this pointer draws, besides the pencil, which always does: then it turns nothing. */
  readonly mayDraw?: (pointer: string) => boolean;
  /**
   * What the pencil is drawing over the model, in CSS pixels of the container. Empty: it was lifted.
   * Not while a piece goes in the hand.
   */
  readonly onInk?: (path: readonly Spot[]) => void;
  /**
   * The pencil finished a stroke that was not a tap. `held`: it was taking a piece with it. `true`:
   * it was a mark, so the piece goes back to its place.
   */
  readonly onStroke?: (path: readonly Spot[], held: boolean) => boolean;
  /** The view was drawn again: what is placed on top of it may have moved. */
  readonly onView?: () => void;
  /**
   * The browser took the drawing memory away and did not give it back in about two seconds (`true`):
   * nothing is seen until the viewer is made again. `false` if it comes back after that.
   */
  readonly onStopped?: (stopped: boolean) => void;
  /** Pixels of one repeat of a finish. 512 is enough at the distance of a room. */
  readonly textureSize?: number;
  /** Nothing is painted behind the model: what the page has under it is seen. */
  readonly seeThrough?: boolean;
  /** Only the things of the plan, without the floor under them: one piece seen on its own. */
  readonly noFloor?: boolean;
}

export interface Stance {
  readonly pose: Pose;
  readonly fov: number;
  /** The space where the person stands. */
  readonly space: string | undefined;
}

export interface Viewer {
  /** Draws a plan with its finishes. Only the pieces that changed are made again. */
  show(plan: PlanDoc, scene: SceneDoc, options?: { phase?: Phase }): readonly SolidWarning[];
  /**
   * Draws the change on top without touching the plan: in blue what has another shape, and with its
   * new finish and a blue outline what only changes its finish. `undefined` takes it away. Without
   * `scene`, the finishes are the ones that are shown.
   */
  propose(plan: PlanDoc | undefined, scene?: SceneDoc): readonly string[];
  /**
   * The 3D files of the products of the library that are in the plan. A piece shows its file as soon
   * as it arrives; before that, or without one, its drawn shape.
   */
  useModels(models: Models): void;
  select(entity: string | readonly string[] | undefined): void;
  /** What a loop on the screen goes around: only what can be seen. */
  enclosed(loop: readonly Spot[]): Enclosed;
  /**
   * Tints pieces and draws their edges, each in its own colour (0xrrggbb), until it is called again.
   * It stays when another plan is shown: what is not there is not drawn.
   */
  highlight(colours: ReadonlyMap<string, number>): void;
  /**
   * Draws pieces of another plan faintly over this one, each in its colour: how they were before.
   * `undefined` takes them away. `boxOf` finds them when this plan does not have them.
   */
  echo(plan: PlanDoc | undefined, colours?: ReadonlyMap<string, number>): void;
  /**
   * Looks from the same place as another viewer. Does nothing when it already does, so two viewers
   * can follow each other from `onView`.
   */
  follow(other: Pick<Viewer, "stance">): void;
  /** From where it looks, to hand over to another viewer. `undefined` before the first plan. */
  readonly stance: Stance | undefined;
  home(): void;
  /** Stands inside a space; without one, in the biggest. */
  enter(space?: string): void;
  /**
   * Shows or hides the ceilings, from where the person is looking now. Going out hides them and going
   * in shows them: that is what is wanted almost always.
   */
  showCeiling(on: boolean): void;
  readonly ceilingShown: boolean;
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
  /** Where a point of the plan is in the container, in CSS pixels. `null`: behind the person. */
  toScreen(point: { x: number; y: number; z: number }): { x: number; y: number } | null;
  /**
   * How much a point of the plan moves, in millimetres, when the finger goes from one place of the
   * container to another. `null`: over the horizon.
   */
  slide(
    point: { x: number; y: number; z: number },
    from: { x: number; y: number },
    to: { x: number; y: number },
  ): { x: number; y: number } | null;
  /** The point of the floor seen at a place of the container, in millimetres. `null`: over the horizon. */
  floorAt(x: number, y: number): { x: number; y: number } | null;
  /** While a control on top of the model is being used, the hand on the glass does not turn it. */
  rest(on: boolean): void;
  /** Lets go of the piece in the hand. `true`: there was one. */
  dropCarry(): boolean;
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

/** A piece shown with its file. `outline`: the lines of the box around it, for when it is chosen. */
interface Stand {
  readonly shape: Object3;
  readonly outline: Object3;
}

const FOV = 45;

export function createViewer(options: ViewerOptions): Viewer {
  const { three: THREE, container } = options;
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: options.seeThrough ?? false,
  });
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
  if (!options.seeThrough) world.background = new THREE.Color(INK.paper);
  world.environment = studioLight(THREE, renderer);
  world.environmentIntensity = 0.62;
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 300);
  const sun = new THREE.DirectionalLight(0xfffaf2, 1.35);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  const lamps = new THREE.Group();
  const model = new THREE.Group();
  const ghost = new THREE.Group();
  const marks = new THREE.Group();
  const tints = new THREE.Group();
  const past = new THREE.Group();
  const joinedInto = new THREE.Group();
  world.add(sun, sun.target, lamps, model, ghost, marks, tints, past, joinedInto);
  /** What steps aside when the view turns goes apart, so the rest is not joined again for it. */
  const shell = new Batch(THREE, joinedInto);
  const rest = new Batch(THREE, joinedInto);

  const pieces = new Map<string, Piece>();
  const materials = new MaterialShelf(THREE, renderer, options.textureSize ?? 512);
  let shown: { plan: PlanDoc; scene: SceneDoc; phase: Phase } | undefined;
  let spaces: SpaceInfo[] = [];
  let standing: SpaceInfo | undefined;
  let pose: Pose | undefined;
  /** The last whole view given. While the person does not move it, it follows the size of the screen. */
  let whole: Pose | undefined;
  /** It was told from where to look before having a plan: the first one does not change that. */
  let led = false;
  let selected: readonly string[] = [];
  let tinted: ReadonlyMap<string, number> = new Map();
  let echoes: Piece[] = [];
  let proposed = new Set<string>();
  /** What is drawn for the proposal: in blue what would be there, in red what would go. */
  let ghosts: Piece[] = [];
  /** The ones that only change of finish: they step aside like the piece they stand for. */
  let dressed: Piece[] = [];
  /** Pieces shown with their own file of the library. The drawn ones stay under, only to be touched. */
  let stands = new Map<string, Stand>();
  let ghostStands = new Map<string, Stand>();
  let proposal: { readonly plan: PlanDoc; readonly scene: SceneDoc } | undefined;
  const stock = new Stock(() => restand());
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
    join();
    renderer.render(world, camera);
    options.onView?.();
  };
  const SHELL = new Set(["wall", "opening", "ceiling"]);
  const join = (): void => {
    const all = [...pieces.values(), ...ghosts];
    shell.update(all.filter(({ solid }) => SHELL.has(solid.entity_type)));
    rest.update(all.filter(({ solid }) => !SHELL.has(solid.entity_type)));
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
  let ceiling = false;
  let hidden = "";
  const openUp = (eye: Vec): void => {
    const outside = pose?.mode === "around";
    let now = `${outside ? "out" : "in"} ${ceiling}`;
    for (const { solid, mesh, edges } of pieces.values()) {
      const hide = solid.entity_type === "ceiling" ? !ceiling : outside && inTheWay(solid, eye);
      const gone = proposed.has(solid.id);
      const own = stands.has(solid.entity);
      mesh.visible = !hide && !gone && !own;
      if (!mesh.visible) now += `,${solid.id}`;
      // From outside the ceiling lets the sun in: shadows show how things stand on the floor.
      if (solid.entity_type === "ceiling") mesh.castShadow = !outside && ceiling;
      edges.visible = (!hide && !own) || solid.entity_type === "wall";
      edges.material = lineOf(solid, hide || gone);
    }
    for (const [entity, { shape }] of stands) {
      shape.visible = !isProposed(entity);
      if (!shape.visible) now += `,${entity}`;
    }
    for (const { solid, mesh, edges } of dressed) {
      const hide = outside && inTheWay(solid, eye);
      const own = ghostStands.has(solid.entity);
      mesh.visible = !hide && !own;
      if (!mesh.visible) now += `,+${solid.id}`;
      edges.visible = mesh.visible || (!own && solid.entity_type === "wall");
      edges.material = hide ? lines.faint : lines.proposal;
    }
    // A piece that steps aside takes its colour with it; its edges stay.
    for (const mark of tints.children) {
      const own = pieces.get(mark.name);
      if (own !== undefined) mark.visible = own.mesh.visible || stands.has(own.solid.entity);
    }
    for (const { solid, mesh } of echoes) mesh.visible = !(outside && inTheWay(solid, eye));
    // A wall that steps aside stops making shadow.
    if (now !== hidden) renderer.shadowMap.needsUpdate = true;
    hidden = now;
  };
  const fronts = new Map<string, { at: Vec; out: Vec }>();
  const inTheWay = (solid: Solid, eye: Vec): boolean => {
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
      const material = paint ?? glowOf(solid) ?? materials.get(patch.material, stateOf(solid));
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
  /** The side of a lamp that shines, with its colour. */
  const glows = new Map<number, Object3>();
  const glowOf = (solid: Solid): Object3 | undefined => {
    if (solid.entity_type !== "light" || !solid.id.endsWith(GLOW)) return undefined;
    const light = shown?.plan.lights?.[solid.entity];
    if (light === undefined || light.off) return undefined;
    const known = glows.get(light.kelvin);
    if (known !== undefined) return known;
    const [r, g, b] = lampColour(light.kelvin);
    const top = Math.max(r, g, b);
    const made = new THREE.MeshBasicMaterial({
      color: new THREE.Color(r / top, g / top, b / top),
      toneMapped: false,
    });
    glows.set(light.kelvin, made);
    return made;
  };
  const stateOf = (solid: Solid): "normal" | "removed" =>
    solid.state === "demolish" && shown?.phase === "works" ? "removed" : "normal";
  const drop = (piece: Piece): void => {
    piece.mesh.removeFromParent();
    piece.edges.removeFromParent();
    piece.mesh.geometry.dispose();
    piece.edges.geometry.dispose();
  };

  const seen = (solids: readonly Solid[]): readonly Solid[] =>
    options.noFloor ? solids.filter((solid) => solid.entity_type !== "floor") : solids;

  const show: Viewer["show"] = (plan, scene, { phase = shown?.phase ?? "design" } = {}) => {
    const started = performance.now();
    clearProposal();
    const empty = pieces.size === 0;
    shown = { plan, scene, phase };
    const raised = planSolids(plan, { phase });
    const { warnings } = raised;
    const solids = seen(raised.solids);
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
    const zones = JSON.stringify(plan.zones ?? {});
    for (const solid of solids) {
      // Surfaces of a space depend on its outline: that is where the tiles start.
      const around = ["wall", "floor", "ceiling"].includes(solid.entity_type)
        ? outlines + (solid.entity_type === "floor" ? zones : "")
        : "";
      const { hash, state, look, material = "" } = solid;
      const key = [hash, state, look, material, phase, looks, around].join("|");
      const old = pieces.get(solid.id);
      if (old?.key === key) continue;
      if (old !== undefined) drop(old);
      const piece = { ...build(solid, solidPatches(solid, scene, context)), key };
      pieces.set(solid.id, piece);
      model.add(piece.mesh, piece.edges);
    }
    clearStands(stands);
    stands = standUp(ready(plan, solids), model, scene);
    findFronts(plan);
    stats.entities = new Set(solids.map((s) => s.entity)).size;
    stats.triangles = [...pieces.values()].reduce((n, p) => n + (p.ranges.at(-1)?.until ?? 0), 0);
    stats.lastShowMs = performance.now() - started;
    if (standing !== undefined) standing = spaces.find((s) => s.id === standing?.id);
    // With nothing drawn before, the person was looking at nowhere.
    if (pose === undefined || (empty && !led)) home();
    else light();
    led = false;
    tint();
    select(selected.filter((id) => entityPieces(id).length > 0));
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
      const { colour, power } = lightOf(space);
      const lamp = new THREE.PointLight(colour, 2.6 * power, 0, 1.6);
      lamp.position.set(c.x, (space.floor_z + space.height * 0.62) / 1000, c.z);
      // Only the lamp of the space the person is in: each one costs six shadow maps.
      lamp.castShadow = pose?.mode === "inside" && standing?.id === space.id;
      lamp.shadow.mapSize.set(1024, 1024);
      lamp.shadow.bias = -0.002;
      lamp.shadow.radius = 4;
      lamps.add(lamp);
    }
  };

  /** One light for the whole space, with the colour of its lamps. Off, it can still be seen. */
  const lightOf = ({ inside }: SpaceInfo): { colour: Object3; power: number } => {
    const own = Object.values(shown?.plan.lights ?? {}).filter((l) =>
      insidePolygon(l.position, inside),
    );
    const lit = own.filter((l) => !l.off);
    const colour = new THREE.Color(0xfff6ea);
    if (lit.length > 0) {
      colour.setRGB(...lampColour(lit.reduce((sum, l) => sum + l.kelvin, 0) / lit.length));
    }
    return { colour, power: own.length > 0 && lit.length === 0 ? 0.25 : 1 };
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

  /** What is being thrown away in the works is drawn in red, not as it is. */
  const ready = (plan: PlanDoc, solids: readonly Solid[]): Standing[] =>
    stock
      .stand(plan, solids)
      .filter(
        ({ entity }) => shown?.phase !== "works" || plan.equipment[entity]?.state !== "demolish",
      );
  /** Puts the files in their place, over the drawn pieces. */
  const paints = new Paints((material) => materials.get(material, "normal"));
  /** `paint` is for what changes of place. Without it, each file has its own look or its finish. */
  const standUp = (
    found: readonly Standing[],
    where: Object3,
    scene: SceneDoc,
    paint?: (entity: string) => Object3 | undefined,
  ) =>
    new Map(
      found.map((standing): [string, Stand] => {
        const changed = paint?.(standing.entity);
        const shape = changed
          ? placedCopy(standing, changed)
          : placedCopy(standing, paints.of(scene, standing.entity), true);
        where.add(shape);
        return [standing.entity, { shape, outline: outlineFor(standing) }];
      }),
    );
  /** The box around a file: its own edges would be thousands. */
  const outlineFor = ({ bounds: { min, max }, matrix }: Standing): Object3 => {
    const [w, h, d] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    const around = new THREE.BoxGeometry(w, h, d);
    around.translate((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    around.applyMatrix4(new THREE.Matrix4().fromArray(matrix));
    const outline = new THREE.EdgesGeometry(around, 25);
    around.dispose();
    return outline;
  };
  const clearStands = (gone: Map<string, Stand>): void => {
    for (const { shape, outline } of gone.values()) {
      shape.removeFromParent();
      outline.dispose();
    }
    gone.clear();
  };
  const isProposed = (entity: string): boolean => {
    for (const { solid } of pieces.values()) {
      if (solid.entity === entity && proposed.has(solid.id)) return true;
    }
    return false;
  };
  /** A file arrived, or there are others: what was drawn is looked at again. */
  const restand = (): void => {
    if (shown === undefined) return;
    clearStands(stands);
    const solids = [...pieces.values()].map((piece) => piece.solid);
    stands = standUp(ready(shown.plan, solids), model, shown.scene);
    renderer.shadowMap.needsUpdate = true;
    tint();
    if (proposal === undefined) select(selected);
    else propose(proposal.plan, proposal.scene);
  };

  const clearProposal = (): void => {
    clearStands(ghostStands);
    proposal = undefined;
    for (const piece of ghosts) drop(piece);
    ghosts = [];
    dressed = [];
    proposed = new Set();
  };

  const propose: Viewer["propose"] = (plan, scene = shown?.scene) => {
    clearProposal();
    if (plan === undefined || shown === undefined || scene === undefined) {
      select(selected);
      return [];
    }
    proposal = { plan, scene };
    const solids = seen(planSolids(plan, { phase: shown.phase }).solids);
    const context = patchContext(plan, shown.phase);
    const after = new Map(solids.map((s) => [s.id, s]));
    const entities = new Set<string>();
    const same = (a: Solid | undefined, b: Solid | undefined): boolean =>
      a !== undefined && b !== undefined && a.hash === b.hash && a.state === b.state;
    const before = new Map([...pieces.values()].map((p) => [p.solid.id, p.solid]));
    for (const { solid } of pieces.values()) {
      const next = after.get(solid.id);
      if (same(next, solid)) continue;
      if (outlineOnly(solid, after)) continue;
      proposed.add(solid.id);
      entities.add(solid.entity);
      if (next !== undefined) continue;
      const gone = build(solid, solidPatches(solid, shown.scene, context), removedPaint);
      gone.edges.material = lines.removed;
      ghost.add(gone.mesh, gone.edges);
      ghosts.push(gone);
    }
    /** What changes of place or of shape, and not only of finish. */
    const moved = new Set<string>();
    const finishes = (of: SceneDoc, { zones }: PlanDoc): string =>
      JSON.stringify([of.materials, zones ?? {}]);
    const sameFinishes = finishes(scene, plan) === finishes(shown.scene, shown.plan);
    for (const solid of solids) {
      const old = pieces.get(solid.id);
      const still = same(old?.solid, solid) || outlineOnly(solid, before);
      if (still && (sameFinishes || old === undefined)) continue;
      const patches = solidPatches(solid, scene, context);
      if (still) {
        if (looksOf(patches) === looksOf(old?.ranges.map((r) => r.patch) ?? [])) continue;
        proposed.add(solid.id);
      } else moved.add(solid.entity);
      entities.add(solid.entity);
      const made = build(solid, patches, still ? undefined : ghostPaint);
      made.edges.material = lines.proposal;
      ghost.add(made.mesh, made.edges);
      ghosts.push(made);
      if (still) dressed.push(made);
    }
    const placed = ready(plan, solids).filter(({ entity }) => entities.has(entity));
    ghostStands = standUp(placed, ghost, scene, (entity) =>
      moved.has(entity) ? ghostPaint : undefined,
    );
    const staying = new Set(solids.map((solid) => solid.entity));
    const leaving = ready(shown.plan, [...before.values()]).filter(
      ({ entity }) => entities.has(entity) && !staying.has(entity),
    );
    for (const [entity, stand] of standUp(leaving, ghost, scene, () => removedPaint)) {
      ghostStands.set(entity, stand);
    }
    for (const { solid, mesh, edges } of ghosts) {
      mesh.visible = edges.visible = !ghostStands.has(solid.entity);
    }
    select(selected);
    return [...entities];
  };

  /** What a piece looks like: which finish each part has, and how it is laid. */
  const looksOf = (patches: readonly Patch[]): string =>
    patches
      .map(({ face, material, position, uv }) => [
        face,
        material.key,
        position.length,
        ...uv.slice(0, 6).map((n) => Math.round(n * 1e3)),
      ])
      .join("|");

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
  const clearTints = (): void => {
    for (const mark of tints.children) mark.material.dispose();
    tints.clear();
  };
  /** Over the drawn shape or, when the piece shows its own file, only the box around it. */
  const tint = (): void => {
    clearTints();
    for (const [entity, colour] of tinted) {
      const line = (shape: Object3): void => {
        const material = new THREE.LineBasicMaterial({ color: colour, depthTest: false });
        const edges = new THREE.LineSegments(shape, material);
        edges.renderOrder = 1;
        tints.add(edges);
      };
      const stand = stands.get(entity);
      for (const { solid, mesh, edges } of pieces.values()) {
        if (solid.entity !== entity) continue;
        const skin = new THREE.MeshBasicMaterial({
          color: colour,
          transparent: true,
          opacity: 0.4,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        });
        const over = new THREE.Mesh(mesh.geometry, skin);
        over.name = solid.id;
        tints.add(over);
        if (stand === undefined) line(edges.geometry);
      }
      if (stand !== undefined) line(stand.outline);
    }
  };
  const clearEcho = (): void => {
    for (const piece of echoes) {
      for (const paint of piece.mesh.material) paint.dispose();
      piece.edges.material.dispose();
      drop(piece);
    }
    echoes = [];
  };
  const echo: Viewer["echo"] = (plan, colours = new Map()) => {
    clearEcho();
    if (plan !== undefined && shown !== undefined) {
      const { phase } = shown;
      const scene = sceneOf(plan);
      const context = patchContext(plan, phase);
      for (const solid of planSolids(plan, { phase }).solids) {
        const colour = colours.get(solid.entity);
        if (colour === undefined) continue;
        const skin = new THREE.MeshBasicMaterial({
          color: colour,
          transparent: true,
          opacity: 0.16,
          depthWrite: false,
        });
        const piece = build(solid, solidPatches(solid, scene, context), skin);
        piece.edges.material = new THREE.LineBasicMaterial({
          color: colour,
          transparent: true,
          opacity: 0.6,
        });
        past.add(piece.mesh, piece.edges);
        echoes.push(piece);
      }
    }
    redraw();
  };
  const select: Viewer["select"] = (entities) => {
    selected = entities === undefined ? [] : typeof entities === "string" ? [entities] : entities;
    marks.clear();
    selected.forEach(mark);
    redraw();
  };
  const mark = (entity: string): void => {
    const own = ghostStands.get(entity) ?? (isProposed(entity) ? undefined : stands.get(entity));
    if (own !== undefined) {
      const outline = new THREE.LineSegments(own.outline, lines.selected);
      outline.renderOrder = 2;
      marks.add(outline);
    } else {
      for (const { mesh, edges } of entityPieces(entity)) {
        const over = new THREE.Mesh(mesh.geometry, glow);
        const outline = new THREE.LineSegments(edges.geometry, lines.selected);
        outline.renderOrder = 2;
        marks.add(over, outline);
      }
    }
  };

  // --- Camera ---

  // From the size of the container: the first model can arrive before the camera knows it.
  const wholeView = (): Pose =>
    homePose(box(), FOV, container.clientWidth / container.clientHeight || 1);
  const home = (): void => {
    standing = undefined;
    ceiling = false;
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
    ceiling = true;
    pose = insidePose(outlineOf(space), space.floor_z / 1000, space.height / 1000);
    camera.fov = 62;
    camera.updateProjectionMatrix();
    light();
    redraw();
  };
  const lookFrom: Viewer["lookFrom"] = ({ position, target, fov_deg }) => {
    ceiling = true;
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
  const spotOf = (event: PointerEvent): { x: number; y: number } => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const look = (): Look => ({
    ...eyeOf(pose ?? wholeView()),
    fov_deg: camera.fov,
    width: container.clientWidth,
    height: container.clientHeight,
  });
  /** What the hand took, by which place, and whether it already moved. */
  let carried: { entity: string; by: number; grip: Grip; moved: boolean } | undefined;
  const letGo = (kind: "drop" | "cancel"): void => {
    const was = carried;
    carried = undefined;
    if (was?.moved) options.onCarry?.({ kind, entity: was.entity });
  };
  /** The stroke on its way. */
  let stroke: { by: number; path: Spot[] } | undefined;
  /** What was being drawn is not a stroke any more. */
  const dropStroke = (): void => {
    if (stroke !== undefined) options.onInk?.([]);
    stroke = undefined;
  };
  /** More than a tap that trembled. */
  const isLong = (path: readonly Spot[]): boolean =>
    path.some((p) => Math.hypot(p.x - (path[0] as Spot).x, p.y - (path[0] as Spot).y) > 8);
  const down = (event: PointerEvent): void => {
    canvas.setPointerCapture(event.pointerId);
    const { x, y } = spotOf(event);
    const touch = touchOf(event);
    const pen = touch.type === "pen";
    const draws = options.mayDraw?.(touch.type) === true && !touch.slide;
    if (options.onStroke && (pen || draws)) {
      dropStroke();
      stroke = { by: event.pointerId, path: [{ x, y }] };
      // The mouse that draws does not turn the view. The pencil never does.
      if (!pen) return;
    }
    // The pencil takes over what the hand that rests on the glass had taken.
    const open = fingers.held === undefined || touch.type === "pen";
    const free = options.mayCarry && open && !touch.slide;
    const hit = free ? pickAt(x, y) : undefined;
    const takes = hit !== undefined && options.mayCarry?.(hit, event.pointerType) === true;
    fingers.start(touch, takes);
    if (carried !== undefined && fingers.held !== carried.by) letGo("cancel");
    if (hit === undefined || fingers.held !== event.pointerId) return;
    const { point } = hit;
    const at = { x: point.x / 1000, y: point.z / 1000, z: point.y / 1000 };
    const grip = gripAt(at, rayAt(x, y, look()));
    carried = { entity: hit.entity_id, by: event.pointerId, grip, moved: false };
  };
  const move = (event: PointerEvent): void => {
    if (stroke?.by === event.pointerId) {
      stroke.path.push(spotOf(event));
      if (carried === undefined && isLong(stroke.path)) options.onInk?.(stroke.path);
    }
    const gesture = fingers.move(touchOf(event));
    if (gesture === undefined || pose === undefined) return;
    if (gesture.kind === "carry") {
      if (carried === undefined) return;
      const { x, y } = spotOf(event);
      const by = slideOf(carried.grip, rayAt(x, y, look()));
      if (by === null) return;
      carried.moved = true;
      options.onCarry?.({ kind: "move", entity: carried.entity, by });
      return;
    }
    const { dx, dy } = gesture;
    if (gesture.kind === "turn") pose = rotate(pose, dx, dy);
    else pose = pan(pose, dx, dy, perPixel());
    if (gesture.kind === "pinch") {
      pose = zoom(pose, gesture.scale, standing && outlineOf(standing));
    }
    redraw();
  };
  const up = (event: PointerEvent): void => {
    const cancelled = event.type === "pointercancel";
    const holding = fingers.held === event.pointerId;
    const drawn = stroke?.by === event.pointerId ? stroke.path : undefined;
    if (drawn) dropStroke();
    const ended = fingers.end(touchOf(event), cancelled);
    const long = drawn !== undefined && isLong(drawn);
    const marked = long && !cancelled && options.onStroke?.(drawn, holding) === true;
    if (holding) letGo(cancelled || marked ? "cancel" : "drop");
    // The mouse that draws is not one of the fingers: its tap is told apart here.
    const tapped = ended || (drawn !== undefined && !long && !cancelled);
    if (!tapped) return;
    const { x, y } = spotOf(event);
    options.onPick?.(pickAt(x, y));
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
  ray.layers.enable(UNDRAWN);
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
    // The drawn shape under a file is what is touched: a finger does not need every screw.
    const seen = seenPieces().filter(
      (p) => p.mesh.visible || stands.has(p.solid.entity) || ghostStands.has(p.solid.entity),
    );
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

  const enclosed: Viewer["enclosed"] = (loop) => {
    const seen = new Map<string, number>();
    const places = placesIn(loop);
    const hits = places.map((p) => pickAt(p.x, p.y));
    for (const hit of hits) {
      if (hit) seen.set(hit.entity_id, (seen.get(hit.entity_id) ?? 0) + 1);
    }
    const from = look();
    const all = [...seen].map(([id, times]): Candidate => {
      const shapes = entityPieces(id);
      const spots = shapes.flatMap(({ mesh }) => {
        const { array } = mesh.geometry.getAttribute("position") as { array: Float32Array };
        return Array.from({ length: array.length / 3 }, (_, i) =>
          screenPoint(
            {
              x: array[i * 3] as number,
              y: array[i * 3 + 1] as number,
              z: array[i * 3 + 2] as number,
            },
            from,
          ),
        );
      });
      // Part of it is behind the person: it cannot have been gone around.
      const whole = spots.length > 0 && spots.every((spot) => spot !== null);
      return {
        id,
        type: shapes[0]?.solid.entity_type ?? "opening",
        inside: whole ? insideShare(hullOf(spots as Spot[]), loop) : 0,
        seen: times,
      };
    });
    const ids = goneAround(all);
    if (ids.length > 1) return { ids };
    const one = ids[0] ?? mostlyOn(all, places.length)?.id;
    // The place nearest to the middle where it is seen.
    const middle = {
      x: places.reduce((sum, p) => sum + p.x, 0) / places.length,
      y: places.reduce((sum, p) => sum + p.y, 0) / places.length,
    };
    const away = (i: number): number => {
      const p = places[i] as Spot;
      return Math.hypot(p.x - middle.x, p.y - middle.y);
    };
    const nearest = hits
      .map((hit, i) => ({ hit, i }))
      .filter(({ hit }) => hit !== undefined && hit.entity_id === one)
      .toSorted((a, b) => away(a.i) - away(b.i))[0]?.hit;
    if (one === undefined || nearest === undefined) return { ids: [] };
    // All of it was gone around: it is not about the part that happens to be in the middle.
    const { entity_id, point } = nearest;
    return { ids: [one], hit: ids.length > 0 ? { entity_id, point } : nearest };
  };

  return {
    show,
    enclosed,
    useModels: (models) => {
      if (stock.use(models)) restand();
    },
    propose,
    select,
    highlight: (colours) => {
      tinted = colours;
      tint();
      redraw();
    },
    echo,
    follow: ({ stance }) => {
      if (stance === undefined || stance.pose === pose) return;
      pose = stance.pose;
      whole = undefined;
      led = pieces.size === 0;
      if (standing?.id !== stance.space) {
        standing = spaces.find((space) => space.id === stance.space);
        if (shown !== undefined) light();
      }
      camera.fov = stance.fov;
      camera.updateProjectionMatrix();
      redraw();
    },
    get stance() {
      return pose === undefined ? undefined : { pose, fov: camera.fov, space: standing?.id };
    },
    home,
    enter,
    lookFrom,
    showCeiling: (on) => {
      ceiling = on;
      redraw();
    },
    get ceilingShown() {
      return ceiling;
    },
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
      const here = entityPieces(entity);
      const seen = here.length > 0 ? here : echoes.filter(({ solid }) => solid.entity === entity);
      for (const { mesh } of seen) around.expandByObject(mesh);
      if (around.isEmpty() || pose === undefined) return null;
      const { clientWidth: width, clientHeight: height } = container;
      return screenBox(around, { ...eyeOf(pose), fov_deg: camera.fov, width, height });
    },
    toScreen: ({ x, y, z }) => screenPoint({ x: x / 1000, y: z / 1000, z: y / 1000 }, look()),
    slide: (point, from, to) => {
      const at = { x: point.x / 1000, y: point.z / 1000, z: point.y / 1000 };
      const seen = look();
      const grip = gripAt(at, rayAt(from.x, from.y, seen));
      const [a, b] = [from, to].map((p) => slideOf(grip, rayAt(p.x, p.y, seen)));
      return a && b ? { x: b.x - a.x, y: b.y - a.y } : null;
    },
    floorAt: (x, y) => floorAt(rayAt(x, y, look())),
    rest: (on) => {
      fingers.rest(on);
      if (on) letGo("cancel");
    },
    dropCarry: () => {
      const had = carried !== undefined;
      fingers.release();
      letGo("cancel");
      return had;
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
      clearTints();
      clearEcho();
      clearStands(stands);
      stock.dispose();
      shell.clear();
      rest.clear();
      for (const piece of pieces.values()) drop(piece);
      pieces.clear();
      for (const made of [
        ...glows.values(),
        glow,
        ghostPaint,
        removedPaint,
        ...Object.values(lines),
      ])
        made.dispose();
      paints.dispose();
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
  add(14, 14, 0xffffff, 1, (m) => {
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
