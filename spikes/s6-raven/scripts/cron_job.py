"""Registro y limpieza del cron de prueba del spike S6 (vía RPC de `raven serve`).

  add     crea el job (cron.save) desde una sesión abierta y escucha N segundos,
          porque un job con canal tui solo dispara mientras su sesión está abierta.
  list    lista los jobs (cron.list).
  delete  elimina el job por nombre (cron.list + cron.delete). Idempotente.

Uso:
  python scripts/cron_job.py add --expr "*/2 * * * *" --tz America/Santiago --listen 600
  python scripts/cron_job.py delete
"""

from __future__ import annotations

import argparse
import asyncio
import os
from pathlib import Path
from typing import Any

import aiohttp
from rpc import EventLog, open_rpc

RUNTIME_DIR = Path(os.environ.get("S6_RUNTIME_DIR", "/tmp/s6-raven-runtime"))
JOB_NAME = "s6-raven-demo-cron"
JOB_MESSAGE = (
    "S6_TASK Usa arquiagent-demo: NOTE_NAME=auto NOTE_TEXT=disparo automatico del cron S6 "
    "(job s6-raven-demo-cron)"
)


def _jobs(result: Any) -> list[dict[str, Any]]:
    if isinstance(result, dict):
        for key in ("jobs", "items"):
            if isinstance(result.get(key), list):
                return list(result[key])
    if isinstance(result, list):
        return list(result)
    return []


async def add(args: argparse.Namespace, log: EventLog) -> None:
    async with aiohttp.ClientSession() as http:
        ws, rpc = await open_rpc(http, log)
        try:
            session = await rpc.request("session.create", {"title": "S6 cron"})
            log.write("session", {"session_key": session["session_id"]})
            await rpc.request("turn.subscribe", {"session_key": session["session_id"]})
            saved = await rpc.request(
                "cron.save",
                {
                    "kind": "cron",
                    "name": JOB_NAME,
                    "message": JOB_MESSAGE,
                    "expr": args.expr,
                    "tz": args.tz,
                },
            )
            log.write("cron_saved", saved)
            # El turno del cron responde solo con el acuse del spawn; el resultado del
            # subagente llega después a la conversación `cron:<id>`. Suscribirse a esa
            # conversación es lo que entrega ese resultado a este cliente.
            job_id = saved["job"]["id"]
            log.write(
                "subscribed_cron_conversation",
                await rpc.request("turn.subscribe", {"session_key": f"cron:{job_id}"}),
            )
            await rpc.listen(args.listen)
        finally:
            await ws.close()


async def delete(log: EventLog) -> None:
    async with aiohttp.ClientSession() as http:
        ws, rpc = await open_rpc(http, log)
        try:
            listed = await rpc.request("cron.list", {})
            removed = 0
            for job in _jobs(listed):
                if job.get("name") == JOB_NAME:
                    await rpc.request("cron.delete", {"id": job["id"]})
                    removed += 1
            log.write("cron_deleted", {"removed": removed})
        finally:
            await ws.close()


async def list_jobs(log: EventLog) -> None:
    async with aiohttp.ClientSession() as http:
        ws, rpc = await open_rpc(http, log)
        try:
            log.write("cron_list", await rpc.request("cron.list", {}))
        finally:
            await ws.close()


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    sub = parser.add_subparsers(dest="cmd", required=True)
    p_add = sub.add_parser("add")
    p_add.add_argument("--expr", default="*/2 * * * *")
    p_add.add_argument("--tz", default="America/Santiago")
    p_add.add_argument("--listen", type=float, default=600.0)
    sub.add_parser("delete")
    sub.add_parser("list")
    args = parser.parse_args()
    log = EventLog(RUNTIME_DIR / f"cron-{args.cmd}.jsonl")
    try:
        if args.cmd == "add":
            asyncio.run(add(args, log))
        elif args.cmd == "delete":
            asyncio.run(delete(log))
        else:
            asyncio.run(list_jobs(log))
    finally:
        log.close()


if __name__ == "__main__":
    main()
