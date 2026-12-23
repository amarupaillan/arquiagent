import { describe, expect, it } from "vitest";
import { REPEAT_AFTER, Voice } from "../src/logic/voice.ts";

function phone() {
  const log: string[] = [];
  let now = 0;
  const voice = new Voice(
    { speak: (text) => void log.push(text), stop: () => void log.push("·") },
    () => now,
  );
  return { log, voice, pass: (ms: number) => void (now += ms) };
}

describe("the voice", () => {
  it("never talks over itself", () => {
    const { log, voice } = phone();
    voice.say("uno");
    voice.say("dos");
    expect(log).toEqual(["·", "uno", "·", "dos"]);
  });
  it("does not say the same thing again before eight seconds", () => {
    const { log, voice, pass } = phone();
    voice.say("uno");
    pass(REPEAT_AFTER - 1);
    voice.say("uno");
    expect(log.filter((said) => said === "uno")).toHaveLength(1);
    pass(1);
    voice.say("uno");
    expect(log.filter((said) => said === "uno")).toHaveLength(2);
  });
  it("any touch cuts it", () => {
    const { log, voice } = phone();
    voice.say("uno");
    voice.hush();
    expect(log.at(-1)).toBe("·");
  });
  it("turned off, it stops at once and says nothing more", () => {
    const { log, voice } = phone();
    voice.say("uno");
    expect(voice.toggle()).toBe(false);
    voice.say("dos");
    expect(log).toEqual(["·", "uno", "·"]);
    expect(voice.toggle()).toBe(true);
  });
  it("leaves the reading to VoiceOver or TalkBack", () => {
    const { log, voice } = phone();
    voice.screenReader = true;
    voice.say("uno");
    expect(log).toEqual([]);
  });
});
