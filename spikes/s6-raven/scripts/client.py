"""Cliente WebSocket del spike S6: abre sesión en `raven serve`, envía una tarea y registra eventos.

Uso:
  python scripts/client.py "<tarea>" [--wait 240]      envía la tarea y espera message.complete
  python scripts/client.py --listen 600                solo escucha (p. ej. disparos del cron)
Todo se registra en S6_RUNTIME_DIR/client-events.jsonl (o --out).
"""

from __future__ import annotations

import argparse
import asyncio
import os
from pathlib import Path

import aiohttp
from rpc import EventLog, open_rpc

RUNTIME_DIR = Path(os.environ.get("S6_RUNTIME_DIR", "/tmp/s6-raven-runtime"))
TURN_END = "message.complete"


def _is_turn_end(data: dict[str, object]) -> bool:
    params = data.get("params")
    event = params.get("event") if isinstance(params, dict) else None
    return isinstance(event, dict) and event.get("type") == TURN_END


async def run(text: str | None, wait_s: float, listen_s: float, out: Path) -> None:
    log = EventLog(out)
    async with aiohttp.ClientSession() as http:
        ws, rpc = await open_rpc(http, log)
        try:
            session = await rpc.request("session.create", {"title": "S6 cliente"})
            key = session["session_id"]
            log.write("session", {"session_key": key})
            log.write("subscribed", await rpc.request("turn.subscribe", {"session_key": key}))
            if text is None:
                await rpc.listen(listen_s)
            else:
                log.write(
                    "turn_sent",
                    await rpc.request("turn.send", {"session_key": key, "content": text}),
                )
                await rpc.listen(wait_s, stop=_is_turn_end)
        finally:
            await ws.close()
            log.close()


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("text", nargs="?", default=None)
    parser.add_argument("--wait", type=float, default=240.0)
    parser.add_argument("--listen", type=float, default=0.0)
    parser.add_argument("--out", type=Path, default=RUNTIME_DIR / "client-events.jsonl")
    args = parser.parse_args()
    if args.text is None and args.listen <= 0:
        parser.error("indique una tarea o --listen N")
    asyncio.run(run(args.text, args.wait, args.listen, args.out))


if __name__ == "__main__":
    main()
