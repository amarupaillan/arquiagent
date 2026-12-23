import type { Files } from "../platform/types.ts";
import {
  addPhoto,
  COPY,
  LAST_NUMBER,
  leftovers,
  newPhotoId,
  type Photo,
  photoFile,
  readRoom,
  reopen,
  ROOM,
  type Room,
} from "./room.ts";

/** All the rooms, on the phone and in memory. The example is only in memory. */
export class Rooms {
  private readonly files: Files;
  private readonly rooms = new Map<string, Room>();
  private readonly examples = new Set<string>();
  private readonly writing = new Map<string, Promise<void>>();
  /** The last number given to a photo of each room, also when it is not in the list yet. */
  private readonly given = new Map<string, number>();
  private readonly heard = new Set<() => void>();
  /** How many could not be read. Their files stay where they are. */
  broken = 0;
  /** Grows with every change. */
  version = 0;

  constructor(files: Files) {
    this.files = files;
  }

  async load(): Promise<void> {
    for (const id of await this.files.rooms()) {
      try {
        const names = await this.files.names(id);
        // Saving takes the old one away before putting the new one: the app may have closed there.
        const lost = !names.includes(ROOM) && names.includes(COPY);
        const room = reopen(readRoom(await this.files.readText(id, lost)), names);
        if (lost) await this.files.restore(id);
        this.rooms.set(id, room);
        for (const file of leftovers(room, names)) await this.files.remove(id, file);
      } catch {
        this.broken++;
      }
    }
    this.tell();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.heard.add(listener);
    return () => void this.heard.delete(listener);
  };

  get = (id: string): Room | undefined => this.rooms.get(id);
  isExample = (id: string): boolean => this.examples.has(id);

  /** The person's own, the newest first. */
  list(): Room[] {
    return [...this.rooms.values()]
      .filter(({ id }) => !this.isExample(id))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  /** Being sent or built, the example included. */
  working = (): Room | undefined =>
    [...this.rooms.values()].find(({ phase }) => phase === "sending" || phase === "building");

  async add(room: Room, example = false): Promise<void> {
    if (example) {
      // One at a time: starting it again is starting over.
      for (const id of this.examples) this.rooms.delete(id);
      this.examples.clear();
      this.examples.add(room.id);
    }
    this.rooms.set(room.id, room);
    await this.write(room.id);
  }

  /** Changes what there is now, not what somebody saw a while ago. Ends once it is on disk. */
  async update(id: string, change: (room: Room) => Room): Promise<void> {
    const room = this.rooms.get(id);
    if (!room) return;
    this.rooms.set(id, change(room));
    await this.write(id);
  }

  /**
   * Keeps a photo that was just taken. The file goes first and the list after: closing the app in
   * between does not lose it. "late": meanwhile the photos were sent, and it is not one of them.
   */
  async keepPhoto(
    id: string,
    scan: string,
    seen: Pick<Photo, "turn" | "heading" | "below">,
    jpeg: Uint8Array,
  ): Promise<"kept" | "late" | "full"> {
    const taken = Math.max(this.given.get(id) ?? 0, this.rooms.get(id)?.taken ?? 0);
    if (taken >= LAST_NUMBER) return "full";
    this.given.set(id, taken + 1);
    const photo = { id: newPhotoId({ taken }), ...seen };
    const file = photoFile({ scan }, photo);
    if (!this.isExample(id)) await this.files.write(id, file, jpeg);
    let kept = false;
    await this.update(id, (room) => {
      kept = room.scan === scan && room.phase !== "sending" && room.phase !== "building";
      return kept ? addPhoto(room, photo) : room;
    });
    if (!kept && !this.isExample(id)) await this.files.remove(id, file);
    return kept ? "kept" : "late";
  }

  /** A scan that was sent is never touched: the same photos start another. */
  async rearm(id: string, scan: string): Promise<void> {
    const before = this.rooms.get(id);
    if (!before) return;
    const old = before.photos.map((photo) => photoFile(before, photo));
    const copied = new Set(before.photos.map((photo) => photo.id));
    if (!this.isExample(id)) {
      for (const photo of before.photos) {
        const bytes = await this.files.read(id, photoFile(before, photo));
        await this.files.write(id, photoFile({ scan }, photo), bytes);
      }
    }
    await this.update(id, (room) => ({
      ...room,
      scan,
      // One that ended while these were being copied belongs to the scan from before.
      photos: room.photos
        .filter((photo) => copied.has(photo.id))
        .map((photo) => ({ ...photo, uploaded: false })),
    }));
    if (!this.isExample(id)) for (const file of old) await this.files.remove(id, file);
  }

  private async write(id: string): Promise<void> {
    if (!this.isExample(id)) {
      const text = JSON.stringify(this.rooms.get(id));
      const job = (this.writing.get(id) ?? Promise.resolve())
        .catch(() => {})
        .then(() => this.files.writeText(id, text));
      this.writing.set(id, job);
      await job;
    }
    this.tell();
  }

  private tell(): void {
    this.version++;
    for (const listener of this.heard) listener();
  }
}
