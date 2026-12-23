import type { Files } from "../platform/types.ts";
import { leftovers, photoFile, readRoom, reopen, type Room } from "./room.ts";

/** All the rooms, on the phone and in memory. The example is only in memory. */
export class Rooms {
  private readonly files: Files;
  private readonly rooms = new Map<string, Room>();
  private readonly examples = new Set<string>();
  private readonly writing = new Map<string, Promise<void>>();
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
        const room = reopen(readRoom(await this.files.readText(id)), names);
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

  /** A scan that was sent is never touched: the same photos start another. */
  async rearm(id: string, scan: string): Promise<void> {
    const before = this.rooms.get(id);
    if (!before) return;
    const old = before.photos.map((photo) => photoFile(before, photo));
    if (!this.isExample(id)) {
      for (const photo of before.photos) {
        const bytes = await this.files.read(id, photoFile(before, photo));
        await this.files.write(id, photoFile({ scan }, photo), bytes);
      }
    }
    await this.update(id, (room) => ({
      ...room,
      scan,
      photos: room.photos.map((photo) => ({ ...photo, uploaded: false })),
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
