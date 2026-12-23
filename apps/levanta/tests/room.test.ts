import { describe, expect, it } from "vitest";
import { measured, settle } from "../src/logic/conversation.ts";
import { addPhoto, leftovers, newPhotoId, photoFile, readRoom, reopen } from "../src/logic/room.ts";
import { element, empty, NOW, readyRoom, SCAN } from "./kitchen.ts";

const shot = (id: string) => ({ id, heading: 30, below: 0 });

describe("nothing is lost (AC-D4)", () => {
  it("a capture halfway comes back as it was, in a new turn", () => {
    const room = [shot("f001"), shot("f002")].reduce(addPhoto, empty());
    const back = reopen(
      readRoom(JSON.stringify(room)),
      room.photos.map((p) => photoFile(room, p)),
    );
    expect(back.photos).toEqual(room.photos);
    expect(back.turn).toBe(room.turn + 1);
  });

  it("opens a room that was saved before failures and what was recognised were kept", () => {
    const old = JSON.parse(JSON.stringify(readyRoom())) as Record<string, object>;
    delete old.failure;
    delete (old.result as { recognised?: unknown }).recognised;
    const back = readRoom(JSON.stringify(old));
    expect([back.failure, back.result?.recognised]).toEqual([null, null]);
  });

  it("finds a photo that reached the disk but not the list", () => {
    const room = addPhoto(empty(), shot("f001"));
    const back = reopen(room, [`${SCAN}-f001.jpg`, `${SCAN}-f002.jpg`]);
    expect(back.photos.map(({ id }) => id)).toEqual(["f001", "f002"]);
    expect(back.photos[1]).toMatchObject({ heading: null, uploaded: false });
  });

  it("a photo that was deleted does not come back if the app closed before erasing its file", () => {
    const both = [shot("f001"), shot("f002")].reduce(addPhoto, empty());
    const room = { ...both, photos: both.photos.slice(0, 1) };
    const files = [`${SCAN}-f001.jpg`, `${SCAN}-f002.jpg`, "room.json"];
    const back = reopen(room, files);
    expect(back.photos.map(({ id }) => id)).toEqual(["f001"]);
    expect(leftovers(back, files)).toEqual([`${SCAN}-f002.jpg`]);
  });

  it("does not take for photos other files of the folder", () => {
    const files = [
      "room.json",
      `${SCAN}-f003.jpg.tmp`,
      "44444444-4444-4444-8444-444444444444-f001.jpg",
      `${SCAN}-A B.jpg`,
    ];
    expect(reopen(empty(), files).photos).toEqual([]);
  });

  it("the size and its history come back too", () => {
    const mesa = element("b2");
    const [a, b] = [mesa.longest.a, mesa.longest.b].map((point) => ({ point, byHand: false }));
    const { room } = settle(
      measured(readyRoom(), { element: mesa, a: a!, b: b!, mm: 2400, tool: "known", zoom: 50 }),
      NOW,
    );
    expect(readRoom(JSON.stringify(room))).toEqual(room);
  });

  it("a broken file is an error, not an empty room", () => {
    expect(() => readRoom("{")).toThrow();
    expect(() => readRoom(JSON.stringify({ ...empty(), photos: [{ id: "../x" }] }))).toThrow();
    expect(() => readRoom(JSON.stringify({ ...empty(), id: "../otra" }))).toThrow();
  });
});

describe("the number of a photo", () => {
  const ids = (room: { photos: { id: string }[] }) => room.photos.map(({ id }) => id);
  const take = (room: ReturnType<typeof empty>) => addPhoto(room, shot(newPhotoId(room)));

  it("sorts as they were taken, past nine too", () => {
    let room = empty();
    for (let i = 0; i < 12; i++) room = take(room);
    expect(ids(room).slice(0, 2)).toEqual(["f001", "f002"]);
    expect([...ids(room)].sort()).toEqual(ids(room));
  });

  it("is not used again after deleting the last one, nor after closing the app", () => {
    const two = take(take(empty()));
    const one = { ...two, photos: two.photos.slice(0, 1) };
    const back = reopen(readRoom(JSON.stringify(one)), [photoFile(one, { id: "f001" })]);
    expect(ids(take(take(back)))).toEqual(["f001", "f003", "f004"]);
  });

  it("goes on after a photo found on the disk", () => {
    const back = reopen(take(empty()), [`${SCAN}-f001.jpg`, `${SCAN}-f002.jpg`]);
    expect(newPhotoId(back)).toBe("f003");
  });
});
