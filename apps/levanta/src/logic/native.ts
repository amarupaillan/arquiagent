interface Lent {
  release(): void;
}

/** Runs with things the phone lends, such as images, and gives them all back, also when it fails. */
export async function holding<T>(work: (hold: <L extends Lent>(one: L) => L) => Promise<T>) {
  const held: Lent[] = [];
  const hold = <L extends Lent>(one: L): L => {
    held.push(one);
    return one;
  };
  try {
    return await work(hold);
  } finally {
    held.forEach(letGo);
  }
}

/** Not being able to give one back only costs memory. */
export function letGo(one: Lent): void {
  try {
    one.release();
  } catch {
    // It had already gone.
  }
}

/**
 * The smallest picture whose longest side is enough, with the 4:3 of the sensor so that it sees the
 * same. With less memory in use, Android does not give up turning it upright.
 */
export function pictureSizeFor(sizes: readonly string[], side: number): string | undefined {
  return sizes
    .flatMap((size) => {
      const [, width, height] = /^(\d+)x(\d+)$/.exec(size) ?? [];
      const [long, short] = [Number(width), Number(height)].sort((a, b) => b - a) as [
        number,
        number,
      ];
      return long >= side && Math.abs(long / short - 4 / 3) < 0.02 ? [{ size, long }] : [];
    })
    .sort((a, b) => a.long - b.long)[0]?.size;
}
