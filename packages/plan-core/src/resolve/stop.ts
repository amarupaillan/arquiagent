import type { Command, CommandOption, Resolved } from "@arquiagent/plan-contract";

/** Corta la resolución con una pregunta o un error. No sale de `resolveCommand`. */
export class Stop extends Error {
  readonly resolved: Exclude<Resolved, { kind: "ops" }>;

  constructor(resolved: Exclude<Resolved, { kind: "ops" }>) {
    super(resolved.kind);
    this.name = "Stop";
    this.resolved = resolved;
  }
}

export function stop(message: string): never {
  throw new Stop({ kind: "error", message });
}

export function ask(text: string, options: CommandOption[]): never {
  throw new Stop({ kind: "question", text, options });
}

export const option = (label: string, command: Command): CommandOption => ({ label, command });
