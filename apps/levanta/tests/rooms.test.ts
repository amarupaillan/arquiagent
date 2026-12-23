import { describe, expect, it } from "vitest";
import { exampleResult } from "../src/logic/example.ts";
import { memoryFiles } from "../src/logic/memory-files.ts";
import { addPhoto, newRoom } from "../src/logic/room.ts";
import { Rooms } from "../src/logic/rooms.ts";

const ID = "00000000-0000-4000-8000-000000000001";
const SCAN = "00000000-0000-4000-8000-000000000002";
const NEXT = "00000000-0000-4000-8000-000000000003";
const room = newRoom(ID, SCAN, "Pieza 1", "2026-12-22T12:00:00.000Z");
const photo = (id: string) => ({ id, heading: 0, below: 0 });

describe("the rooms of the phone", () => {
  it("comes back with everything after closing the app", async () => {
    const files = memoryFiles();
    const before = new Rooms(files);
    await before.add(room);
    await before.update(ID, (now) => addPhoto(now, photo("f001")));

    const after = new Rooms(files);
    await after.load();
    expect(after.get(ID)?.photos.map(({ id }) => id)).toEqual(["f001"]);
  });

  it("joins two changes made at the same time instead of keeping only the last", async () => {
    const files = memoryFiles();
    const rooms = new Rooms(files);
    await rooms.add(room);
    await Promise.all([
      rooms.update(ID, (now) => addPhoto(now, photo("f001"))),
      rooms.update(ID, (now) => ({ ...now, note: { what: "wall", mm: 5_000, tool: "laser" } })),
    ]);
    const saved = JSON.parse(await files.readText(ID)) as typeof room;
    expect(saved.photos).toHaveLength(1);
    expect(saved.note?.mm).toBe(5_000);
  });

  it("writes in order, though the first one takes longer", async () => {
    const files = memoryFiles();
    const slow = [30, 0, 0];
    const rooms = new Rooms({
      ...files,
      async writeText(id, text) {
        await new Promise((done) => setTimeout(done, slow.shift()));
        await files.writeText(id, text);
      },
    });
    const first = rooms.add(room);
    const last = rooms.update(ID, (now) => ({ ...now, name: "Cocina" }));
    await Promise.all([first, last]);
    expect(await files.readText(ID)).toContain('"Cocina"');
  });

  it("goes on writing after one write that failed, and says that it failed", async () => {
    const files = memoryFiles();
    let full = true;
    const rooms = new Rooms({
      ...files,
      writeText: async (id, text) => {
        if (full) throw new Error("no space");
        await files.writeText(id, text);
      },
    });
    await expect(rooms.add(room)).rejects.toThrow("no space");
    full = false;
    await rooms.update(ID, (now) => ({ ...now, name: "Cocina" }));
    expect(await files.readText(ID)).toContain('"Cocina"');
  });

  it("leaves nothing of the example on the phone", async () => {
    const files = memoryFiles();
    const rooms = new Rooms(files);
    await rooms.add(room, true);
    await rooms.update(ID, (now) => addPhoto(now, photo("f001")));
    expect(await files.rooms()).toEqual([]);
    expect(rooms.isExample(ID)).toBe(true);
    expect(rooms.get(ID)?.photos).toHaveLength(1);
    expect(rooms.list()).toEqual([]);
  });

  it("a file it cannot read does not take the other rooms with it, nor is it erased", async () => {
    const files = memoryFiles();
    await new Rooms(files).add(room);
    await files.writeText("broken", "{");
    const rooms = new Rooms(files);
    await rooms.load();
    expect(rooms.list()).toHaveLength(1);
    expect(rooms.broken).toBe(1);
    expect(await files.readText("broken")).toBe("{");
  });

  it("gives the photos a new scan before sending them again, without losing any", async () => {
    const files = memoryFiles();
    const rooms = new Rooms(files);
    await rooms.add(room);
    await files.write(ID, `${SCAN}-f001.jpg`, new Uint8Array([7]));
    await rooms.update(ID, (now) => ({
      ...addPhoto(now, photo("f001")),
      photos: [{ ...photo("f001"), turn: 0, uploaded: true }],
      phase: "ready",
      result: exampleResult(false),
    }));
    await rooms.rearm(ID, NEXT);
    expect(rooms.get(ID)).toMatchObject({ scan: NEXT, photos: [{ id: "f001", uploaded: false }] });
    expect(await files.read(ID, `${NEXT}-f001.jpg`)).toEqual(new Uint8Array([7]));
    expect(await files.names(ID)).not.toContain(`${SCAN}-f001.jpg`);
  });

  it("keeps the old photos when there is no space to copy them", async () => {
    const files = memoryFiles();
    const rooms = new Rooms({
      ...files,
      write: async (id, file, bytes) => {
        if (file.startsWith(NEXT)) throw new Error("no space");
        await files.write(id, file, bytes);
      },
    });
    await rooms.add(addPhoto(room, photo("f001")));
    await files.write(ID, `${SCAN}-f001.jpg`, new Uint8Array([7]));
    await expect(rooms.rearm(ID, NEXT)).rejects.toThrow("no space");
    expect(rooms.get(ID)?.scan).toBe(SCAN);
    expect(await files.names(ID)).toContain(`${SCAN}-f001.jpg`);
  });

  it("erases on opening what was left of a deleted photo, and nothing else", async () => {
    const files = memoryFiles();
    const before = new Rooms(files);
    await before.add([photo("f001"), photo("f002")].reduce(addPhoto, room));
    await before.update(ID, (now) => ({ ...now, photos: now.photos.slice(0, 1) }));
    for (const id of ["f001", "f002"])
      await files.write(ID, `${SCAN}-${id}.jpg`, new Uint8Array([7]));
    await new Rooms(files).load();
    expect((await files.names(ID)).sort()).toEqual([`${SCAN}-f001.jpg`, "room.json"]);
  });

  it("tells whoever is looking", async () => {
    const rooms = new Rooms(memoryFiles());
    let told = 0;
    const stop = rooms.subscribe(() => told++);
    await rooms.add(room);
    const { version } = rooms;
    await rooms.update(ID, (now) => ({ ...now, name: "Cocina" }));
    expect(rooms.version).not.toBe(version);
    stop();
    await rooms.update(ID, (now) => ({ ...now, name: "Baño" }));
    expect(told).toBe(2);
  });

  const seen = { turn: 0, heading: 0, below: 0 };
  const jpeg = new Uint8Array([7]);

  it("a photo that ends late does not undo what happened meanwhile", async () => {
    const files = memoryFiles();
    let letGo = () => {};
    const slow = new Promise<void>((done) => (letGo = done));
    const rooms = new Rooms({
      ...files,
      write: async (...all) => {
        await slow;
        await files.write(...all);
      },
    });
    await rooms.add([photo("f001"), photo("f002")].reduce(addPhoto, room));
    const late = rooms.keepPhoto(ID, SCAN, seen, jpeg);
    await rooms.update(ID, (now) => ({
      ...now,
      name: "Cocina",
      photos: now.photos.filter(({ id }) => id !== "f001"),
    }));
    letGo();
    expect(await late).toBe("kept");
    expect(rooms.get(ID)?.name).toBe("Cocina");
    expect(rooms.get(ID)?.photos.map(({ id }) => id)).toEqual(["f002", "f003"]);
  });

  it.each([
    ["the photos are already going up", { phase: "sending" as const }],
    ["it is another scan", { scan: NEXT }],
  ])("a photo that ends when %s is not kept, nor left on the phone", async (_, change) => {
    const files = memoryFiles();
    const rooms = new Rooms(files);
    await rooms.add(room);
    const late = rooms.keepPhoto(ID, SCAN, seen, jpeg);
    await rooms.update(ID, (now) => ({ ...now, ...change }));
    expect(await late).toBe("late");
    expect(rooms.get(ID)).toMatchObject({ photos: [], ...change });
    expect(await files.names(ID)).toEqual(["room.json"]);
  });

  it("two photos at once have different numbers, and stay in order", async () => {
    const files = memoryFiles();
    const waits = [20, 0];
    const rooms = new Rooms({
      ...files,
      write: async (...all) => {
        await new Promise((done) => setTimeout(done, waits.shift()));
        await files.write(...all);
      },
    });
    await rooms.add(room);
    await Promise.all([1, 2].map(() => rooms.keepPhoto(ID, SCAN, seen, jpeg)));
    expect(rooms.get(ID)?.photos.map(({ id }) => id)).toEqual(["f001", "f002"]);
  });

  it("one that ends while the photos are copied to another scan does not go with them", async () => {
    const files = memoryFiles();
    const rooms = new Rooms({
      ...files,
      write: async (id, file, bytes) => {
        if (file.startsWith(NEXT)) await rooms.keepPhoto(ID, SCAN, seen, jpeg);
        await files.write(id, file, bytes);
      },
    });
    await rooms.add({ ...room, phase: "ready" });
    await rooms.keepPhoto(ID, SCAN, seen, jpeg);
    await rooms.rearm(ID, NEXT);
    // Every photo of the list has its file.
    expect(rooms.get(ID)?.photos.map(({ id }) => id)).toEqual(["f001"]);
    expect(await files.names(ID)).toContain(`${NEXT}-f001.jpg`);
  });

  it("there is no photo 1000", async () => {
    const rooms = new Rooms(memoryFiles());
    await rooms.add({ ...room, taken: 998 });
    expect(await rooms.keepPhoto(ID, SCAN, seen, jpeg)).toBe("kept");
    expect(await rooms.keepPhoto(ID, SCAN, seen, jpeg)).toBe("full");
    expect(rooms.get(ID)?.photos).toHaveLength(1);
  });

  describe("closing the app while the room was being saved", () => {
    const TMP = "room.json.tmp";
    const bytes = (text: string) => new TextEncoder().encode(text);

    it("comes back from the copy when only the copy is left", async () => {
      const files = memoryFiles();
      await files.write(ID, TMP, bytes(JSON.stringify({ ...room, name: "Cocina" })));
      const rooms = new Rooms(files);
      await rooms.load();
      expect(rooms.get(ID)?.name).toBe("Cocina");
      expect(rooms.broken).toBe(0);
      // In its place before anything else is written: the next copy goes over this one.
      expect(await files.names(ID)).toEqual(["room.json"]);
    });

    it.each(["{", JSON.stringify({ ...room, photos: "x" })])(
      "not from one that is not whole, and does not erase it",
      async (text) => {
        const files = memoryFiles();
        await files.write(ID, TMP, bytes(text));
        const rooms = new Rooms(files);
        await rooms.load();
        expect(rooms.get(ID)).toBeUndefined();
        expect(rooms.broken).toBe(1);
        expect(await files.names(ID)).toEqual([TMP]);
      },
    );

    it("the room in its place wins over any copy", async () => {
      const files = memoryFiles();
      await files.writeText(ID, JSON.stringify(room));
      await files.write(ID, TMP, bytes(JSON.stringify({ ...room, name: "Copia" })));
      const rooms = new Rooms(files);
      await rooms.load();
      expect(rooms.get(ID)?.name).toBe("Pieza 1");
    });
  });
});
