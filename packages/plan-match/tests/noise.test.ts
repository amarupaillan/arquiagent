import { type Doc, emptyDoc } from "@arquiagent/plan-core";
import { expect, it } from "vitest";
import { differencesOf, fitSurvey, place, propose } from "../src/index.ts";
import { hole, must, scanned, walls } from "./kitchen.ts";

/** The same numbers every time: this counts, and a count that changes cannot be a test. */
let state = 7;
const random = (): number => {
  state = (state * 16_807 + 11) % 2_147_483_647;
  return state / 2_147_483_647;
};
const bell = (): number =>
  Math.sqrt(-2 * Math.log(random() || 1e-9)) * Math.cos(2 * Math.PI * random());

const anyKitchen = (): Doc => {
  const [w, d] = [4000 + random() * 6000, 3000 + random() * 5000];
  const [a, b] = [1200 + random() * (w - 2600), 1200 + random() * (d - 2400)];
  return must(emptyDoc(), [
    ...walls([
      [0, 0],
      [w, 0],
      [w, b],
      [a, b],
      [a, d],
      [0, d],
    ]),
    hole("o1", "w1", 300 + random() * (w - 1600), 900),
    hole("o2", "w6", 200 + random() * (d - 1700), 1200, "window"),
  ]);
};

/** The error is the one that the survey says, and not a smaller one: some measures go past it. */
it.each([10, 25])(
  "with an error of %i mm, no wall that moved is missed and none is made up",
  (error) => {
    for (let i = 0; i < 100; i += 1) {
      const plan = anyKitchen();
      const by = i % 2 === 0 ? 0 : 200;
      const real = by ? must(plan, [{ op: "wall.move", id: "w2", delta: { x: by, y: 0 } }]) : plan;
      const pose = { angle: random() * 6.28, shift: { x: random() * 9000, y: random() * 9000 } };
      const survey = scanned(real, { pose, error, shake: () => (bell() * error) / Math.SQRT2 });
      const fit = fitSurvey(survey, plan);
      if (fit.status !== "placed") throw new Error(`${i}: ${fit.message}`);
      const corner = place(place({ x: 0, y: 0 }, pose), fit.placement.pose);
      expect(Math.hypot(corner.x, corner.y), String(i)).toBeLessThan(by + error * 4 + 30);
      const clear = differencesOf(survey, plan, fit.placement).filter(
        ({ sure }) => sure === "clear",
      );
      expect(clear.length, String(i)).toBe(by ? 1 : 0);
      for (const item of clear) {
        expect(item.plan).toContain("w2");
        expect(propose(plan, clear, [{ id: item.id, choice: 0 }]).ok).toBe(true);
      }
    }
  },
);
