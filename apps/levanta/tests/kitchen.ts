import { elementsOf } from "../src/logic/elements.ts";
import { exampleResult } from "../src/logic/example.ts";
import { newRoom } from "../src/logic/room.ts";
import type { ReadyRoom } from "../src/logic/conversation.ts";

export const ROOM = "11111111-1111-4111-8111-111111111111";
export const SCAN = "22222222-2222-4222-8222-222222222222";
export const ORG = "33333333-3333-4333-8333-333333333333";
export const NOW = "2026-12-22T12:00:00.000Z";

export const empty = () => newRoom(ROOM, SCAN, "Cocina", NOW);
export const readyRoom = (sheet = false): ReadyRoom => ({
  ...empty(),
  phase: "ready",
  result: exampleResult(sheet),
});
export const elements = elementsOf(exampleResult(false));
export const element = (id: string) => {
  const found = elements.find((one) => one.id === id);
  if (!found) throw new Error(id);
  return found;
};
