import {
  AiError,
  CostLedgerError,
  type CallMeta,
  type ImageInput,
  type MeteredAi,
} from "@arquiagent/ai-adapter";
import { Answer } from "./answer.ts";
import { build, type Engine } from "./build.ts";
import { correctionPrompt, firstPrompt, SCHEMA, SYSTEM } from "./prompt.ts";
import type { Remembered } from "./cache.ts";
import { boxOf, type Fault, merge, resolve } from "./resolve.ts";
import type { Room, RoomPhoto } from "./room.ts";

export const MODEL = "claude-opus-5-6";
export const MAX_ROUNDS = 3;
/** Input plus output of all the calls of one scan. Three rounds with 12 photos fit in it. */
export const MAX_TOKENS_PER_SCAN = 160_000;
const MAX_ANSWER_TOKENS = 16_000;

export interface Shot {
  readonly photo: RoomPhoto;
  readonly image: ImageInput;
}

export interface AiUse {
  readonly calls: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
}

/** An answer, and how far it got. */
export type State = Omit<Remembered, "mm_per_unit">;

export interface Understood {
  /** null: the AI never gave an answer that could be read. */
  readonly state: State | null;
  readonly use: AiUse;
  /** Why it stopped before being done: code of the error, or TOKEN_LIMIT. */
  readonly stopped: string | null;
}

export interface AskOptions {
  readonly ai: MeteredAi;
  readonly meta: Omit<CallMeta, "purpose">;
  readonly engine: Engine;
  readonly maxTokens?: number;
  /** Where it was cut the last time. */
  readonly from: State | null;
  /** Called with each answer as soon as it is in, so that it is never paid twice. */
  readonly keep: (state: State) => Promise<void>;
}

/** Asks, builds, looks at what came out and asks again only about what failed. */
export async function understand(
  room: Room,
  shots: readonly Shot[],
  options: AskOptions,
): Promise<Understood> {
  const limit = options.maxTokens ?? MAX_TOKENS_PER_SCAN;
  const use = { calls: 0, inputTokens: 0, outputTokens: 0 };
  const spent = () => (options.from?.tokens ?? 0) + use.inputTokens + use.outputTokens;
  const known = new Set(room.boxes.map((box) => box.id));
  let answer: Answer | null = options.from?.answer ?? null;
  let rounds = options.from?.rounds ?? 0;
  let faults: readonly Fault[] = [];
  let preview: Uint8Array | null = null;

  const save = async (done: boolean): Promise<State | null> => {
    if (!answer) return null;
    const state = { answer, done, rounds, tokens: spent() };
    await options.keep(state);
    return state;
  };
  const stop = async (stopped: string): Promise<Understood> => ({
    state: await save(rounds >= MAX_ROUNDS),
    use,
    stopped,
  });
  const check = async (said: Answer): Promise<void> => {
    const resolved = resolve(said, room);
    const more = rounds < MAX_ROUNDS;
    const built = await build(room, resolved, { ...options.engine, preview: more });
    preview = built.preview;
    faults = [...resolved.faults, ...buildFaults(resolved.equipment, built.simplified)];
  };

  if (answer) await check(answer);
  while (rounds < MAX_ROUNDS && !(answer && faults.length === 0)) {
    const looked = answer ? shotsFor(shots, faults) : shots;
    const photos = looked.map((s) => s.photo);
    const prompt = answer
      ? correctionPrompt(room, photos, answer, faults, preview !== null)
      : firstPrompt(room, photos);
    const images = looked.map((s) => s.image);
    if (answer && preview) {
      images.push({ mediaType: "image/png", base64: Buffer.from(preview).toString("base64") });
    }
    const next = estimate(prompt, photos, images.length - photos.length);
    if (spent() + next > limit) return stop("TOKEN_LIMIT");

    let said: unknown;
    try {
      const response = await options.ai.generateObject(
        {
          model: MODEL,
          system: SYSTEM,
          prompt,
          images,
          schema: SCHEMA,
          toolName: "describe_room",
          maxTokens: MAX_ANSWER_TOKENS,
          effort: "medium",
        },
        { ...options.meta, purpose: "scan" },
      );
      count(use, response.usage);
      said = response.output;
    } catch (error) {
      // An answer whose cost was not written down is not used (ai-adapter's rule).
      if (!(error instanceof AiError) || error instanceof CostLedgerError) throw error;
      if (error.code !== "NOT_CONFIGURED") count(use, error.usage);
      if (error.code !== "BAD_OUTPUT") return stop(error.code);
    }
    rounds += 1;
    const read = Answer.safeParse(said);
    if (!read.success) {
      if (rounds >= MAX_ROUNDS) return stop("BAD_OUTPUT");
      await save(false);
      continue;
    }

    answer = answer ? merge(answer, read.data, faults, known) : read.data;
    await save(false);
    await check(answer);
  }
  return { state: await save(true), use, stopped: null };
}

/** Pieces that the engine could not make, said as faults of their boxes. */
export function buildFaults(
  equipment: readonly { id: string; nombre: string; bultos: readonly string[] }[],
  simplified: ReadonlyMap<string, string>,
): Fault[] {
  return equipment.flatMap(({ id, nombre, bultos }) => {
    const reason = simplified.get(id);
    if (reason === undefined) return [];
    const why = reason.replace(/\.$/, "");
    return [{ about: bultos.map(boxOf), message: `«${nombre}» (${bultos.join(", ")}): ${why}.` }];
  });
}

function count(
  use: { calls: number; inputTokens: number; outputTokens: number },
  more?: { inputTokens: number; outputTokens: number },
): void {
  use.calls += 1;
  use.inputTokens += more?.inputTokens ?? 0;
  use.outputTokens += more?.outputTokens ?? 0;
}

/** Only the photos where something that failed can be seen. If it is in none, all of them. */
function shotsFor(shots: readonly Shot[], faults: readonly Fault[]): readonly Shot[] {
  const about = new Set(faults.flatMap((f) => f.about));
  const some = shots.filter(({ photo }) => photo.sees.some((id) => about.has(id)));
  return some.length > 0 ? some : shots;
}

/** On the high side: Opus takes about a token per 750 pixels, up to 4.800 per image. */
function estimate(prompt: string, photos: readonly RoomPhoto[], previews: number): number {
  const text = (SYSTEM.length + prompt.length + JSON.stringify(SCHEMA).length) / 2.5;
  const seen = photos.reduce(
    (sum, p) => sum + Math.min(4800, (p.width_px * p.height_px) / 750),
    previews * 400,
  );
  return Math.ceil(text + seen + MAX_ANSWER_TOKENS);
}
