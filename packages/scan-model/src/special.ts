/**
 * The special piece: a short expression that the model writes when no template fits.
 *
 * It is text from outside that ends up in a program, so it never gets there. It is read with the
 * small grammar below into a tree, and what the engine receives is written again from that tree.
 * Whatever this file does not know how to read does not exist: no names, no strings, no loops, no
 * files.
 *
 *   piece := shape ("|" step)*
 *   shape := box(x, y, z) | cyl(r, h) | cone(r0, r1, h) | sphere(r) | extrude2d([(x, y), …], z0, z1)
 *            each one but the last with at=(x, y, z); cyl also with axis=x|y|z
 *   step  := move(x, y, z) | rot(x, y, z) | add(piece) | cut(piece) | intersect(piece)
 */
export const SPECIAL_LIMITS = {
  chars: 1500,
  /** Shapes and steps, all together. */
  nodes: 40,
  /** Pieces inside pieces. */
  depth: 4,
  points: 40,
  /** Largest number, in mm or degrees. */
  number: 20_000,
} as const;

type Triple = readonly [number, number, number];
const AXES = ["x", "y", "z"] as const;

type Shape =
  | { kind: "box"; size: Triple; at: Triple }
  | { kind: "cyl"; r: number; h: number; axis: (typeof AXES)[number]; at: Triple }
  | { kind: "cone"; r0: number; r1: number; h: number; at: Triple }
  | { kind: "sphere"; r: number; at: Triple }
  | { kind: "extrude2d"; points: readonly (readonly [number, number])[]; z0: number; z1: number };

type Step =
  { kind: "move" | "rot"; by: Triple } | { kind: "add" | "cut" | "intersect"; piece: Special };

export interface Special {
  readonly shape: Shape;
  readonly steps: readonly Step[];
}

/** Its message is in Spanish and says what to correct. */
export class SpecialRejected extends Error {}

export function parseSpecial(text: string): Special {
  if (text.length > SPECIAL_LIMITS.chars) {
    throw new SpecialRejected(`es más larga que ${SPECIAL_LIMITS.chars} letras`);
  }
  const reader = new Reader(tokens(text));
  const piece = reader.piece(1);
  reader.end();
  return piece;
}

const TOKEN = /\s*(?:(\d{1,6}(?:\.\d{1,6})?)|([A-Za-z_][A-Za-z0-9_]*)|([()[\],|=-]))/y;

function tokens(text: string): string[] {
  const found: string[] = [];
  const clean = text.trimEnd();
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < clean.length) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(clean);
    if (!match) throw new SpecialRejected(`trae algo que no se permite en la letra ${at + 1}`);
    found.push(match[1] ?? match[2] ?? match[3] ?? "");
  }
  return found;
}

class Reader {
  private at = 0;
  private nodes = 0;

  private readonly tokens: readonly string[];

  constructor(tokens: readonly string[]) {
    this.tokens = tokens;
  }

  end(): void {
    if (this.at < this.tokens.length) throw this.unexpected();
  }

  piece(depth: number): Special {
    if (depth > SPECIAL_LIMITS.depth) {
      throw new SpecialRejected(`tiene más de ${SPECIAL_LIMITS.depth} niveles`);
    }
    const shape = this.shape();
    const steps: Step[] = [];
    while (this.accept("|")) steps.push(this.step(depth));
    return { shape, steps };
  }

  private shape(): Shape {
    const kind = this.name();
    switch (kind) {
      case "box": {
        const size: Triple = [this.size(), this.more(this.size), this.more(this.size)];
        return { kind, size, at: this.place() };
      }
      case "cyl": {
        const [r, h] = [this.size(), this.more(this.size)];
        let axis: (typeof AXES)[number] = "z";
        let at: Triple = [0, 0, 0];
        const seen = new Set<string>();
        while (!this.accept(")")) {
          this.expect(",");
          const key = this.next();
          if ((key !== "at" && key !== "axis") || seen.has(key)) throw this.unexpected(key);
          seen.add(key);
          this.expect("=");
          if (key === "at") at = this.triple();
          else {
            const value = this.next();
            const known = AXES.find((a) => a === value);
            if (!known) throw this.unexpected(value);
            axis = known;
          }
        }
        return { kind, r, h, axis, at };
      }
      case "cone": {
        const [r0, r1] = [this.number(), this.more(this.number)];
        if (r0 < 0 || r1 < 0 || r0 + r1 < 1) throw new SpecialRejected("trae un cono sin radio");
        const h = this.more(this.size);
        return { kind, r0, r1, h, at: this.place() };
      }
      case "sphere": {
        const r = this.size();
        return { kind, r, at: this.place() };
      }
      case "extrude2d": {
        const points = this.points();
        const [z0, z1] = [this.more(this.number), this.more(this.number)];
        this.expect(")");
        if (z1 - z0 < 1) throw new SpecialRejected("trae un extrude2d sin alto");
        return { kind, points, z0, z1 };
      }
      default:
        throw new SpecialRejected(`«${kind.slice(0, 30)}» no está en la lista de formas`);
    }
  }

  private step(depth: number): Step {
    const kind = this.name();
    switch (kind) {
      case "move":
      case "rot": {
        const by: Triple = [this.number(), this.more(this.number), this.more(this.number)];
        this.expect(")");
        return { kind, by };
      }
      case "add":
      case "cut":
      case "intersect": {
        const piece = this.piece(depth + 1);
        this.expect(")");
        return { kind, piece };
      }
      default:
        throw new SpecialRejected(`«${kind.slice(0, 30)}» no está en la lista de pasos`);
    }
  }

  /** Reads `name(`. */
  private name(): string {
    if (++this.nodes > SPECIAL_LIMITS.nodes) {
      throw new SpecialRejected(`tiene más de ${SPECIAL_LIMITS.nodes} formas y pasos`);
    }
    const name = this.next();
    if (!/^[A-Za-z_]/.test(name)) throw this.unexpected(name);
    this.expect("(");
    return name;
  }

  /** `)` or `, at=(x, y, z))`. */
  private place(): Triple {
    if (this.accept(")")) return [0, 0, 0];
    for (const token of [",", "at", "="]) this.expect(token);
    const at = this.triple();
    this.expect(")");
    return at;
  }

  private triple(): Triple {
    this.expect("(");
    const value: Triple = [this.number(), this.more(this.number), this.more(this.number)];
    this.expect(")");
    return value;
  }

  private points(): [number, number][] {
    const points: [number, number][] = [];
    this.expect("[");
    do {
      if (points.length === SPECIAL_LIMITS.points) {
        throw new SpecialRejected(`tiene un contorno de más de ${SPECIAL_LIMITS.points} puntos`);
      }
      this.expect("(");
      points.push([this.number(), this.more(this.number)]);
      this.expect(")");
    } while (this.accept(","));
    this.expect("]");
    if (points.length < 3) throw new SpecialRejected("tiene un contorno de menos de 3 puntos");
    return points;
  }

  private more<T>(read: () => T): T {
    this.expect(",");
    return read.call(this);
  }

  private number(): number {
    const sign = this.accept("-") ? -1 : 1;
    const token = this.next();
    if (!/^\d/.test(token)) throw this.unexpected(token);
    const value = Number(token);
    if (value > SPECIAL_LIMITS.number) {
      throw new SpecialRejected(`trae un número mayor que ${SPECIAL_LIMITS.number}`);
    }
    return sign * value;
  }

  private size(): number {
    const value = this.number();
    if (value < 1) throw new SpecialRejected("trae una medida menor que 1 mm");
    return value;
  }

  private next(): string {
    const token = this.tokens[this.at];
    if (token === undefined) throw new SpecialRejected("está cortada");
    this.at += 1;
    return token;
  }

  private accept(token: string): boolean {
    if (this.tokens[this.at] !== token) return false;
    this.at += 1;
    return true;
  }

  private expect(token: string): void {
    const found = this.next();
    if (found !== token) throw this.unexpected(found);
  }

  private unexpected(token = this.tokens[this.at] ?? ""): SpecialRejected {
    return new SpecialRejected(`trae «${token.slice(0, 30)}» donde no corresponde`);
  }
}

const num = (value: number): string => String(Math.round(value * 1e4) / 1e4 + 0);
export const list = (values: readonly number[]): string => `(${values.map(num).join(", ")})`;

/** Writes the piece for the engine, with every length times `k`. Angles stay as they are. */
export function writeSpecial({ shape, steps }: Special, k = 1): string {
  const sized = (values: readonly number[]) => values.map((v) => v * k);
  const text = [writeShape(shape, sized)];
  for (const step of steps) {
    if ("by" in step) {
      text.push(`${step.kind}${list(step.kind === "move" ? sized(step.by) : step.by)}`);
    } else text.push(`${step.kind}(${writeSpecial(step.piece, k)})`);
  }
  return text.join(" | ");
}

function writeShape(shape: Shape, sized: (values: readonly number[]) => number[]): string {
  if (shape.kind === "extrude2d") {
    const points = shape.points.map((p) => list(sized(p))).join(", ");
    return `extrude2d([${points}], ${sized([shape.z0, shape.z1]).map(num).join(", ")})`;
  }
  const at = `at=${list(sized(shape.at))}`;
  const call = (values: readonly number[], more = "") =>
    `${shape.kind}(${sized(values).map(num).join(", ")}, ${more}${at})`;
  if (shape.kind === "box") return call(shape.size);
  if (shape.kind === "cyl") return call([shape.r, shape.h], `axis=${shape.axis}, `);
  if (shape.kind === "cone") return call([shape.r0, shape.r1, shape.h]);
  return call([shape.r]);
}
