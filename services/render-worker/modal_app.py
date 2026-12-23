"""The render worker in Modal: a small web door and a graphics card that is paid by the second.

    uv run --group modal modal deploy modal_app.py

The door only opens with a proxy token of the workspace (`Modal-Key` and `Modal-Secret`); without it
Modal answers 401 before any of this runs, and nothing is charged for a card. Limits of what one
order can cost: a single card at a time, no retries, and a time after which it is cut.
"""

from __future__ import annotations

import re
import sys
import time
from pathlib import Path

import modal

HERE = Path(__file__).parent
if modal.is_local():
    sys.path.insert(0, str(HERE / "src"))

GPU = "L40S"
# The longest a render may take, with the time to start. The app counts with this for its cap.
MOST_SECONDS = 600
# What is left for the final pass after building the scene, cleaning the grain and saving.
RENDER_SECONDS = 420
# How long the card waits for another photo before it goes away. It is paid too.
IDLE_SECONDS = 20

app = modal.App("arquiagent-render")
steps = modal.Dict.from_name("arquiagent-render-steps", create_if_missing=True)

base = modal.Image.debian_slim(python_version="3.13")
blender = (
    base.apt_install("xorg", "libxkbcommon0", "libgl1", "libegl1")
    .uv_pip_install("bpy==5.3.1")
    .add_local_python_source("render_worker")
    .add_local_file(HERE / "../../apps/web/public/estudio/patio.hdr", "/assets/patio.hdr")
)
door = base.uv_pip_install("fastapi==0.128.0").add_local_python_source("render_worker")

CALL = re.compile(r"^fc-[A-Za-z0-9]{8,64}$")


@app.function(
    image=blender,
    gpu=GPU,
    cpu=4,
    memory=16384,
    timeout=MOST_SECONDS,
    scaledown_window=IDLE_SECONDS,
    max_containers=1,
    retries=0,
)
def render(block: bytes) -> dict:
    import tempfile

    from render_worker.bundle import read_bundle, unpack
    from render_worker.scene import render_photo

    started = time.monotonic()
    call = modal.current_function_call_id()
    steps.put(call, "render")
    bundle = read_bundle(block)
    with tempfile.TemporaryDirectory() as folder:
        unpack(bundle, Path(folder))
        out = Path(folder) / "photo.jpg"
        photo = render_photo(
            bundle.settings,
            Path(folder),
            out,
            sky=Path("/assets/patio.hdr"),
            device="gpu",
            seconds=RENDER_SECONDS,
        )
        return {
            "image": out.read_bytes(),
            "seconds": round(time.monotonic() - started, 1),
            "device": photo.device,
        }


@app.function(image=door, max_containers=2, scaledown_window=10, timeout=120)
@modal.concurrent(max_inputs=20)
@modal.asgi_app(requires_proxy_auth=True)
def web():
    from fastapi import FastAPI, HTTPException, Request, Response

    from render_worker.bundle import MOST_BYTES, BadBundle, read_bundle

    api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    def call_of(name: str) -> modal.FunctionCall:
        if not CALL.fullmatch(name):
            raise HTTPException(404)
        return modal.FunctionCall.from_id(name)

    @api.get("/health")
    async def health() -> dict:
        """Whether the address and the token are right. It starts no card."""
        return {"ok": True, "gpu": GPU}

    @api.post("/renders", status_code=202)
    async def start(request: Request) -> dict:
        size = request.headers.get("content-length", "")
        if not size.isdigit() or int(size) > MOST_BYTES:
            raise HTTPException(413)
        block = await request.body()
        try:
            # A bad order is turned down here, before a card is started for it.
            read_bundle(block)
        except BadBundle as error:
            raise HTTPException(422, detail=str(error)) from error
        call = await render.spawn.aio(block)
        return {"id": call.object_id}

    @api.get("/renders/{name}")
    async def see(name: str) -> Response:
        from fastapi.responses import JSONResponse

        call = call_of(name)
        try:
            done = await call.get.aio(timeout=0)
        except TimeoutError:
            running = await steps.get.aio(name)
            return JSONResponse({"state": "rendering" if running else "queued"}, status_code=202)
        except modal.exception.NotFoundError:
            raise HTTPException(404) from None
        except modal.exception.OutputExpiredError:
            raise HTTPException(410) from None
        except Exception:
            # What went wrong stays in the log of Modal: the app only needs to know that it did.
            return JSONResponse({"state": "failed"}, status_code=200)
        return Response(
            done["image"],
            media_type="image/jpeg",
            headers={"X-Render-Seconds": str(done["seconds"]), "X-Render-Device": done["device"]},
        )

    @api.delete("/renders/{name}", status_code=204)
    async def stop(name: str) -> Response:
        await call_of(name).cancel.aio(terminate_containers=True)
        return Response(status_code=204)

    return api
