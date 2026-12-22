import * as THREE from "three";
import { initUNetFromURL } from "oidn-webgpu";
import { OIDNDenoiser, WebGPUPathTracer } from "three-gpu-pathtracer/webgpu";
import { AgXToneMapping, WebGPURenderer } from "three/webgpu";

import { brightness, isRight, nextExposure } from "./exposure.ts";
import type { Still } from "./studio.ts";

/**
 * The photo: the light is followed ray by ray in the graphics card of this device, with nothing
 * leaving it. The picture shows at once and gets clean little by little.
 */
export interface PhotoOptions {
  /** Where the picture is seen while it is made. */
  readonly container: HTMLElement;
  /** Address of the folder with what cleans the grain. Without it the photo keeps a fine grain. */
  readonly files?: string;
  /** Pixels of the longer side. */
  readonly size?: number;
  /** Rays per pixel. */
  readonly samples?: number;
  /** It is delivered at this point with the rays it has, unless they are too few to be cleaned. */
  readonly seconds?: number;
  readonly signal?: AbortSignal;
  /** 0 to 1. `null` while it gets ready and there is no way to know. */
  readonly onProgress?: (done: number | null) => void;
}

export interface Photo {
  readonly image: Blob;
  readonly width: number;
  readonly height: number;
  readonly samples: number;
}

/** Some devices know the word but have no card behind it. */
export async function canTakePhotos(): Promise<boolean> {
  if (!("gpu" in navigator)) return false;
  try {
    return (await navigator.gpu.requestAdapter()) !== null;
  } catch {
    return false;
  }
}

const SIZE = 1920;
const SAMPLES = 160;
/** Of the file: what it loses cannot be seen, and it weighs a tenth. */
const QUALITY = 0.95;
const SECONDS = 45;
/** With fewer rays, what cleans the grain starts to invent. */
const FEWEST = 24;
/** How many times the time it should take before giving up. */
const PATIENCE = 3;

export async function takePhoto(still: Still, options: PhotoOptions): Promise<Photo> {
  const { container, size = SIZE, samples = SAMPLES, seconds = SECONDS } = options;
  const { signal, onProgress } = options;
  const { scene, camera, aspect } = still;
  const width = Math.round(aspect >= 1 ? size : size * aspect);
  const height = Math.round(aspect >= 1 ? size / aspect : size);
  signal?.throwIfAborted();
  onProgress?.(null);

  const renderer = new WebGPURenderer({ antialias: false });
  const own: THREE.Material[] = [];
  let tracer: WebGPUPathTracer | undefined;
  let cleaner: OIDNDenoiser | undefined;
  const canvas = renderer.domElement;
  try {
    await still.ready;
    await renderer.init();
    const lost = new AbortController();
    const told = renderer.onDeviceLost.bind(renderer);
    renderer.onDeviceLost = (info) => {
      told(info);
      lost.abort(new Error("the graphics card was taken away"));
    };
    renderer.toneMapping = AgXToneMapping;
    renderer.toneMappingExposure = still.exposure;
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    canvas.style.cssText = "display:block;width:100%;height:100%;object-fit:contain";
    container.append(canvas);
    glaze(scene, own);

    tracer = new WebGPUPathTracer(renderer);
    tracer.maxBounces = 8;
    tracer.maxSamples = samples;
    tracer.dynamicLowRes = false;
    tracer.filterGlossyFactor = 0.5;
    if (options.files !== undefined && (await isThere(`${options.files}/sin-grano.tza`))) {
      cleaner = new OIDNDenoiser({
        initUNetFromURL,
        auxWeightsUrl: `${options.files}/sin-grano.tza`,
      });
      cleaner.addEventListener("error", () =>
        lost.abort(new Error("the grain could not be cleaned")),
      );
      tracer.setDenoiser(cleaner);
    }
    await tracer.setScene(scene, camera);
    signal?.throwIfAborted();
    const done = await expose(tracer, renderer, {
      samples,
      seconds,
      signal: signal ? AbortSignal.any([signal, lost.signal]) : lost.signal,
      onProgress,
    });
    const image = await blobOf(canvas, tracer);
    return { image, width, height, samples: done };
  } finally {
    cleaner?.dispose();
    tracer?.dispose();
    renderer.dispose();
    canvas.remove();
    for (const material of own) material.dispose();
  }
}

/** Without what cleans the grain the photo is delivered with it, but that has to be known first. */
const isThere = (url: string): Promise<boolean> =>
  fetch(url).then(
    (reply) => reply.ok,
    () => false,
  );

interface Exposure extends Pick<PhotoOptions, "signal" | "onProgress"> {
  readonly samples: number;
  readonly seconds: number;
}

/** Frame by frame until every pixel has its rays, setting the exposure on the way. */
function expose(
  tracer: WebGPUPathTracer,
  renderer: WebGPURenderer,
  { samples, seconds, signal, onProgress }: Exposure,
): Promise<number> {
  const small = document.createElement("canvas");
  [small.width, small.height] = [48, 32];
  const pixels = small.getContext("2d", { willReadFrequently: true });
  let metered = 0;
  let seen = 0;
  let goal = samples;
  return new Promise((resolve, reject) => {
    let frames = 0;
    let asking = false;
    // Time in view: in another tab nothing advances, and that is not being slow.
    let active = 0;
    let before = performance.now();
    const step = (): void => {
      if (signal?.aborted) return reject(signal.reason);
      const now = performance.now();
      active += Math.min(1000, now - before);
      before = now;
      try {
        tracer.renderSample();
        // With too few rays the grain makes it look darker than it is.
        if (pixels !== null && seen > 8 && metered < 12 && frames % 4 === 0) {
          pixels.drawImage(renderer.domElement, 0, 0, small.width, small.height);
          const light = brightness(pixels.getImageData(0, 0, small.width, small.height).data);
          metered = isRight(light) ? 12 : metered + 1;
          if (metered < 12) {
            renderer.toneMappingExposure = nextExposure(renderer.toneMappingExposure, light);
          }
        }
      } catch (error) {
        return reject(error as Error);
      }
      frames += 1;
      if (tracer.complete) return resolve(goal);
      const spent = active / 1000 / seconds;
      if (spent >= PATIENCE) return reject(new Error("this device is too slow for the photo"));
      // Out of time: these are all the rays there will be, and the grain is cleaned with them.
      if (spent >= 1 && seen >= FEWEST && goal === samples) {
        goal = Math.min(samples, Math.ceil(seen));
        tracer.maxSamples = goal;
      }
      if (!asking && frames % 20 === 0 && !tracer.compiling) {
        asking = true;
        tracer.getSampleCountsAsync().then(
          (counts) => {
            asking = false;
            seen = counts.avg;
            const enough = Math.min(spent, counts.avg / FEWEST);
            onProgress?.(Math.min(1, Math.max(enough, counts.avg / samples)));
          },
          () => (asking = false),
        );
      }
      requestAnimationFrame(step);
    };
    step();
  });
}

/** A canvas of WebGPU keeps its picture only until the end of the frame: draw and read together. */
function blobOf(canvas: HTMLCanvasElement, tracer: WebGPUPathTracer): Promise<Blob> {
  tracer.renderSample();
  const flat = document.createElement("canvas");
  [flat.width, flat.height] = [canvas.width, canvas.height];
  const paper = flat.getContext("2d");
  if (paper === null) return Promise.reject(new Error("no 2d context"));
  paper.drawImage(canvas, 0, 0);
  return new Promise((resolve, reject) =>
    flat.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("the picture came out empty"))),
      "image/jpeg",
      QUALITY,
    ),
  );
}

/** See-through with a picture on it is a leaf or a cloth cut out of a file, not a window. */
const isGlass = (material: THREE.Material): boolean =>
  material.transparent && !(material as THREE.MeshStandardMaterial).map;

/** Real glass: bends and reflects, and lets the light of the day through. */
function glaze(scene: THREE.Scene, own: THREE.Material[]): void {
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0,
    metalness: 0,
    transmission: 1,
    ior: 1.5,
  });
  own.push(glass);
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const materials: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material];
    if (!materials.some(isGlass)) return;
    o.material = materials.map((m) => (isGlass(m) ? glass : m));
    (o as THREE.Mesh & { visibleToShadowRays?: boolean }).visibleToShadowRays = false;
  });
}
