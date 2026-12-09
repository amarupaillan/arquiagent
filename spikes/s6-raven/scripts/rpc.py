"""Helper JSON-RPC 2.0 sobre WebSocket para `raven serve` (ruta /rpc, loopback).

Autenticación: header `X-Raven-Token` con el token de `<RAVEN_HOME>/serve.json`.
Las notificaciones (`method: event`) se entregan a un registrador JSONL.
"""

from __future__ import annotations

import json
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import aiohttp
from s6common import raven_home


def read_serve_state() -> tuple[int, str]:
    state = json.loads((raven_home() / "serve.json").read_text(encoding="utf-8"))
    return int(state["port"]), str(state["token"])


class EventLog:
    """Escribe cada mensaje recibido en JSONL y lo imprime en una línea corta."""

    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self._handle = path.open("a", encoding="utf-8")

    def write(self, kind: str, payload: Any) -> None:
        entry = {"ts": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "kind": kind, "payload": payload}
        self._handle.write(json.dumps(entry, ensure_ascii=False) + "\n")
        self._handle.flush()
        text = json.dumps(payload, ensure_ascii=False)
        print(f"[{entry['ts']}] {kind} {text[:180]}", flush=True)

    def close(self) -> None:
        self._handle.close()


class RpcConnection:
    def __init__(self, ws: aiohttp.ClientWebSocketResponse, log: EventLog) -> None:
        self._ws = ws
        self._log = log
        self._next_id = 0

    async def request(self, method: str, params: dict[str, Any], timeout: float = 180.0) -> Any:
        self._next_id += 1
        rid = self._next_id
        await self._ws.send_str(
            json.dumps({"jsonrpc": "2.0", "id": rid, "method": method, "params": params})
        )
        deadline = time.monotonic() + timeout
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError(f"{method}: sin respuesta")
            msg = await self._ws.receive(timeout=remaining)
            if msg.type != aiohttp.WSMsgType.TEXT:
                raise RuntimeError(f"conexión cerrada ({msg.type}) esperando {method}")
            data = json.loads(msg.data)
            if data.get("id") == rid:
                if "error" in data:
                    raise RuntimeError(f"{method}: {data['error']}")
                return data["result"]
            self._log.write("event", data)

    async def listen(
        self, seconds: float, stop: Callable[[dict[str, Any]], bool] | None = None
    ) -> None:
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline:
            try:
                msg = await self._ws.receive(timeout=max(0.5, deadline - time.monotonic()))
            except TimeoutError:
                break
            if msg.type != aiohttp.WSMsgType.TEXT:
                break
            data = json.loads(msg.data)
            self._log.write("event", data)
            if stop is not None and stop(data):
                break


async def open_rpc(http: aiohttp.ClientSession, log: EventLog):  # type: ignore[no-untyped-def]
    port, token = read_serve_state()
    ws = await http.ws_connect(f"http://127.0.0.1:{port}/rpc", headers={"X-Raven-Token": token})
    return ws, RpcConnection(ws, log)
