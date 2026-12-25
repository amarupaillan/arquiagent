"""An order is worked out once. Modal starts it again if it takes the machine away or it dies."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any, Protocol


class Marks(Protocol):
    def put(self, key: str, value: Any, *, skip_if_exists: bool) -> bool:
        """False: it was there already."""
        ...


class AlreadyBegun(Exception):
    """This order began before. What it cost until then is paid, and it is not paid again."""


def once[Done](marks: Marks, order: str, work: Callable[[], Done]) -> Done:
    # Marked before the work: if the mark fails, or the machine goes right after, nothing is worked
    # out, and that is the cheap side to fall on.
    if not marks.put(order, True, skip_if_exists=True):
        raise AlreadyBegun(order)
    return work()
