"""Servidor MCP (transporte streamable HTTP, detrás de Caddy con token; docs/PLAN.md A12/A15)."""

from __future__ import annotations

import inspect
import logging
from typing import Any

from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError

from arquiagent_mcp.auth import BearerAuth
from arquiagent_mcp.config import Settings
from arquiagent_mcp.service import AgentService, InvalidArguments, ToolRejected, connect_factory
from arquiagent_mcp.tools import TOOLS, ToolSpec

INSTRUCTIONS = (
    "Dominio de ArquiAgent. Puedes leer proyectos, revisiones y catálogo, y crear propuestas, "
    "preguntas, borradores y trabajos pendientes. No existe herramienta para aprobar, aceptar, "
    "publicar ni enviar: eso lo hace una persona desde la app."
)


def _make_tool(service: AgentService, spec: ToolSpec) -> Any:
    """Función MCP con firma plana: un parámetro por campo del modelo (esquema sin envoltorio).

    Los campos se pasan como keywords; `None` significa "no enviado" y se omite, así el modelo
    aplica su propio valor por defecto. FastMCP descarta en silencio los campos no declarados en
    la firma, así que por MCP un campo extra nunca llega al manejador (no se rechaza con error);
    el rechazo explícito (extra=forbid) solo aplica a llamadas que pasan por `AgentService.call`.
    """
    params: list[inspect.Parameter] = []
    annotations: dict[str, Any] = {}
    for field_name, field in spec.args.model_fields.items():
        annotation: Any = field.annotation
        if field.is_required():
            default: Any = inspect.Parameter.empty
        else:
            annotation = annotation | None
            default = None
        annotations[field_name] = annotation
        params.append(
            inspect.Parameter(
                field_name, inspect.Parameter.KEYWORD_ONLY, default=default, annotation=annotation
            )
        )
    annotations["return"] = dict[str, Any]

    def tool(**kwargs: Any) -> dict[str, Any]:
        raw = {key: value for key, value in kwargs.items() if value is not None}
        try:
            return service.call(spec.name, raw)
        except (InvalidArguments, ToolRejected) as exc:
            raise ToolError(str(exc)) from None
        except Exception:  # nunca exponer texto interno (SQL, DSN, trazas) al agente
            raise ToolError("error interno; la llamada no se ejecutó") from None

    tool.__signature__ = inspect.Signature(params, return_annotation=dict[str, Any])  # type: ignore[attr-defined]
    tool.__annotations__ = annotations
    tool.__name__ = spec.name.replace(".", "_")
    return tool


def build_mcp(service: AgentService, tools: tuple[ToolSpec, ...] = TOOLS) -> MCPServer:
    mcp = MCPServer("arquiagent-mcp", instructions=INSTRUCTIONS)
    for spec in tools:
        mcp.add_tool(_make_tool(service, spec), name=spec.name, description=spec.description)
    return mcp


def build_http_app(settings: Settings) -> Any:
    service = AgentService(agent=settings.agent, connect=connect_factory(settings.database_url))
    mcp = build_mcp(service)
    app = mcp.streamable_http_app()
    logging.getLogger("arquiagent_mcp").info(
        "arquiagent-mcp listo para el agente %s", settings.agent
    )
    return BearerAuth(app, settings.token_sha256)


def main() -> None:  # pragma: no cover - arranque real, lo cubre la prueba de humo del VPS
    import uvicorn

    from arquiagent_mcp.config import load_settings

    settings = load_settings()
    logging.basicConfig(level=logging.INFO)
    uvicorn.run(build_http_app(settings), host=settings.host, port=settings.port)
