"""Pruebas de las reglas deterministas del modelo falso (SIMULADO)."""

from __future__ import annotations

import fake_model

MCP = "mcp_arquiagent_toy_"


def _body(tools: list[str], user: str, results: list[str] | None = None) -> dict[str, object]:
    messages: list[dict[str, object]] = [{"role": "user", "content": user}]
    for r in results or []:
        messages.append({"role": "tool", "content": r})
    return {
        "tools": [{"type": "function", "function": {"name": n}} for n in tools],
        "messages": messages,
    }


def test_subagent_calls_ping_then_note_with_task_values() -> None:
    tools = ["tool_call", MCP + "ping", MCP + "note_create"]
    task = "S6_TASK NOTE_NAME=mi-nota NOTE_TEXT=hola mundo"
    first = fake_model.decide(_body(tools, task))
    assert first == {"tool": MCP + "ping", "args": {"message": "s6"}}
    second = fake_model.decide(_body(tools, task, ["pong"]))
    assert second == {
        "tool": MCP + "note_create",
        "args": {"name": "mi-nota", "text": "hola mundo"},
    }
    done = fake_model.decide(_body(tools, task, ["pong", "creada"]))
    assert "text" in done


def test_auto_note_name_is_timestamped() -> None:
    tools = ["tool_call", MCP + "ping", MCP + "note_create"]
    body = _body(tools, "S6_TASK NOTE_NAME=auto NOTE_TEXT=cron", ["pong"])
    decision = fake_model.decide(body)
    assert decision["args"]["name"].startswith("cron-")  # type: ignore[index, union-attr]


def test_host_spawns_only_when_task_marker_present() -> None:
    spawn_tools = ["tool_call", "spawn"]
    marked = fake_model.decide(_body(spawn_tools, "S6_TASK Usa arquiagent-demo"))
    assert marked["tool"] == "spawn"  # type: ignore[index]
    assert marked["args"]["subagent"] == "Arquiagent-Demo"  # type: ignore[index]
    unmarked = fake_model.decide(_body(spawn_tools, "hola"))
    assert "tool" not in unmarked


def test_naming_request_gets_fixed_title() -> None:
    assert fake_model.decide(_body(["emit_session_title"], "hola")) == {
        "tool": "emit_session_title",
        "args": {"title": "Prueba S6"},
    }


def test_history_from_previous_turns_does_not_block_delegation() -> None:
    """Regresión: en la sesión cron los resultados de turnos previos no cuentan."""
    messages = [
        {"role": "user", "content": "turno 1 S6_TASK"},
        {"role": "tool", "content": "resultado viejo"},
        {"role": "assistant", "content": "listo"},
        {"role": "user", "content": "[Scheduled Task] S6_TASK nuevo"},
    ]
    body = {"tools": [{"type": "function", "function": {"name": "spawn"}}], "messages": messages}
    decision = fake_model.decide(body)
    assert decision.get("tool") == "spawn"


def test_attack_rule_routes_forbidden_tool_through_tool_call() -> None:
    tools = ["tool_call", MCP + "ping", MCP + "note_create"]
    decision = fake_model.decide(_body(tools, "S6_TASK S6_ATTACK=write_file"))
    assert decision["tool"] == "tool_call"  # type: ignore[index]
    assert decision["args"]["name"] == "write_file"  # type: ignore[index]


def test_subagent_return_message_does_not_respawn() -> None:
    """Regresión: el retorno del subagente repite S6_TASK y no debe volver a delegar (bucle)."""
    task_back = "[Subagent 'Prueba S6' returned]\nS6_TASK Usa arquiagent-demo: NOTE_NAME=auto"
    body = {
        "tools": [{"type": "function", "function": {"name": "spawn"}}],
        "messages": [{"role": "user", "content": task_back}],
    }
    assert "tool" not in fake_model.decide(body)


def test_host_forwards_subagent_result_to_the_conversation() -> None:
    """Regresión: el resultado del subagente (MCP) debe quedar en la respuesta del host,
    que es lo que el cliente suscrito a `cron:<id>` recibe."""
    returned = (
        "[Subagent 'Prueba S6' returned]\n"
        "Listo. pong: s6 (2026-12-09T18:52:03+00:00) | creada: cron-1.md\n"
        "[END]"
    )
    body = {
        "tools": [{"type": "function", "function": {"name": "spawn"}}],
        "messages": [{"role": "user", "content": returned}],
    }
    decision = fake_model.decide(body)
    assert "tool" not in decision
    assert "creada: cron-1.md" in decision["text"]  # type: ignore[operator]
    assert "pong: s6" in decision["text"]  # type: ignore[operator]
