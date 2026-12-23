import type { Files } from "../platform/types.ts";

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
    readText: async (room) => String(get(room, "room.json")),
    writeText: async (room, text) => void folder(room).set("room.json", text),
    read: async (room, file) => get(room, file) as Uint8Array,
    write: async (room, file, bytes) => void folder(room).set(file, bytes),
    remove: async (room, file) => void rooms.get(room)?.delete(file),
    uri: () => null,
    free: () => free,
  };
}
