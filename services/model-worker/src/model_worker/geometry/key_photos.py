"""The few photos that the big model looks at."""

from __future__ import annotations

import numpy as np

from model_worker.scene import Floats, Ints

FEWEST, MOST = 8, 12


def choose(counts: Ints, positions: Floats, directions: Floats) -> list[int]:
    """`counts`: photos × things, how many points of each thing the photo shows. First, the photos
    that show what is still missing; then, up to eight, the ones least like those already chosen."""
    total = len(counts)
    if total <= FEWEST:
        return list(range(total))
    best = counts.max(axis=0, initial=0)
    share = counts / np.maximum(best, 1)
    missing = best > 0
    chosen: list[int] = []
    while missing.any() and len(chosen) < MOST:
        gain = ((counts > 0) & missing).sum(axis=1) + 0.5 * (share * missing).sum(axis=1)
        gain[chosen] = -1
        pick = int(np.argmax(gain))
        chosen.append(pick)
        missing &= counts[pick] == 0
    size = max(float(np.ptp(positions, axis=0).max()), 1e-9)
    while len(chosen) < FEWEST:
        far = np.min(
            [
                np.linalg.norm(positions - positions[i], axis=1) / size
                + 1
                - directions @ directions[i]
                for i in chosen or [0]
            ],
            axis=0,
        )
        far[chosen] = -1
        chosen.append(int(np.argmax(far)))
    return sorted(chosen)
