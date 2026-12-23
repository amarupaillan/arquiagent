import fixture from "@arquiagent/scan-contract/fixtures/geometry-l-kitchen.json";
import { ScanGeometry } from "@arquiagent/scan-contract";
import { type Look, SIDES } from "./coverage.ts";
import type { Flaw, Grey } from "./quality.ts";
import type { Room, ScanResult } from "./room.ts";
import { type Backend, BackendError, type Progress } from "./upload.ts";

/** As the engine writes them, to look at that screen without a bad scan. */
const DOUBTS = [
  {
    code: "ROOM_DOUBTFUL",
    ids: [],
    message: "El contorno puede estar mal: hay fotos fuera de la pieza.",
  },
  { code: "CEILING_NOT_SEEN", ids: [], message: "No se vio el cielo." },
];

/** The made-up L kitchen: nothing here comes from a real place. */
export const exampleResult = (sheet: boolean, doubtful = false): ScanResult => ({
  geometry: ScanGeometry.parse({ ...fixture, ...(doubtful && { warnings: DOUBTS }) }),
  names: { b1: "el horno", b2: "el mesón", b3: "la cocina", b4: "la campana" },
  sheet: sheet
    ? { a: { x: 2.8, y: 1.6, z: 0 }, b: { x: 2.8 + 0.2232, y: 1.6, z: 0 }, sigma: 0.002 }
    : null,
  unsized: null,
  recognised: null,
});

const degrees = 360 / SIDES;

/** Where the made-up person looks in each photo: around the walls, around the floor, the corners. */
export function exampleLook(photo: number): Omit<Look, "turn"> & { heading: number } {
  const perSide = 2;
  const round = SIDES * perSide;
  const step = Math.floor((photo % round) / perSide) * degrees + (photo % perSide) * 8 - 4;
  if (photo < round) return { heading: (step + 360) % 360, below: 4 };
  if (photo < 2 * round) return { heading: (step + 360) % 360, below: 38 };
  return { heading: ((photo - 2 * round) * 45 + 20) % 360, below: 12 };
}

/** Shots that come out badly on the way, so that every notice is seen. */
const FLAWS: Record<number, Flaw> = { 7: "blurry", 16: "dark", 17: "dark", 30: "burnt" };

/** The made-up photo of a shot, small and grey. The app judges it like any other. */
export function exampleGrey(shot: number): Grey {
  const [width, height] = [48, 64];
  const data = new Uint8Array(width * height);
  const flaw = FLAWS[shot];
  const smear = flaw === "blurry" ? 16 : 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = 0; k < smear; k++) {
        // Tiles that change with every shot.
        const tile = Math.floor((x + k) / 8) * 7 + Math.floor(y / 8) * 13 + shot * 5;
        sum += 60 + ((tile * 37) % 140);
      }
      const value = sum / smear;
      data[y * width + x] = flaw === "dark" ? value / 8 : flaw === "burnt" ? 255 : value;
    }
  }
  return { width, height, data };
}

/**
 * Answers like the real thing would, without a network. `cutAfter`: the signal goes away after that
 * many photos, until `online` says it is back.
 */
export function exampleBackend(ports: {
  wait(ms: number): Promise<void>;
  now(): number;
  hasSheet(): boolean;
  /** It answers with warnings about the shape. */
  doubtful?: boolean;
  cutAfter?: number;
  online?(): boolean;
}): Backend & { photos: Set<string> } {
  const photos = new Set<string>();
  const asked = new Map<string, number>();
  return {
    photos,
    async createScan(room: Pick<Room, "id">) {
      return { org: room.id };
    },
    async putPhoto(path) {
      await ports.wait(40);
      if (ports.cutAfter !== undefined && photos.size >= ports.cutAfter && !ports.online?.()) {
        throw new BackendError("network");
      }
      photos.add(path);
    },
    async requestModel(scan) {
      if (!asked.has(scan)) asked.set(scan, ports.now());
    },
    async progress(scan): Promise<Progress> {
      const waited = ports.now() - (asked.get(scan) ?? 0);
      if (waited < 4_000) return { step: "shape" };
      if (waited < 7_000) return { step: "equipment" };
      return { step: "ready", result: exampleResult(ports.hasSheet(), ports.doubtful) };
    },
  };
}
