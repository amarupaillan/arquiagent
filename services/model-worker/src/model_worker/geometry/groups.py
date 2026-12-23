"""Which points go together."""

from __future__ import annotations

import numpy as np

from model_worker.scene import Floats, Ints


def touching(points: Floats, size: float) -> list[Ints]:
    """Points in touching cubes belong together."""
    cubes, owner = np.unique(np.floor(points / size).astype(np.int64), axis=0, return_inverse=True)
    owner = owner.ravel()
    index = {(int(x), int(y), int(z)): i for i, (x, y, z) in enumerate(cubes)}
    group = np.full(len(cubes), -1, dtype=np.int64)
    around = [(a, b, c) for a in (-1, 0, 1) for b in (-1, 0, 1) for c in (-1, 0, 1)]
    count = 0
    for seed in range(len(cubes)):
        if group[seed] >= 0:
            continue
        group[seed], stack = count, [seed]
        while stack:
            x, y, z = (int(v) for v in cubes[stack.pop()])
            for a, b, c in around:
                other = index.get((x + a, y + b, z + c))
                if other is not None and group[other] < 0:
                    group[other] = count
                    stack.append(other)
        count += 1
    return [np.flatnonzero(group[owner] == i) for i in range(count)]
