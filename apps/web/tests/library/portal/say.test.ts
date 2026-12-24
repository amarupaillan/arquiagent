import { expect, it } from "vitest";

import { accountTag, runText, termsText } from "../../../components/library/supplier-say";
import type { RunView } from "../../../lib/library/portal/runs";

const run = (more: Partial<RunView>): RunView => ({
  site: "example.com",
  state: "none",
  why: null,
  limit: 5,
  brought: 0,
  opened: 0,
  failed: 0,
  usedAccount: false,
  more: false,
  at: null,
  items: [],
  ...more,
});

it("dice cómo va y cómo terminó", () => {
  expect(runText(run({}))).toBeNull();
  expect(runText(run({ state: "reading", brought: 2, opened: 3 }))?.text).toBe(
    "Van 2 de 5. Páginas revisadas: 3.",
  );
  expect(runText(run({ state: "limit", brought: 5 }))).toMatchObject({ tone: "good" });
  expect(runText(run({ state: "limit", brought: 1 }))).toMatchObject({ tone: "doubt" });
  expect(runText(run({ state: "failed", why: "rejected" }))?.text).toMatch(/cámbiela/);
});

it("True pide permiso escrito, y una cuenta sin probar no dice que está conectada", () => {
  expect(termsText("truemfg.com", "True").note).toMatch(/permiso escrito/);
  expect(termsText("unox.com", "Unox").note).toBeNull();
  const account = {
    site: "x.com",
    login: null,
    catalog: null,
    savedAt: null,
    usedAt: null,
    termsAt: null,
    permission: null,
  };
  expect(accountTag({ ...account, connected: true, state: "new" }).text).toMatch(/sin probar/);
});
