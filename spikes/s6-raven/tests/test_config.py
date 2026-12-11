"""Pruebas del parser/validador de configuración del spike S6 (plantillas y home aislado)."""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest
from s6common import (
    OWNER_HOME,
    RAVEN_RESERVED_TOOLS,
    SPIKE_DIR,
    builtin_tools,
    disableable_builtin_tools,
    raven_home,
    render,
    validate_agent_config,
)

TEMPLATE = SPIKE_DIR / "agent" / "config.template.json"
VALUES = {"PYTHON": "/usr/bin/python3", "SPIKE_DIR": str(SPIKE_DIR), "NOTES_DIR": "/tmp/notes"}


def _rendered() -> dict[str, object]:
    data = json.loads(render(TEMPLATE, VALUES))
    assert isinstance(data, dict)
    return data


def test_builtin_list_matches_runtime_snapshot() -> None:
    assert len(builtin_tools()) == 42
    assert RAVEN_RESERVED_TOOLS <= set(builtin_tools())
    assert len(disableable_builtin_tools()) == 40


def test_shipped_agent_template_is_valid() -> None:
    assert validate_agent_config(_rendered(), disableable_builtin_tools()) == []


def test_only_the_toy_mcp_server_is_configured() -> None:
    servers = _rendered()["tools"]["mcpServers"]  # type: ignore[index]
    assert list(servers) == ["arquiagent_toy"]
    assert servers["arquiagent_toy"]["args"] == ["-m", "toy_mcp.server"]  # type: ignore[index]


@pytest.mark.parametrize(
    ("mutate", "fragment"),
    [
        (lambda c: c["tools"]["disabledTools"].remove("exec"), "sin deshabilitar"),  # type: ignore[index, union-attr]
        (lambda c: c["tools"]["disabledTools"].append("tool_call"), "reservados"),  # type: ignore[index, union-attr]
        (
            lambda c: c["tools"]["mcpServers"].update(
                {"otro": {"command": "x", "args": [], "cwd": "."}}
            ),
            "mcpServers",
        ),  # type: ignore[index, union-attr]
        (lambda c: c["tools"].update({"toolSearch": {"enabled": True}}), "toolSearch"),  # type: ignore[index, union-attr]
        (lambda c: c["permissions"]["tools"].update({"exec": "allow"}), "fuera del MCP"),  # type: ignore[index, union-attr]
        (lambda c: c.update({"permissions": {"mode": "full"}}), "permissions.mode"),
    ],
)
def test_validator_rejects_each_broken_rule(mutate: object, fragment: str) -> None:
    config = copy.deepcopy(_rendered())
    mutate(config)  # type: ignore[operator]
    errors = validate_agent_config(config, disableable_builtin_tools())
    assert errors, "la configuración rota debía fallar"
    assert any(fragment in e for e in errors), errors


def test_render_refuses_unresolved_placeholders(tmp_path: Path) -> None:
    template = tmp_path / "t.json"
    template.write_text('{"a": "{{FALTA}}"}', encoding="utf-8")
    with pytest.raises(SystemExit):
        render(template, {"OTRO": "x"})


def test_raven_home_refuses_owner_instance(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("S6_RAVEN_HOME", str(OWNER_HOME))
    with pytest.raises(SystemExit):
        raven_home()


def test_raven_home_accepts_isolated_directory(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("S6_RAVEN_HOME", str(tmp_path / "home"))
    assert raven_home() == (tmp_path / "home").resolve()
