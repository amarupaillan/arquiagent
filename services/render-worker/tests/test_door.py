from typing import Any

import pytest
from test_bundle import SETTINGS, pack

pytest.importorskip("fastapi")
from fastapi.testclient import TestClient  # noqa: E402

from render_worker.door import Gone, Waiting, create_door  # noqa: E402
from render_worker.once import AlreadyBegun  # noqa: E402


class Fake:
    limits: dict[str, str | int] = {"gpu": "T4", "most": 420}

    def __init__(self) -> None:
        self.calls: list[str] = []
        self.sent: list[str] = []
        self.cancelled: list[str] = []
        self.orders: dict[str, str] = {}
        self.running: set[str] = set()
        self.answer: Any = Waiting()

    async def spawn(self, block: bytes, order: str) -> str:
        self.sent.append(order)
        self.calls.append(f"fc-0000000{len(self.calls)}")
        return self.calls[-1]

    async def result(self, call: str) -> dict[str, Any]:
        if isinstance(self.answer, Exception):
            raise self.answer
        return dict(self.answer)

    async def started(self, call: str) -> bool:
        return call in self.running

    async def cancel(self, call: str) -> None:
        self.cancelled.append(call)

    async def order(self, name: str) -> str | None:
        return self.orders.get(name)

    async def keep_order(self, name: str, call: str) -> bool:
        return self.orders.setdefault(name, call) == call


ORDER = {"X-Render-Order": "20261223T000000-abcdef01"}


def test_an_order_starts_one_render_even_if_it_is_sent_again() -> None:
    cloud = Fake()
    door = TestClient(create_door(cloud))
    first = door.post("/renders", content=pack(), headers=ORDER)
    assert (first.status_code, first.json()) == (202, {"id": "fc-00000000"})
    assert door.post("/renders", content=pack(), headers=ORDER).json() == first.json()
    assert cloud.calls == ["fc-00000000"]
    # The render gets the name of the order: by it, it knows that it began before.
    assert cloud.sent == [ORDER["X-Render-Order"]]
    other = {"X-Render-Order": "20261223T000000-abcdef02"}
    assert door.post("/renders", content=pack(), headers=other).json() == {"id": "fc-00000001"}


def test_the_same_order_twice_at_once_leaves_the_first() -> None:
    class Slow(Fake):
        async def spawn(self, block: bytes, order: str) -> str:
            # The other one got there while this one was starting.
            self.orders[ORDER["X-Render-Order"]] = "fc-firstfirst"
            return await super().spawn(block, order)

    cloud = Slow()
    reply = TestClient(create_door(cloud)).post("/renders", content=pack(), headers=ORDER)
    assert reply.json() == {"id": "fc-firstfirst"}
    assert cloud.cancelled == ["fc-00000000"]


def test_what_is_bad_starts_nothing() -> None:
    cloud = Fake()
    door = TestClient(create_door(cloud))
    assert door.post("/renders", content=b"junk", headers=ORDER).status_code == 422
    assert door.post("/renders", content=pack()).status_code == 422
    walk = {"fps": 1, "points": [{"at": i, **SETTINGS["camera"]} for i in range(2)]}
    video = pack({**SETTINGS, "walk": walk})
    assert door.post("/renders", content=video, headers=ORDER).status_code == 422
    assert (
        door.post("/renders", content=pack(), headers={"X-Render-Order": "a b"}).status_code == 422
    )
    assert door.get("/renders/other").status_code == 404
    assert door.delete("/renders/other").status_code == 404
    assert (cloud.calls, cloud.cancelled) == ([], [])


def test_says_how_it_goes_and_brings_the_photo() -> None:
    cloud = Fake()
    door = TestClient(create_door(cloud))
    see = "/renders/fc-00000000"
    assert (door.get(see).status_code, door.get(see).json()) == (202, {"state": "queued"})
    cloud.running.add("fc-00000000")
    assert door.get(see).json() == {"state": "rendering"}
    cloud.answer = {"image": b"\xff\xd8\xff", "seconds": 41.5, "device": "OPTIX"}
    photo = door.get(see)
    assert (photo.status_code, photo.content) == (200, b"\xff\xd8\xff")
    assert photo.headers["content-type"] == "image/jpeg"
    assert photo.headers["x-render-seconds"] == "41.5"
    cloud.answer = RuntimeError("path of something")
    assert (door.get(see).status_code, door.get(see).json()) == (200, {"state": "failed"})
    cloud.answer = AlreadyBegun("order-one")
    assert door.get(see).json() == {"state": "failed", "why": "cut"}
    cloud.answer = Gone()
    assert door.get(see).status_code == 410
    assert door.delete(see).status_code == 204
    assert cloud.cancelled == ["fc-00000000"]
    assert door.get("/health").json() == {"ok": True, "gpu": "T4", "most": 420}
