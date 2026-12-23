import type { PlanDoc, View } from "@arquiagent/plan-contract";
import {
  CHROME,
  GLOW,
  insidePolygon,
  type Lamp,
  LAMP_KINDS,
  lampArea,
  lampRadiance,
  lampRect,
  lampSolids,
  patchContext,
  type Phase,
  placedLamps,
  planSolids,
  type SceneDoc,
  type Solid,
  solidPatches,
  type SpaceInfo,
  spacesOf,
} from "@arquiagent/scene-core";
import * as THREE from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";

import { brightness, isRight, nextExposure } from "./exposure.ts";
import { Film } from "./film.ts";
import { Fingers, type Touch } from "./fingers.ts";
import { watchLoss } from "./loss.ts";
import { eyeOf, pan, type Pose, rotate, roomy, type Vec, zoom } from "./orbit.ts";
export type { Lens, Shot } from "./photographer.ts";
import { fovOf, type Lens, type Room, type Shot, shotsOf, type Thing } from "./photographer.ts";
import { RealMaterials } from "./real-materials.ts";
import { type Models, Paints, placedCopy, Stock } from "./stock.ts";

/**
 * The plan as it will look: real materials, the light of a cloudy patio through the windows and the
 * panels of the ceiling. It is seen from where a person stands, with the lens of a photographer. No
 * colour filters: the only curve is AgX, which keeps the colours of the finishes honest.
 */
export interface StudioOptions {
  readonly container: HTMLElement;
  /** Address of the folder with the sky and the photographed surfaces. */
  readonly files: string;
  readonly onStopped?: (stopped: boolean) => void;
  /** The person moved: the picture is no longer one of the offered views. */
  readonly onMoved?: () => void;
  /** The offered views, every time the plan is drawn. None: there is no closed room to stand in. */
  readonly onShots?: (shots: readonly Shot[]) => void;
  /** It went to one of them. */
  readonly onLook?: (shot: Shot) => void;
}

export interface StudioCamera {
  readonly position: Vec;
  readonly target: Vec;
  readonly lens: number;
}

export interface Studio {
  /** Draws the plan. Called again with every change of the model. */
  show(plan: PlanDoc, scene: SceneDoc, options?: { phase?: Phase }): void;
  /** The 3D files of the library. Until each one arrives, its piece keeps the drawn shape. */
  useModels(models: Models): void;
  /** Waits for those files. `false`: a piece stays with its drawn shape. */
  filesReady(): Promise<boolean>;
  look(shot: Shot): void;
  setLens(lens: Lens): void;
  camera(): StudioCamera;
  view(): Extract<View, { kind: "scene" }>;
  /** Everything the photo needs, copied now: what happens here later does not touch it. */
  still(): Still;
  /** The live view as a picture, for the devices that cannot follow the light ray by ray. */
  picture(
    size: number,
    from?: StudioCamera,
  ): Promise<{ image: Blob; width: number; height: number }>;
  dispose(): void;
}

export interface Still {
  /** The sky may still be on its way. */
  readonly ready: Promise<void>;
  dispose(): void;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly aspect: number;
  readonly exposure: number;
}

/** How much brighter than the photograph of the sky the day is, next to the panels of the ceiling. */
const SKY = 7;
/** The lens moves down inside the camera, not the camera: more counter, less ceiling, straight walls. */
const SHIFT = 0.07;
const SHADOWS = 4;
const MOST_LAMPS = 8;

export function createStudio(options: StudioOptions): Studio {
  const { container, files } = options;
  const renderer = new THREE.WebGLRenderer({ antialias: false });
  renderer.setPixelRatio(Math.min(1.75, window.devicePixelRatio || 1));
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const canvas = renderer.domElement;
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none";
  container.append(canvas);

  const world = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 200);
  const model = new THREE.Group();
  /** Copies of the files of the library: their shapes belong to the stock. */
  const brought = new THREE.Group();
  const lamps = new THREE.Group();
  const bulbs = new THREE.Group();
  world.add(model, brought, lamps, bulbs);

  const film = new Film(renderer);

  let gone = false;
  let frame = 0;
  let sky: THREE.DataTexture | undefined;
  let probe: THREE.WebGLRenderTarget | undefined;
  let probed: string | undefined;
  let shown: { plan: PlanDoc; scene: SceneDoc; phase: Phase } | undefined;
  let spaces: SpaceInfo[] = [];
  let rooms: Room[] = [];
  let pose: Pose | undefined;
  let lens: number = 24;
  let dim = true;

  const redraw = (): void => {
    if (frame === 0 && !gone) frame = requestAnimationFrame(render);
  };
  /** Files arrive one by one: each one changes the light a little. */
  const relight = (): void => {
    probed = undefined;
    dim = true;
    redraw();
  };
  const materials = new RealMaterials(renderer, files, 1024, relight);

  const skyReady = new HDRLoader().loadAsync(`${files}/patio.hdr`).then((texture) => {
    if (gone) return texture.dispose();
    texture.mapping = THREE.EquirectangularReflectionMapping;
    sky = texture;
    world.background = texture;
    world.backgroundIntensity = SKY;
    relight();
  });
  // Without the sky there is still the light of the panels.
  skyReady.catch(() => undefined);

  const aspect = (): number => container.clientWidth / container.clientHeight || 1.5;
  const aim = (lookingAt: THREE.PerspectiveCamera, ratio: number): void => {
    if (pose === undefined) return;
    const { position, target } = eyeOf(pose);
    lookingAt.position.set(position.x, position.y, position.z);
    lookingAt.lookAt(target.x, target.y, target.z);
    lookingAt.aspect = ratio;
    lookingAt.fov = fovOf(lens, ratio);
    lookingAt.setViewOffset(1000 * ratio, 1000, 0, 1000 * SHIFT, 1000 * ratio, 1000);
    lookingAt.updateProjectionMatrix();
    lookingAt.updateMatrixWorld();
  };

  const render = (): void => {
    frame = 0;
    if (pose === undefined) return;
    lightUp();
    aim(camera, aspect());
    film.render(world, camera);
    if (dim) meter();
  };

  // --- Exposure ---

  const small = document.createElement("canvas");
  [small.width, small.height] = [48, 32];
  const pixels = small.getContext("2d", { willReadFrequently: true });
  /** Only when the light changes or a view is chosen: walking around must not make it breathe. */
  const meter = (): void => {
    dim = false;
    if (pixels === null) return;
    for (let i = 0; i < 6; i += 1) {
      pixels.drawImage(canvas, 0, 0, small.width, small.height);
      const seen = brightness(pixels.getImageData(0, 0, small.width, small.height).data);
      if (isRight(seen)) return;
      renderer.toneMappingExposure = nextExposure(renderer.toneMappingExposure, seen);
      film.render(world, camera);
    }
  };

  // --- Light ---

  /**
   * What the room gives back to itself: seen from its middle, it lights its corners and is reflected
   * in the steel. Without this everything would shine with the light of a patio that has no walls.
   */
  const lightUp = (): void => {
    const here = roomAt();
    if (here === undefined || probed === here.name) return;
    probed = here.name;
    renderer.shadowMap.needsUpdate = true;
    const cube = new THREE.WebGLCubeRenderTarget(256, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    const eye = new THREE.CubeCamera(0.05, 100, cube);
    const at = middleOf(here);
    eye.position.set(at.x, here.floor + here.height * 0.55, at.z);
    const mapping = new THREE.PMREMGenerator(renderer);
    const curve = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    // Three times: light goes from the lamp to the floor, to the wall and to the counter.
    world.environment = null;
    // The panels already light the room as lamps, with their shadows: here they would count twice.
    lamps.visible = false;
    for (let bounce = 0; bounce < 3; bounce += 1) {
      eye.update(renderer, world);
      const next = mapping.fromCubemap(cube.texture);
      probe?.dispose();
      probe = next;
      world.environment = next.texture;
    }
    lamps.visible = true;
    renderer.toneMapping = curve;
    mapping.dispose();
    cube.dispose();
  };

  const roomAt = (): Room | undefined => {
    if (pose === undefined) return rooms[0];
    const { anchor } = pose;
    return rooms.find((room) => roomy(anchor, room.outline, 0)) ?? rooms[0];
  };

  /** The side of a lamp that shines, one for each brightness and colour. */
  const glows = new Map<string, THREE.Material>();
  const glowOf = (lamp: Lamp): THREE.Material => {
    const [r, g, b] = lampRadiance(lamp);
    const key = [r, g, b].map((c) => c.toFixed(2)).join(" ");
    const known = glows.get(key);
    if (known !== undefined) return known;
    const on = lamp.lumens > 0;
    const made = new THREE.MeshStandardMaterial({
      color: on ? 0x000000 : 0xe8e8e6,
      emissive: new THREE.Color(r, g, b),
      roughness: 0.5,
    });
    glows.set(key, made);
    return made;
  };
  const hangLamps = (solids: readonly Solid[]): void => {
    empty(lamps);
    for (const child of bulbs.children) (child as THREE.SpotLight).dispose?.();
    bulbs.clear();
    if (shown === undefined) return;
    const { plan, scene, phase } = shown;
    const from = pose?.anchor ?? middleOf(rooms[0] ?? NOWHERE);
    const eye = { x: from.x * 1000, y: from.z * 1000 };
    const here = spaces.find((s) => insidePolygon(eye, s.inside))?.id;
    const away = (lamp: Lamp): number => (lamp.space === here ? 0 : 1);
    const placed = placedLamps(plan, solids, spaces, eye).sort((a, b) => away(a) - away(b));
    const context = patchContext(plan, phase);
    placed.forEach((lamp, i) => {
      for (const solid of lampSolids(lamp, lamp.id ?? `lamp-${i}`)) {
        const glow = solid.id.endsWith(GLOW);
        const mesh = meshOf(solid, solidPatches(solid, scene, context), (m) =>
          glow ? glowOf(lamp) : materials.get(m),
        );
        mesh.castShadow = false;
        lamps.add(mesh);
      }
    });
    const lit = placed.filter((lamp) => lamp.lumens > 0);
    const flux = (all: readonly Lamp[]): number => all.reduce((sum, l) => sum + l.lumens, 0);
    // The ones that do not fit lend their light to the ones that do.
    const share = flux(lit) / (flux(lit.slice(0, MOST_LAMPS)) || 1);
    lit.slice(0, MOST_LAMPS).forEach((lamp, i) => {
      const { center } = lampRect(lamp);
      const [x, y, z] = center;
      const half = (LAMP_KINDS[lamp.kind].spread_deg * Math.PI) / 360;
      const bulb = new THREE.SpotLight(
        new THREE.Color(...lampRadiance(lamp)),
        // The same light in a narrower beam is stronger in the middle.
        (lampArea(lamp) * share) / Math.sin(half) ** 2,
        0,
        Math.min(1.35, half),
        1,
        2,
      );
      bulb.position.set(x, y - 0.03, z);
      bulb.target.position.set(x, y - 2, z);
      bulb.castShadow = i < SHADOWS;
      bulb.shadow.mapSize.set(1024, 1024);
      bulb.shadow.bias = -0.0006;
      bulb.shadow.normalBias = 0.02;
      bulb.shadow.radius = 5;
      bulbs.add(bulb, bulb.target);
    });
  };

  // --- The plan ---

  const paints = new Paints((material) => materials.get(material));
  const stock = new Stock(() => {
    if (shown !== undefined) draw();
  });
  /** The pieces on their own: a file that arrives does not move the person. */
  const draw = (): Map<string, THREE.Box3> => {
    empty(model);
    brought.clear();
    const things = new Map<string, THREE.Box3>();
    if (shown === undefined) return things;
    const { plan, scene, phase } = shown;
    const { solids } = planSolids(plan, { phase, services: false });
    const context = patchContext(plan, phase);
    const standing = stock.stand(plan, solids);
    const own = new Set(standing.map(({ entity }) => entity));
    for (const solid of solids) {
      // The lamps go apart: they are the ones that shine.
      if (solid.entity_type === "light") continue;
      const mesh = meshOf(solid, solidPatches(solid, scene, context), (m) =>
        m.key === CHROME.key ? materials.chrome() : materials.get(m),
      );
      if (solid.entity_type === "equipment") {
        const box = things.get(solid.entity) ?? new THREE.Box3();
        things.set(solid.entity, box.expandByObject(mesh));
      }
      if (own.has(solid.entity)) mesh.geometry.dispose();
      else model.add(mesh);
    }
    for (const item of standing) brought.add(placedCopy(item, paints.of(scene, item.entity), true));
    relight();
    return things;
  };

  const show: Studio["show"] = (plan, scene, { phase = "design" } = {}) => {
    const first = shown === undefined;
    shown = { plan, scene, phase };
    const { solids } = planSolids(plan, { phase, services: false });
    spaces = [...spacesOf(plan, phase)];
    rooms = spaces.map((space, i) => ({
      name: space.name ?? `Recinto ${i + 1}`,
      floor: space.floor_z / 1000,
      height: space.height / 1000,
      outline: space.inside.map((p) => ({ x: p.x / 1000, z: p.y / 1000 })),
    }));
    const things = draw();
    const shots = shotsOf(rooms, [...things.values()] as Thing[]);
    options.onShots?.(shots);
    hangLamps(solids);
    const stillInside =
      pose !== undefined && rooms.some((r) => roomy(pose!.anchor, r.outline, 0.05));
    if (first || !stillInside) {
      if (shots[0] !== undefined) look(shots[0]);
    }
  };

  const poseAt = (p: Vec, t: Vec): Pose => ({
    mode: "inside",
    anchor: p,
    turn: Math.atan2(p.x - t.x, p.z - t.z),
    tilt: Math.atan2(t.y - p.y, Math.hypot(t.x - p.x, t.z - p.z)),
    distance: 1,
  });
  const look = (shot: Shot): void => {
    lens = shot.lens;
    pose = poseAt(shot.position, shot.target);
    dim = true;
    options.onLook?.(shot);
    redraw();
  };

  // --- Fingers ---

  const fingers = new Fingers();
  const touchOf = (event: PointerEvent): Touch => ({
    id: event.pointerId,
    type: event.pointerType,
    x: event.clientX,
    y: event.clientY,
    time: event.timeStamp,
    slide: (event.buttons & 2) !== 0 || event.shiftKey,
  });
  const goTo = (next: Pose): void => {
    // Out of the walls there is nothing to photograph.
    if (rooms.some((r) => roomy(next.anchor, r.outline, 0.12))) pose = next;
    else if (pose !== undefined) pose = { ...next, anchor: pose.anchor };
    options.onMoved?.();
    redraw();
  };
  const down = (event: PointerEvent): void => {
    canvas.setPointerCapture(event.pointerId);
    fingers.start(touchOf(event));
  };
  const move = (event: PointerEvent): void => {
    const gesture = fingers.move(touchOf(event));
    if (gesture === undefined || gesture.kind === "carry" || pose === undefined) return;
    if (gesture.kind === "turn") return goTo(rotate(pose, gesture.dx, gesture.dy));
    const slid = pan(pose, gesture.dx, gesture.dy, 0.004);
    goTo(gesture.kind === "pinch" ? zoom(slid, gesture.scale) : slid);
  };
  const up = (event: PointerEvent): void => {
    fingers.end(touchOf(event), event.type === "pointercancel");
  };
  const wheel = (event: WheelEvent): void => {
    event.preventDefault();
    if (pose !== undefined) goTo(zoom(pose, Math.exp(-event.deltaY * 0.0015)));
  };
  const noMenu = (event: Event): void => event.preventDefault();
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", wheel, { passive: false });
  canvas.addEventListener("contextmenu", noMenu);

  const fit = (): void => {
    const { clientWidth: w, clientHeight: h } = container;
    if (w === 0 || h === 0) return;
    renderer.setSize(w, h, false);
    film.setSize(w, h, renderer.getPixelRatio());
    redraw();
  };
  const resize = new ResizeObserver(fit);
  resize.observe(container);
  const unwatch = watchLoss(canvas, {
    onBack: relight,
    onStopped: (stopped) => options.onStopped?.(stopped),
    hidden: () => document.hidden,
  });

  const seenFrom = (): { position: Vec; target: Vec } =>
    pose === undefined
      ? { position: { x: 0, y: 1.5, z: 0 }, target: { x: 0, y: 1.5, z: -1 } }
      : eyeOf(pose);

  return {
    show,
    useModels: (models) => {
      if (stock.use(models) && shown !== undefined) draw();
    },
    filesReady: () => stock.settled(),
    look,
    setLens: (next) => {
      lens = next;
      redraw();
    },
    camera: () => ({ ...seenFrom(), lens }),
    view: () => {
      const { position, target } = seenFrom();
      return {
        kind: "scene",
        camera: {
          position: toPlan(position),
          target: toPlan(target),
          fov_deg: fovOf(lens, aspect()),
        },
      };
    },
    still: () => {
      const scene = new THREE.Scene();
      scene.add(copyOf(model), copyOf(lamps), copyOf(brought));
      const eye = new THREE.PerspectiveCamera(50, 1, 0.05, 200);
      const ratio = aspect();
      aim(eye, ratio);
      const lightIt = (): void => {
        if (sky === undefined) return;
        scene.background = scene.environment = sky;
        scene.backgroundIntensity = scene.environmentIntensity = SKY;
      };
      return {
        scene,
        camera: eye,
        aspect: ratio,
        exposure: renderer.toneMappingExposure,
        ready: skyReady.then(lightIt, lightIt),
        dispose: () => {
          scene.traverse((o) => {
            if (o instanceof THREE.Mesh) o.geometry.dispose();
          });
        },
      };
    },
    picture: (size, from) => {
      const [now, nowLens] = [pose, lens];
      if (from !== undefined) {
        pose = poseAt(from.position, from.target);
        lens = from.lens;
      }
      const ratio = aspect();
      const width = Math.round(ratio >= 1 ? size : size * ratio);
      const height = Math.round(ratio >= 1 ? size / ratio : size);
      const before = renderer.getPixelRatio();
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      film.setSize(width, height, 1);
      render();
      // Without drawing memory the canvas is blank, and a blank picture would be kept as a good one.
      const lost = renderer.getContext().isContextLost();
      // Read in the same turn it is drawn: the canvas forgets its picture afterwards.
      const flat = document.createElement("canvas");
      [flat.width, flat.height] = [width, height];
      flat.getContext("2d")?.drawImage(canvas, 0, 0);
      [pose, lens] = [now, nowLens];
      renderer.setPixelRatio(before);
      fit();
      if (lost) return Promise.reject(new Error("the drawing memory is gone"));
      return new Promise((resolve, reject) =>
        flat.toBlob(
          (image) =>
            image ? resolve({ image, width, height }) : reject(new Error("empty picture")),
          "image/jpeg",
          0.95,
        ),
      );
    },
    dispose: () => {
      gone = true;
      cancelAnimationFrame(frame);
      resize.disconnect();
      unwatch();
      empty(model);
      brought.clear();
      stock.dispose();
      empty(lamps);
      for (const child of bulbs.children) (child as THREE.SpotLight).dispose?.();
      for (const glow of glows.values()) glow.dispose();
      paints.dispose();
      materials.dispose();
      probe?.dispose();
      sky?.dispose();
      film.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}

const NOWHERE: Room = { name: "", floor: 0, height: 2.4, outline: [{ x: 0, z: 0 }] };

const toPlan = (p: Vec): { x: number; y: number; z: number } => ({
  x: p.x * 1000,
  y: p.z * 1000,
  z: p.y * 1000,
});

const middleOf = (room: Room): { x: number; y: number; z: number } => ({
  x: room.outline.reduce((sum, p) => sum + p.x, 0) / room.outline.length,
  y: room.floor + room.height / 2,
  z: room.outline.reduce((sum, p) => sum + p.z, 0) / room.outline.length,
});

type Patches = ReturnType<typeof solidPatches>;

/** One piece, with one group of triangles per finish. */
function meshOf(
  solid: Solid,
  patches: Patches,
  paint: (material: Patches[number]["material"]) => THREE.Material,
): THREE.Mesh {
  const total = patches.reduce((sum, p) => sum + p.position.length / 3, 0);
  const position = new Float32Array(total * 3);
  const normal = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  const used: THREE.Material[] = [];
  const geometry = new THREE.BufferGeometry();
  let at = 0;
  for (const patch of patches) {
    const count = patch.position.length / 3;
    position.set(patch.position, at * 3);
    normal.set(patch.normal, at * 3);
    uv.set(patch.uv, at * 2);
    const material = paint(patch.material);
    let index = used.indexOf(material);
    if (index < 0) index = used.push(material) - 1;
    geometry.addGroup(at, count, index);
    at += count;
  }
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  const mesh = new THREE.Mesh(geometry, used);
  mesh.name = solid.id;
  mesh.castShadow = solid.look !== "glass";
  mesh.receiveShadow = true;
  return mesh;
}

function empty(group: THREE.Group): void {
  for (const child of group.children) (child as THREE.Mesh).geometry.dispose();
  group.clear();
}

/** Same shapes on their own: the live view can throw its pieces away while the photo is taken. */
function copyOf(group: THREE.Group): THREE.Group {
  const copy = new THREE.Group();
  group.updateMatrixWorld(true);
  group.traverseVisible((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    const mesh = new THREE.Mesh(part.geometry.clone(), part.material);
    mesh.name = part.name;
    // Each one where it is seen, whatever it hangs from in its file.
    // The whole matrix: a turned part of a stretched file is skewed, and no turn and size say that.
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(part.matrixWorld);
    copy.add(mesh);
  });
  return copy;
}
