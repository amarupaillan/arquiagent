import { describe, expect, it } from "vitest";
import { addPhoto, type Room } from "../src/logic/room.ts";
import {
  type Backend,
  BackendError,
  photoPath,
  TRIES,
  type UploadPorts,
  uploadPhotos,
} from "../src/logic/upload.ts";
import { empty, ORG, ROOM, SCAN } from "./kitchen.ts";

const room = ["f001", "f002", "f003"].reduce(
  (all, id) => addPhoto(all, { id, heading: null, below: 0 }),
  empty(),
);
const path = (id: string) => `${ORG}/${ROOM}/${SCAN}-${id}.jpg`;

/** `answers`: what each call to put a photo does, in order; after the last, it always works. */
function world(answers: (BackendError | "ok")[] = []) {
  const calls: string[] = [];
  const saved: Room[] = [];
  const waits: number[] = [];
  let models = 0;
  let stop = false;
  const backend: Backend = {
    createScan: async () => ({ org: ORG }),
    putPhoto: async (to) => {
      calls.push(to);
      const answer = answers.shift() ?? "ok";
      if (answer !== "ok") throw answer;
    },
    requestModel: async () => void models++,
    progress: async () => ({ step: "shape" }),
  };
  const ports: UploadPorts = {
    backend,
    read: async () => new Uint8Array([1]),
    save: async (one) => void saved.push(one),
    wait: async (ms) => void waits.push(ms),
    stopped: () => stop,
  };
  return { calls, saved, waits, ports, models: () => models, stop: () => void (stop = true) };
}
const network = () => new BackendError("network");

describe("uploading (AC-D5)", () => {
  it("to `<org>/<room>/<scan>-<photo>.jpg`, in order, and then asks for the 3D once", async () => {
    const { calls, ports, models } = world();
    const { room: after, outcome } = await uploadPhotos(room, ports);
    expect(outcome).toBe("done");
    expect(calls).toEqual(["f001", "f002", "f003"].map(path));
    expect(models()).toBe(1);
    expect(after.phase).toBe("building");
  });

  it("tries again when the signal fails, waiting longer each time", async () => {
    const { calls, waits, ports } = world([network(), network(), "ok"]);
    expect((await uploadPhotos(room, ports)).outcome).toBe("done");
    expect(calls).toEqual([path("f001"), path("f001"), path("f001"), path("f002"), path("f003")]);
    expect(waits).toEqual([1_000, 2_000]);
  });

  it("gives up after some tries, keeps what went up and goes on from there", async () => {
    const first = world(["ok", ...Array.from({ length: TRIES }, network)]);
    const { room: half, outcome } = await uploadPhotos(room, first.ports);
    expect(outcome).toBe("network");
    expect(first.models()).toBe(0);
    expect(first.saved.at(-1)).toEqual(half);
    expect(half.photos.map(({ uploaded }) => uploaded)).toEqual([true, false, false]);
    const second = world();
    expect((await uploadPhotos(half, second.ports)).outcome).toBe("done");
    expect(second.calls).toEqual([path("f002"), path("f003")]);
  });

  it("does not insist when the session ended or the photo was refused", async () => {
    for (const kind of ["session", "refused"] as const) {
      const { calls, ports } = world([new BackendError(kind)]);
      expect((await uploadPhotos(room, ports)).outcome).toBe(kind);
      expect(calls).toHaveLength(1);
    }
  });

  it("stops between two photos when the person leaves", async () => {
    const { calls, ports, stop } = world();
    const save = ports.save;
    ports.save = async (one) => {
      await save(one);
      stop();
    };
    const { outcome, room: half } = await uploadPhotos(room, ports);
    expect(outcome).toBe("stopped");
    expect(calls).toHaveLength(1);
    expect(half.phase).toBe("capture");
  });

  it("a mistake of the app is not taken for bad signal", async () => {
    const { ports } = world();
    ports.read = async () => {
      throw new Error("no file");
    };
    await expect(uploadPhotos(room, ports)).rejects.toThrow("no file");
  });

  it("never builds a path outside the folder of the room", () => {
    expect(() => photoPath("../otra", room, { id: "f001" })).toThrow("bad path");
    expect(() => photoPath(ORG, room, { id: "../1" })).toThrow("bad path");
    expect(photoPath(ORG, room, { id: "f001" })).toBe(path("f001"));
  });
});
