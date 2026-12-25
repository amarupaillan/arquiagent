"""The render worker in Modal: a small web door and a graphics card that is paid by the second.

    uv run --group modal modal deploy modal_app.py

The door only opens with a proxy token of the workspace (`Modal-Key` and `Modal-Secret`); without it
Modal answers 401 before any of this runs, and nothing is charged for a card. Limits of what one
order can cost: a single card at a time, a time after which it is cut, no more processor nor memory
than what is asked for, and `once`. That last one is needed because `retries=0` is not enough: Modal
starts an order again if it takes the machine away or the container dies, and with a card that
cannot be turned off (modal.com/docs/guide/preemption). The second time it stops without rendering.
What cuts everything, whatever happens, is the budget of the account.
"""

from __future__ import annotations

import sys
import time
from pathlib import Path
from typing import Any

import modal

HERE = Path(__file__).parent
if modal.is_local():
    sys.path.insert(0, str(HERE / "src"))

# The cheapest one. With these seconds an order and one more start, if Modal takes the machine away,
# add up to USD 0.195.
GPU = "T4"
CORES = 4
GIB = 16
# Bringing Blender up, and the longest a render may take after that. The app counts both for its cap
# (`apps/web/lib/renders/engine.ts`): change them together.
START_SECONDS = 180
MOST_SECONDS = 420
# What is left for the final pass after building the scene, cleaning the grain and saving.
RENDER_SECONDS = 300
# How long the card waits for another photo before it goes away. It is paid too.
IDLE_SECONDS = 20

app = modal.App("arquiagent-render")
steps = modal.Dict.from_name("arquiagent-render-steps", create_if_missing=True)
# The orders that began to render (`once`).
begun = modal.Dict.from_name("arquiagent-render-begun", create_if_missing=True)
# The call each order got: one whose answer was lost on the way is not rendered, nor paid, twice.
orders = modal.Dict.from_name("arquiagent-render-orders", create_if_missing=True)

base = modal.Image.debian_slim(python_version="3.13")
blender = (
    base.apt_install("xorg", "libxkbcommon0", "libgl1", "libegl1", "ffmpeg")
    .uv_pip_install("bpy==5.3.1")
    .add_local_python_source("render_worker")
    .add_local_file(HERE / "../../apps/web/public/estudio/patio.hdr", "/assets/patio.hdr")
)
door = base.uv_pip_install("fastapi==0.168.1", "starlette==1.10.0").add_local_python_source(
    "render_worker"
)


@app.function(
    image=blender,
    gpu=GPU,
    # What is asked for and the most it can take: without the second, more is used and charged.
    cpu=(CORES, CORES),
    memory=(GIB * 1024, GIB * 1024),
    startup_timeout=START_SECONDS,
    timeout=MOST_SECONDS,
    scaledown_window=IDLE_SECONDS,
    max_containers=1,
    retries=0,
)
def render(block: bytes, order: str) -> dict[str, Any]:
    from render_worker.once import once

    return once(begun, order, lambda: photo_of(block))


def photo_of(block: bytes) -> dict[str, Any]:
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
            natural=True,
        )
        return {
            "image": out.read_bytes(),
            "seconds": round(time.monotonic() - started, 1),
            "device": photo.device,
        }


@app.function(image=door, max_containers=2, scaledown_window=10, timeout=120)
@modal.concurrent(max_inputs=20)
@modal.asgi_app(requires_proxy_auth=True)
def web() -> Any:
    from render_worker.door import Gone, Waiting, create_door

    class Modal:
        limits = {
            "gpu": GPU,
            "cores": CORES,
            "gib": GIB,
            "start": START_SECONDS,
            "most": MOST_SECONDS,
            "idle": IDLE_SECONDS,
        }

        async def spawn(self, block: bytes, order: str) -> str:
            return str((await render.spawn.aio(block, order)).object_id)

        async def result(self, call: str) -> dict[str, Any]:
            try:
                return await modal.FunctionCall.from_id(call).get.aio(timeout=0)
            except TimeoutError:
                # The one of Python. A render that ran out of time raises another, of Modal's own.
                raise Waiting from None
            except (modal.exception.NotFoundError, modal.exception.OutputExpiredError):
                raise Gone from None

        async def started(self, call: str) -> bool:
            return bool(await steps.get.aio(call))

        async def cancel(self, call: str) -> None:
            await modal.FunctionCall.from_id(call).cancel.aio(terminate_containers=True)

        async def order(self, name: str) -> str | None:
            return await orders.get.aio(name)

        async def keep_order(self, name: str, call: str) -> bool:
            return bool(await orders.put.aio(name, call, skip_if_exists=True))

    return create_door(Modal())
