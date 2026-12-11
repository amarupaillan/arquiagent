"""Cliente MCP mínimo (JSON-RPC por stdio) para `cadcraft-cli mcp` de CADCraft v0.21.0.

Spike S1 (W06). No es código de producción: solo lanza el binario verificado,
hace el handshake MCP y llama herramientas. Sin dependencias externas.

- stderr va a un archivo temporal (nunca a un PIPE sin drenar, que podría bloquear el proceso).
- stdout se lee en un hilo; cada respuesta tiene un tiempo máximo (READ_TIMEOUT_S).
"""

from __future__ import annotations

import json
import queue
import subprocess
import tempfile
import threading
from pathlib import Path
from typing import IO, Any

PROTOCOL_VERSION = "2025-06-18"
READ_TIMEOUT_S = 120.0  # tiempo máximo para una respuesta de CADCraft


class CadcraftError(RuntimeError):
    """Error devuelto por CADCraft o por el protocolo, o tiempo de espera agotado."""


class CadcraftSession:
    """Una sesión headless (`cadcraft-cli mcp`) confinada a `work_dir`.

    `work_dir` se pasa como raíz de lectura y de escritura (`--automation-read-root`
    y `--automation-write-root`), así que CADCraft rechaza rutas fuera de él.
    """

    def __init__(self, binary: Path, work_dir: Path) -> None:
        self._work_dir = work_dir.resolve()
        self._next_id = 1
        self._stderr_file: IO[bytes] = tempfile.NamedTemporaryFile(  # noqa: SIM115 - cerrado en close()
            prefix="cadcraft-stderr-", suffix=".log", delete=False
        )
        self._proc = subprocess.Popen(  # noqa: S603 - binario verificado por sha256
            [
                str(binary),
                "mcp",
                "--automation-read-root",
                str(self._work_dir),
                "--automation-write-root",
                str(self._work_dir),
            ],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=self._stderr_file,
            text=True,
            encoding="utf-8",
            cwd=str(self._work_dir),
        )
        self._lines: queue.Queue[str | None] = queue.Queue()
        self._reader = threading.Thread(target=self._read_stdout, daemon=True)
        self._reader.start()
        self.initialize_result = self._request(
            "initialize",
            {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {},
                "clientInfo": {"name": "arquiagent-w06-spike", "version": "0.0.0"},
            },
        )
        self._notify("notifications/initialized")

    # --- transporte -------------------------------------------------------

    def _read_stdout(self) -> None:
        assert self._proc.stdout is not None
        for line in self._proc.stdout:
            self._lines.put(line)
        self._lines.put(None)  # fin de salida

    def _send(self, message: dict[str, Any]) -> None:
        if self._proc.stdin is None:
            raise CadcraftError("stdin cerrado")
        self._proc.stdin.write(json.dumps(message, ensure_ascii=False) + "\n")
        self._proc.stdin.flush()

    def _notify(self, method: str) -> None:
        self._send({"jsonrpc": "2.0", "method": method})

    def _request(self, method: str, params: dict[str, Any] | None = None) -> Any:
        request_id = self._next_id
        self._next_id += 1
        message: dict[str, Any] = {"jsonrpc": "2.0", "id": request_id, "method": method}
        if params is not None:
            message["params"] = params
        self._send(message)
        try:
            line = self._lines.get(timeout=READ_TIMEOUT_S)
        except queue.Empty as exc:
            raise CadcraftError(
                f"sin respuesta a {method} en {READ_TIMEOUT_S:.0f} s; stderr: {self._stderr_tail()}"
            ) from exc
        if line is None:
            raise CadcraftError(f"CADCraft cerró la salida: {self._stderr_tail()}")
        try:
            response = json.loads(line)
        except json.JSONDecodeError as exc:  # salida no JSON: no la ignoramos
            raise CadcraftError(f"respuesta no JSON: {line[:200]!r}") from exc
        if "error" in response:
            raise CadcraftError(f"error JSON-RPC: {response['error']}")
        result: Any = response.get("result")
        return result

    def _stderr_tail(self) -> str:
        self._stderr_file.flush()
        try:
            return Path(self._stderr_file.name).read_text(encoding="utf-8", errors="replace")[-500:]
        except OSError:
            return "(stderr no disponible)"

    # --- API de herramientas ---------------------------------------------

    def call_tool(self, name: str, arguments: dict[str, Any]) -> dict[str, Any]:
        """Llama una herramienta MCP y devuelve su resultado tal cual (con `isError`)."""
        result: dict[str, Any] = self._request("tools/call", {"name": name, "arguments": arguments})
        return result

    def call_text(self, name: str, arguments: dict[str, Any]) -> str:
        """Llama una herramienta y devuelve el texto; lanza si `isError` es verdadero."""
        result = self.call_tool(name, arguments)
        texts = [c.get("text", "") for c in result.get("content", []) if c.get("type") == "text"]
        text = "\n".join(texts)
        if result.get("isError"):
            raise CadcraftError(f"{name} falló: {text}")
        return text

    def list_tools(self) -> list[dict[str, Any]]:
        result = self._request("tools/list", {})
        tools: list[dict[str, Any]] = result["tools"]
        return tools

    def close(self) -> None:
        if self._proc.stdin is not None and not self._proc.stdin.closed:
            self._proc.stdin.close()
        try:
            self._proc.wait(timeout=30)
        except subprocess.TimeoutExpired:
            self._proc.kill()
            self._proc.wait()
        self._stderr_file.close()
