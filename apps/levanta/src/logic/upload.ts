import { photoFile, type Room, type ScanResult } from "./room.ts";

/** Why the other side did not take something. Only `network` is worth another try right away. */
export class BackendError extends Error {
  readonly kind: "network" | "session" | "refused";

  constructor(kind: "network" | "session" | "refused", message: string = kind) {
    super(message);
    this.name = "BackendError";
    this.kind = kind;
  }
}

export type Progress =
  | { step: "shape" | "equipment" }
  | { step: "ready"; result: ScanResult }
  /** The code of the worker or of the database. null: nobody knows why. */
  | { step: "failed"; code: string | null };

/**
 * Everything the app asks of the outside. The example answers, and the account of the studio:
 * `bucket.ts` keeps the photos and `scans.ts` talks with the tables.
 */
export interface Backend {
  /** Creates the scan if it is not there yet, and says whose it is. */
  createScan(
    room: Pick<Room, "id" | "scan" | "name" | "created_at" | "photos">,
  ): Promise<{ org: string }>;
  /** Doing it twice with the same path leaves one photo. */
  putPhoto(path: string, jpeg: Uint8Array): Promise<void>;
  /** All the photos are up. Asking twice is asking once. */
  requestModel(scan: string): Promise<void>;
  progress(scan: string): Promise<Progress>;
}

export interface UploadPorts {
  backend: Backend;
  read(file: string): Promise<Uint8Array>;
  /** Saves the room on the phone. It is awaited: what is marked as uploaded was uploaded. */
  save(room: Room): Promise<void>;
  wait(ms: number): Promise<void>;
  /** The person left, or the photos changed: finish the one going up and stop. */
  stopped(): boolean;
}

export const TRIES = 3;
const FIRST_WAIT = 1_000;

export type Outcome = "done" | "stopped" | BackendError["kind"];

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** `<org>/<room>/<scan>-<photo>.jpg`, inside the private bucket `levanta`. */
export function photoPath(
  org: string,
  room: Pick<Room, "id" | "scan">,
  photo: { id: string },
): string {
  if (![org, room.id, room.scan].every((id) => UUID.test(id)) || !/^[a-z0-9-]+$/.test(photo.id)) {
    throw new BackendError("refused", "bad path");
  }
  return `${org}/${room.id}/${photoFile(room, photo)}`;
}

/** One by one, in order, starting with the first that is not up yet. */
export async function uploadPhotos(
  start: Room,
  { backend, read, save, wait, stopped }: UploadPorts,
): Promise<{ room: Room; outcome: Outcome }> {
  let room = start;
  const retry = async <T>(job: () => Promise<T>): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await job();
      } catch (error) {
        const again = error instanceof BackendError && error.kind === "network" && attempt < TRIES;
        if (!again || stopped()) throw error;
        await wait(FIRST_WAIT * 2 ** (attempt - 1));
      }
    }
  };
  try {
    const { org } = await retry(() => backend.createScan(room));
    for (const photo of start.photos) {
      if (photo.uploaded) continue;
      if (stopped()) return { room, outcome: "stopped" };
      const jpeg = await read(photoFile(room, photo));
      await retry(() => backend.putPhoto(photoPath(org, room, photo), jpeg));
      room = {
        ...room,
        photos: room.photos.map((one) => (one.id === photo.id ? { ...one, uploaded: true } : one)),
      };
      await save(room);
    }
    await retry(() => backend.requestModel(room.scan));
    room = { ...room, phase: "building" };
    await save(room);
    return { room, outcome: "done" };
  } catch (error) {
    if (error instanceof BackendError) return { room, outcome: error.kind };
    throw error;
  }
}
