import type { Files } from "../platform/types.ts";
import { COPY, ROOM } from "./room.ts";

/** The example leaves nothing on the phone. It also serves for the tests. */
export function memoryFiles(free = Infinity): Files {
  const rooms = new Map<string, Map<string, Uint8Array | string>>();
  const folder = (room: string) => {
    const one = rooms.get(room) ?? new Map<string, Uint8Array | string>();
    rooms.set(room, one);
    return one;
  };
  const get = (room: string, file: string) => {
    const content = rooms.get(room)?.get(file);
    if (content === undefined) throw new Error(`no file ${file}`);
    return content;
  };
  return {
    rooms: async () => [...rooms.keys()],
    names: async (room) => [...(rooms.get(room)?.keys() ?? [])],
    async readText(room, copy = false) {
      const content = get(room, copy ? COPY : ROOM);
      return typeof content === "string" ? content : new TextDecoder().decode(content);
    },
    async restore(room) {
      folder(room).set(ROOM, get(room, COPY));
      folder(room).delete(COPY);
    },
    writeText: async (room, text) => void folder(room).set(ROOM, text),
    read: async (room, file) => get(room, file) as Uint8Array,
    write: async (room, file, bytes) => void folder(room).set(file, bytes),
    remove: async (room, file) => void rooms.get(room)?.delete(file),
    uri: () => null,
    free: () => free,
  };
}
