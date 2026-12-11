"""Servidor MCP de juguete (stdio). Lo lanza Raven como proceso hijo del subagente.

Herramientas:
- `ping(message)`: devuelve `pong: <message>` y la hora UTC del servidor.
- `note.create(name, text)`: escribe `<notes>/<name>.md` (ver `toy_mcp.notes`).
"""

from __future__ import annotations

from datetime import UTC, datetime

from mcp.server.mcpserver import MCPServer

from toy_mcp.notes import NoteError, create_note

SERVER_NAME = "arquiagent-toy"

server = MCPServer(SERVER_NAME, instructions="Servidor de prueba del spike S6 de ArquiAgent.")


@server.tool(
    name="ping", description="Responde pong con el mensaje recibido y la hora UTC del servidor."
)
def ping(message: str = "") -> str:
    now = datetime.now(UTC).isoformat(timespec="seconds")
    return f"pong: {message} ({now})"


@server.tool(
    name="note.create",
    description=(
        "Crea una nota de texto en el directorio de notas del spike. "
        "El nombre solo admite minúsculas, dígitos y guiones."
    ),
)
def note_create(name: str, text: str) -> str:
    try:
        path = create_note(name, text)
    except NoteError as exc:
        return f"error: {exc}"
    return f"creada: {path.name}"


def main() -> None:
    server.run("stdio")


if __name__ == "__main__":
    main()
