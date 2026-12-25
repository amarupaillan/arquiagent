"""The web door of the worker in Modal. It takes orders and says how they go; it renders nothing.

Modal itself comes in from outside (`Cloud`), so the door can be tried without an account.
"""

from __future__ import annotations

import re
from typing import Any, Protocol

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse

from render_worker.bundle import MOST_BYTES, BadBundle, read_bundle
from render_worker.once import AlreadyBegun

CALL = re.compile(r"^fc-[A-Za-z0-9]{8,64}$")
ORDER = re.compile(r"^[A-Za-z0-9-]{8,64}$")


class Waiting(Exception):
    """It has not finished."""


class Gone(Exception):
    """Modal no longer has it."""


class Cloud(Protocol):
    limits: dict[str, str | int]
    """The card and the seconds an order can take: what the app needs to know its cost."""

    async def spawn(self, block: bytes, order: str) -> str: ...
    async def result(self, call: str) -> dict[str, Any]:
        """Raises Waiting, Gone, or whatever broke the render."""
        ...

    async def started(self, call: str) -> bool: ...
    async def cancel(self, call: str) -> None: ...
    async def order(self, name: str) -> str | None: ...
    async def keep_order(self, name: str, call: str) -> bool:
        """False: that order already had a call."""
        ...


def create_door(cloud: Cloud) -> FastAPI:
    api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    def known(name: str) -> str:
        if not CALL.fullmatch(name):
            raise HTTPException(404)
        return name

    @api.get("/health")
    async def health() -> dict[str, Any]:
        """Whether the address and the token are right, and what it can cost. It starts no card."""
        return {"ok": True, **cloud.limits}

    @api.post("/renders", status_code=202)
    async def start(request: Request) -> dict[str, Any]:
        size = request.headers.get("content-length", "")
        if not size.isdigit() or int(size) > MOST_BYTES:
            raise HTTPException(413)
        order = request.headers.get("x-render-order", "")
        if not ORDER.fullmatch(order):
            raise HTTPException(422, detail="no order")
        before = await cloud.order(order)
        if before is not None:
            # The answer was lost on the way and the app asks again: it is not paid twice.
            return {"id": before}
        block = await request.body()
        try:
            # A bad order is turned down here, before a card is started for it.
            bundle = read_bundle(block)
        except BadBundle as error:
            raise HTTPException(422, detail=str(error)) from error
        if "walk" in bundle.settings:
            # It would come back as a photo, and the cap of the app counts photos.
            raise HTTPException(422, detail="videos are not made here yet")
        call = await cloud.spawn(block, order)
        if not await cloud.keep_order(order, call):
            # The same order came twice at once: the first one stays.
            await cloud.cancel(call)
            return {"id": await cloud.order(order)}
        return {"id": call}

    @api.get("/renders/{name}")
    async def see(name: str) -> Response:
        call = known(name)
        try:
            done = await cloud.result(call)
        except Waiting:
            state = "rendering" if await cloud.started(call) else "queued"
            return JSONResponse({"state": state}, status_code=202)
        except Gone:
            raise HTTPException(410) from None
        except AlreadyBegun:
            return JSONResponse({"state": "failed", "why": "cut"})
        except Exception:
            # What went wrong stays in the log of Modal: the app only needs to know that it did.
            return JSONResponse({"state": "failed"})
        return Response(
            done["image"],
            media_type="image/jpeg",
            headers={"X-Render-Seconds": str(done["seconds"]), "X-Render-Device": done["device"]},
        )

    @api.delete("/renders/{name}", status_code=204)
    async def stop(name: str) -> Response:
        await cloud.cancel(known(name))
        return Response(status_code=204)

    return api
