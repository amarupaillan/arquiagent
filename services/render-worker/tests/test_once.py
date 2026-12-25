from typing import Any

import pytest

from render_worker.once import AlreadyBegun, once


class Marks:
    """What Modal keeps: it outlives the machine."""

    def __init__(self) -> None:
        self.kept: dict[str, Any] = {}

    def put(self, key: str, value: Any, *, skip_if_exists: bool) -> bool:
        assert skip_if_exists
        if key in self.kept:
            return False
        self.kept[key] = value
        return True


class MachineTaken(BaseException):
    """The machine goes away in the middle: nothing after that runs."""


def test_an_order_that_modal_starts_again_is_not_worked_out_again() -> None:
    marks, worked = Marks(), []

    def cut() -> None:
        worked.append("first")
        raise MachineTaken

    with pytest.raises(MachineTaken):
        once(marks, "order-one", cut)
    for _ in range(3):
        with pytest.raises(AlreadyBegun):
            once(marks, "order-one", lambda: worked.append("again"))
    assert worked == ["first"]
    assert once(marks, "order-two", lambda: "photo") == "photo"


def test_without_the_mark_nothing_is_worked_out() -> None:
    class Down(Marks):
        def put(self, key: str, value: Any, *, skip_if_exists: bool) -> bool:
            raise ConnectionError

    worked: list[str] = []
    with pytest.raises(ConnectionError):
        once(Down(), "order-one", lambda: worked.append("x"))
    assert worked == []
