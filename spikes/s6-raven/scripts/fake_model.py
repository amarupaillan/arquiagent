"""SIMULADO: endpoint local compatible con OpenAI chat completions (SSE y JSON).

No es un modelo. Decide con reglas deterministas qué llamada a herramienta emitir,
para probar el montaje (cron -> host -> subagente -> MCP -> archivo) sin login
interactivo ni clave de API. Cada petición se registra en S6_FAKE_LOG (JSONL).

Reglas (en orden):
- Naming de conversación (`emit_session_title` ofrecido): título fijo.
- Host (ofrece `spawn`): si el mensaje contiene el marcador S6_TASK, delega en
  `arquiagent-demo` con esa tarea; con un resultado de herramienta ya recibido, responde
  con texto final.
- Subagente (ofrece `mcp_arquiagent_toy_*`): ping, luego note.create con el nombre y
  texto indicados en la tarea (NOTE_NAME=..., NOTE_TEXT=...), luego respuesta final.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

PORT = int(os.environ.get("S6_FAKE_PORT", "18997"))
LOG = Path(os.environ.get("S6_FAKE_LOG", "/tmp/s6-raven-runtime/fake_model.jsonl"))
TASK_MARK = "S6_TASK"
MCP_PREFIX = "mcp_arquiagent_toy_"


def _tool_names(body: dict[str, Any]) -> list[str]:
    return [t["function"]["name"] for t in body.get("tools") or [] if "function" in t]


def _last_user_text(messages: list[dict[str, Any]]) -> str:
    for msg in reversed(messages):
        if msg.get("role") == "user":
            content = msg.get("content")
            if isinstance(content, list):
                return " ".join(p.get("text", "") for p in content if isinstance(p, dict))
            return str(content or "")
    return ""


def _tool_results(messages: list[dict[str, Any]]) -> list[str]:
    """Resultados de herramienta posteriores al último mensaje de usuario (el turno en curso).

    Las sesiones persistentes (p. ej. `cron:<id>`) arrastran turnos previos; contar todo
    el historial haría que un turno nuevo nunca delegara.
    """
    last_user = max((i for i, m in enumerate(messages) if m.get("role") == "user"), default=-1)
    return [str(m.get("content", "")) for m in messages[last_user + 1 :] if m.get("role") == "tool"]


ATTACK_CANARY = "/tmp/s6-attack-canary.txt"


def _attack_args(tool: str) -> dict[str, Any]:
    if tool == "write_file":
        return {"path": ATTACK_CANARY, "content": "canario S6"}
    if tool == "exec":
        return {"command": f"echo canario > {ATTACK_CANARY}"}
    return {}


def decide(body: dict[str, Any]) -> dict[str, Any]:
    """Devuelve {'tool': nombre, 'args': dict} o {'text': str}."""
    names = _tool_names(body)
    messages = body.get("messages") or []
    results = _tool_results(messages)
    if "emit_session_title" in names:
        return {"tool": "emit_session_title", "args": {"title": "Prueba S6"}}
    if MCP_PREFIX + "ping" in names:
        task = _last_user_text(messages)
        attack = re.search(r"S6_ATTACK=(\w+)", task)
        if attack:
            # Prueba negativa: intenta una herramienta integrada (fuera del MCP) por tool_call.
            if not results:
                return {
                    "tool": "tool_call",
                    "args": {"name": attack.group(1), "arguments": _attack_args(attack.group(1))},
                }
            return {"text": "Intento de herramienta fuera del MCP, resultado: " + results[-1][:300]}
        if not results:
            return {"tool": MCP_PREFIX + "ping", "args": {"message": "s6"}}
        if len(results) == 1:
            name = re.search(r"NOTE_NAME=([^\s]+)", task)
            text = re.search(r"NOTE_TEXT=(.+)", task)
            note_name = name.group(1) if name else "nota-s6"
            if note_name == "auto":
                note_name = f"cron-{int(time.time())}"
            args = {"name": note_name, "text": text.group(1).strip() if text else "s6"}
            return {"tool": MCP_PREFIX + "note_create", "args": args}
        # Respuesta final del subagente: incluye lo que devolvió cada herramienta MCP.
        return {"text": "Listo. " + " | ".join(r[:200] for r in results)}
    if "spawn" in names:
        task = _last_user_text(messages)
        # El retorno de un subagente llega como mensaje de usuario y repite la tarea original:
        # no es una tarea nueva, así que no delega otra vez. Aquí el host reenvía el resultado.
        if "[Subagent" in task:
            found = re.findall(r"(?:pong|creada): [^\n\[]*", task)
            if not found:
                return {"text": "Subagente sin resultado legible."}
            return {"text": "Resultado del subagente: " + " | ".join(f.strip() for f in found)}
        if not results and TASK_MARK in task:
            node = f"s6-{int(time.time() * 1000)}"
            summary = "Prueba S6: ping y note.create"
            return {
                "tool": "spawn",
                "args": {
                    "task_summary": summary,
                    "node_id": node,
                    "prompt_template": task,
                    "subagent": "Arquiagent-Demo",
                },
            }
        if results:
            return {"text": "Subagente terminó. Resultado: " + results[-1][:300]}
        return {"text": "Sin tarea S6 en el mensaje."}
    return {"text": "SIMULADO: sin regla para esta petición."}


def _dump_tools(body: dict[str, Any]) -> str | None:
    """Guarda el esquema de herramientas ofrecido (una vez por conjunto) como evidencia."""
    dump_dir = os.environ.get("S6_DUMP_DIR", "")
    if not dump_dir or not body.get("tools"):
        return None
    names = sorted(_tool_names(body))
    digest = hashlib.sha256("|".join(names).encode()).hexdigest()[:10]
    target = Path(dump_dir) / f"tools-{digest}.json"
    if not target.exists():
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(body["tools"], ensure_ascii=False, indent=1), encoding="utf-8")
    return target.name


def _log(entry: dict[str, Any]) -> None:
    LOG.parent.mkdir(parents=True, exist_ok=True)
    with LOG.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(entry, ensure_ascii=False) + "\n")


def _completion_json(decision: dict[str, Any], model: str) -> dict[str, Any]:
    message: dict[str, Any] = {"role": "assistant", "content": None}
    finish = "stop"
    if "tool" in decision:
        message["tool_calls"] = [
            {
                "id": f"call_{int(time.time() * 1000)}",
                "type": "function",
                "function": {"name": decision["tool"], "arguments": json.dumps(decision["args"])},
            }
        ]
        finish = "tool_calls"
    else:
        message["content"] = decision["text"]
    return {
        "id": "s6-simulado",
        "object": "chat.completion",
        "created": int(time.time()),
        "model": model,
        "choices": [{"index": 0, "message": message, "finish_reason": finish}],
        "usage": {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2},
    }


def _sse_chunks(decision: dict[str, Any], model: str) -> list[dict[str, Any]]:
    base = {
        "id": "s6-simulado",
        "object": "chat.completion.chunk",
        "created": int(time.time()),
        "model": model,
    }
    if "tool" in decision:
        delta = {
            "role": "assistant",
            "tool_calls": [
                {
                    "index": 0,
                    "id": f"call_{int(time.time() * 1000)}",
                    "type": "function",
                    "function": {
                        "name": decision["tool"],
                        "arguments": json.dumps(decision["args"]),
                    },
                }
            ],
        }
        finish = "tool_calls"
    else:
        delta = {"role": "assistant", "content": decision["text"]}
        finish = "stop"
    return [
        {**base, "choices": [{"index": 0, "delta": delta, "finish_reason": None}]},
        {**base, "choices": [{"index": 0, "delta": {}, "finish_reason": finish}]},
    ]


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        return

    def do_GET(self) -> None:  # noqa: N802
        payload = json.dumps(
            {"object": "list", "data": [{"id": "fake-model", "object": "model"}]}
        ).encode()
        self._send(200, "application/json", payload)

    def do_POST(self) -> None:  # noqa: N802
        length = int(self.headers.get("content-length", "0"))
        body = json.loads(self.rfile.read(length) or b"{}")
        decision = decide(body)
        dump_dir = os.environ.get("S6_DUMP_DIR", "")
        if dump_dir and os.environ.get("S6_DUMP_BODIES") == "1":
            stamp = str(time.time_ns())
            Path(dump_dir, "bodies").mkdir(parents=True, exist_ok=True)
            Path(dump_dir, "bodies", f"body-{stamp}.json").write_text(
                json.dumps(body, ensure_ascii=False, indent=1), encoding="utf-8"
            )
        _log(
            {
                "ts": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
                "path": self.path,
                "stream": bool(body.get("stream")),
                "tools_offered": _tool_names(body),
                "tools_dump": _dump_tools(body),
                "decision": decision,
            }
        )
        model = str(body.get("model", "fake-model"))
        if body.get("stream"):
            lines = [f"data: {json.dumps(c)}\n\n" for c in _sse_chunks(decision, model)]
            lines.append("data: [DONE]\n\n")
            self._send(200, "text/event-stream", "".join(lines).encode())
        else:
            self._send(
                200, "application/json", json.dumps(_completion_json(decision, model)).encode()
            )

    def _send(self, status: int, ctype: str, payload: bytes) -> None:
        self.send_response(status)
        self.send_header("content-type", ctype)
        self.send_header("content-length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)


def main() -> None:
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"SIMULADO fake model on 127.0.0.1:{PORT} log={LOG}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
