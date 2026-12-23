import { Point3, RecognisedRoom, ScaleReference, ScanGeometry } from "@arquiagent/scan-contract";
import { readHistory } from "@arquiagent/scale-engine";
import { z } from "zod";

/** The file of a room, and the copy that is written first. Both are in its folder. */
export const ROOM = "room.json";
export const COPY = `${ROOM}.tmp`;

const Uuid = z.uuid();

export const Photo = z.strictObject({
  /** `f001`, `f002`…: sorts as they were taken, which is how the 3D pairs neighbours. */
  id: z.string().regex(/^f\d{3}$/),
  turn: z.number().int().min(0),
  heading: z.number().nullable(),
  below: z.number(),
  uploaded: z.boolean(),
});
export type Photo = z.infer<typeof Photo>;

/** What comes back when the 3D is ready. */
export const ScanResult = z.strictObject({
  geometry: ScanGeometry,
  /** What each box is, with its article: "el horno". Comes from recognising the equipment. */
  names: z.record(z.string(), z.string().min(1).max(60)),
  /** Both ends of the letter sheet on the floor, when it was photographed and found. */
  sheet: z.strictObject({ a: Point3, b: Point3, sigma: z.number().positive() }).nullable(),
  /** Equipment that was recognised but has no known size: "un horno". */
  unsized: z.string().max(60).nullable(),
  /** All that the model saw, for the survey. Rooms saved before this existed do not have it. */
  recognised: RecognisedRoom.nullable().default(null),
});
export type ScanResult = z.infer<typeof ScanResult>;

/** A measure written down while the 3D was still being made: its ends come later. */
export const Note = z.strictObject({
  what: z.enum(["wall", "opening", "box"]),
  mm: z.number().positive(),
  tool: z.enum(["laser", "tape", "known"]),
});
export type Note = z.infer<typeof Note>;

const Room = z.strictObject({
  version: z.literal(1),
  id: Uuid,
  /** Changes when the photos go up again: a finished scan is never touched. */
  scan: Uuid,
  name: z.string().min(1).max(80),
  created_at: z.iso.datetime(),
  phase: z.enum(["capture", "sending", "building", "failed", "ready"]),
  /** Why it failed, as the worker or the database says it. */
  failure: z.string().max(60).nullable().default(null),
  /** Grows every time the direction is lost: when opening the app and when coming back to it. */
  turn: z.number().int().min(0),
  photos: z.array(Photo).max(1_000),
  /** The last number given to a photo. One that was deleted is not given again. */
  taken: z.number().int().min(0).max(999),
  /** The person was asked to photograph a letter sheet. */
  sheet: z.boolean(),
  note: Note.nullable(),
  result: ScanResult.nullable(),
  /** The person saw what the engine warned about the shape, and said that it is right. */
  shape_seen: z.boolean(),
  references: z.array(ScaleReference).max(60),
  history: z.array(z.unknown()).transform((all) => readHistory(JSON.stringify(all))),
  /** Two references that do not agree and were left for later. */
  pending: z.tuple([z.string(), z.string()]).nullable(),
});
export type Room = z.output<typeof Room>;

export function newRoom(id: string, scan: string, name: string, created_at: string): Room {
  return {
    version: 1,
    id,
    scan,
    name,
    created_at,
    phase: "capture",
    failure: null,
    turn: 0,
    photos: [],
    taken: 0,
    sheet: false,
    note: null,
    result: null,
    shape_seen: false,
    references: [],
    history: [],
    pending: null,
  };
}

/** Throws when the file is not a room: the app says so instead of starting from nothing. */
export const readRoom = (json: string): Room => Room.parse(JSON.parse(json));

/** The photo files of this scan, by the id of their photo. */
const idIn = ({ scan }: Pick<Room, "scan">, file: string): string | null => {
  const id =
    file.startsWith(`${scan}-`) && file.endsWith(".jpg") && file.slice(scan.length + 1, -4);
  return id && Photo.shape.id.safeParse(id).success ? id : null;
};
const numberOf = (id: string): number => Number(id.slice(1));

/**
 * After closing the app. The photo goes to disk before the list does, so the last one may be missing
 * from the list: it comes back, without saying where it looked. One with an earlier number was
 * deleted, and does not. And the direction was lost: a new turn starts.
 */
export function reopen(room: Room, files: readonly string[]): Room {
  const found = files
    .flatMap((file) => idIn(room, file) ?? [])
    .filter((id) => numberOf(id) > room.taken)
    .sort()
    .map((id) => ({ id, heading: null, below: 0 }));
  return { ...found.reduce(addPhoto, room), turn: room.turn + 1 };
}

/** Photo files that no photo of the room uses: what a deletion or a copy left halfway. */
export function leftovers(room: Room, files: readonly string[]): string[] {
  const used = new Set(room.photos.map((photo) => photoFile(room, photo)));
  return files.filter((file) => file.endsWith(".jpg") && !used.has(file));
}

/** Photos are numbered with three digits. Only reached by deleting hundreds. */
export const LAST_NUMBER = 999;
export const newPhotoId = ({ taken }: Pick<Room, "taken">): string =>
  `f${String(taken + 1).padStart(3, "0")}`;

export const inOrder = (photos: readonly Photo[]): Photo[] =>
  [...photos].sort((a, b) => numberOf(a.id) - numberOf(b.id));

/** In the order they were taken, whichever ends first. */
export const addPhoto = (
  room: Room,
  photo: Omit<Photo, "uploaded" | "turn"> & Partial<Pick<Photo, "turn">>,
): Room => ({
  ...room,
  turn: Math.max(room.turn, photo.turn ?? 0),
  photos: inOrder([...room.photos, { turn: room.turn, ...photo, uploaded: false }]),
  taken: Math.max(room.taken, numberOf(photo.id)),
});

/** Name on the phone and in the bucket: `<scan>-<photo>.jpg`. */
export const photoFile = (room: Pick<Room, "scan">, photo: Pick<Photo, "id">): string =>
  `${room.scan}-${photo.id}.jpg`;
