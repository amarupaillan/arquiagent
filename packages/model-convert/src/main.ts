import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

import { Refused } from "./glb.ts";
import { type Failure, type Format, type Size } from "./limits.ts";

/**
 * The program behind `convertModel`: a file comes in, a GLB goes out. The work happens in a worker,
 * because it never stops to breathe; the main thread watches its memory, its time, and that who
 * asked is still there.
 * The exit says why it could not: one word on stderr.
 */
interface Job {
  bytes: Uint8Array;
  format: Format;
  like?: Size;
}

const fail = (why: Failure): never => {
  process.stderr.write(why, () => process.exit(1));
  // Nothing else may run while the word goes out.
  return undefined as never;
};

if (isMainThread) {
  const { format, like, megabytes, milliseconds } = JSON.parse(process.argv[2] ?? "{}") as Omit<
    Job,
    "bytes"
  > & {
    megabytes: number;
    milliseconds: number;
  };
  // Without the server nobody would stop this program.
  const parent = process.ppid;
  setTimeout(() => fail("too_slow"), milliseconds).unref();
  setInterval(() => {
    if (process.ppid !== parent) process.exit(1);
  }, 250).unref();
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  const job: Job = { bytes: new Uint8Array(Buffer.concat(chunks)), format, ...(like && { like }) };
  let done = false;
  const end = (act: () => void): void => {
    if (done) return;
    done = true;
    clearInterval(watch);
    act();
  };
  const worker = new Worker(new URL(import.meta.url), {
    workerData: job,
    resourceLimits: { maxOldGenerationSizeMb: megabytes },
  });
  // macOS squeezes memory and leaves it out of the resident size (docs/LEARNINGS.md, W31). What the
  // worker says it holds, WebAssembly included, does not depend on the system.
  const check = (held: number): void => {
    if (held > megabytes * 1024 * 1024) end(() => fail("out_of_memory"));
  };
  const watch = setInterval(() => {
    check(process.memoryUsage.rss());
    void worker.getHeapStatistics().then(
      (heap) => check(heap.total_heap_size + heap.external_memory),
      // It just ended: "exit" tells the rest.
      () => undefined,
    );
  }, 100);
  worker.on("message", (answer: { glb: Uint8Array } | { why: Failure }) =>
    end(() => {
      if ("why" in answer) fail(answer.why);
      else process.stdout.write(answer.glb, () => process.exit(0));
    }),
  );
  worker.on("error", (error: NodeJS.ErrnoException) =>
    end(() => fail(error.code === "ERR_WORKER_OUT_OF_MEMORY" ? "out_of_memory" : "damaged")),
  );
  worker.on("exit", () => end(() => fail("damaged")));
} else {
  // three.js looks for pictures through the page. There is none here, and the pictures are not used.
  Object.assign(globalThis, { window: { innerWidth: 1, innerHeight: 1 } });
  for (const name of ["log", "info", "debug", "warn", "error"] as const)
    console[name] = () => undefined;
  const { bytes, format, like } = workerData as Job;
  const { toGlb } = await import("./read.ts");
  try {
    parentPort?.postMessage({ glb: await toGlb(bytes, format, like) });
  } catch (error) {
    parentPort?.postMessage({ why: error instanceof Refused ? error.why : "damaged" });
  }
}
