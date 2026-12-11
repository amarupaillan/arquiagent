"""Monta el home aislado de Raven para el spike S6.

1. Escribe la config del host (proveedor falso SIMULADO, solo `spawn` habilitado).
2. Crea el agente `arquiagent-demo` con `raven agents new` (sin --register ni smoke).
3. Retira el plugin de ejemplo del scaffold y aplica la config del agente: solo el MCP
   `arquiagent_toy`, todas las herramientas integradas deshabilitadas, permisos explícitos.

Uso: S6_RAVEN_HOME=/tmp/s6-raven-home python scripts/setup_home.py
El binario `raven` se toma de este mismo venv (spikes/s6-raven/.venv).
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

from s6common import (
    AGENT_NAME,
    REPO_NOTES_DIR,
    SPIKE_DIR,
    disableable_builtin_tools,
    fake_model_url,
    load_json,
    raven_home,
    render,
)

RAVEN_BIN = Path(sys.executable).parent / "raven"


def raven_env(home: Path) -> dict[str, str]:
    """Entorno mínimo: RAVEN_HOME y HOME propios; sin variables RAVEN_* del host."""
    return {
        "PATH": "/usr/bin:/bin:/usr/sbin:/sbin",
        "HOME": str(home / "fakehome"),
        "RAVEN_HOME": str(home),
    }


def write_host_config(home: Path) -> None:
    text = render(SPIKE_DIR / "host" / "config.template.json", {"FAKE_MODEL_URL": fake_model_url()})
    (home / "config.json").write_text(text, encoding="utf-8")


def scaffold_agent(home: Path) -> Path:
    agent_dir = home / "agents" / AGENT_NAME
    if not agent_dir.exists():
        subprocess.run(
            [str(RAVEN_BIN), "agents", "new", AGENT_NAME, "--no-register", "--no-smoke"],
            check=True,
            env=raven_env(home),
            cwd=str(home),
        )
    return agent_dir


def apply_agent_config(agent_dir: Path) -> None:
    plugins = agent_dir / "plugins"
    if plugins.exists():
        shutil.rmtree(plugins)
    text = render(
        SPIKE_DIR / "agent" / "config.template.json",
        {
            "PYTHON": str(Path(sys.executable)),
            "SPIKE_DIR": str(SPIKE_DIR),
            "NOTES_DIR": str(REPO_NOTES_DIR),
        },
    )
    (agent_dir / "config.json").write_text(text, encoding="utf-8")
    sub = load_json(agent_dir / "subagent.json")
    template = load_json(SPIKE_DIR / "agent" / "subagent.template.json")
    sub["description"] = template["description"]
    sub["owns"] = template["owns"]
    (agent_dir / "subagent.json").write_text(
        json.dumps(sub, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )


def main() -> None:
    home = raven_home()
    home.mkdir(parents=True, exist_ok=True)
    (home / "fakehome").mkdir(exist_ok=True)
    REPO_NOTES_DIR.mkdir(parents=True, exist_ok=True)
    write_host_config(home)
    agent_dir = scaffold_agent(home)
    apply_agent_config(agent_dir)
    print(f"home={home}")
    print(f"agent={agent_dir}")
    print(f"builtin_tools_disabled_in_agent={len(disableable_builtin_tools())}")


if __name__ == "__main__":
    main()
