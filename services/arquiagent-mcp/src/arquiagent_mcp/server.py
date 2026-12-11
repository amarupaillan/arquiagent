"""Servidor MCP (transporte streamable HTTP, detrás de Caddy; docs/PLAN.md A12/A15).

Cada petición HTTP pasa por `auth.TokenAuth` (token por agente, D37). La identidad que deja el
middleware en el scope ASGI llega a cada herramienta por el contexto MCP; sin identidad no se
ejecuta nada.
"""

from __future__ import annotations

import inspect
import logging
from collections.abc import Callable
from typing import Any

from mcp.server.mcpserver import Context, MCPServer
from mcp.server.mcpserver.exceptions import ToolError

from arquiagent_mcp.auth import (
    IDENTITY_SCOPE_KEY,
    AgentIdentity,
    DbTokenVerifier,
    FailureLimiter,
    TokenAuth,
    Verifier,
)
from arquiagent_mcp.config import Settings
from arquiagent_mcp.service import AgentService, InvalidArguments, ToolRejected, connect_factory
from arquiagent_mcp.tools import TOOLS, ToolSpec

log = logging.getLogger("arquiagent_mcp")

INSTRUCTIONS = (
    "Dominio de ArquiAgent. Puedes leer proyectos, revisiones y catálogo, y crear propuestas, "
    "preguntas, borradores y trabajos pendientes. No existe herramienta para aprobar, aceptar, "
    "publicar ni enviar: eso lo hace una persona desde la app."
)

# Nombre del parámetro donde el SDK inyecta el contexto MCP. No aparece en el esquema.
CONTEXT_PARAM = "mcp_context"

IdentityOf = Callable[[Context[Any, Any]], AgentIdentity | None]


def identity_from_request(ctx: Context[Any, Any]) -> AgentIdentity | None:
    """Identidad que `TokenAuth` dejó en el scope de la petición HTTP en curso (o None)."""
    try:
        request = ctx.request_context.request
    except ValueError:  # fuera de una petición (llamada directa, sin transporte)
        return None
    scope = getattr(request, "scope", None)
    identity = scope.get(IDENTITY_SCOPE_KEY) if isinstance(scope, dict) else None
    return identity if isinstance(identity, AgentIdentity) else None


def _make_tool(service: AgentService, spec: ToolSpec, identity_of: IdentityOf) -> Any:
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
    annotations[CONTEXT_PARAM] = Context
    params.append(
        inspect.Parameter(CONTEXT_PARAM, inspect.Parameter.KEYWORD_ONLY, annotation=Context)
    )
    annotations["return"] = dict[str, Any]

    def tool(**kwargs: Any) -> dict[str, Any]:
        ctx = kwargs.pop(CONTEXT_PARAM, None)
        identity = identity_of(ctx) if isinstance(ctx, Context) else None
        if identity is None:
            log.warning("llamada a %s sin agente autenticado: no se ejecuta", spec.name)
            raise ToolError("agente no autenticado; la llamada no se ejecutó")
        raw = {key: value for key, value in kwargs.items() if value is not None}
        try:
            return service.call(identity, spec.name, raw)
        except (InvalidArguments, ToolRejected) as exc:
            raise ToolError(str(exc)) from None
        except Exception:  # nunca exponer texto interno (SQL, DSN, trazas) al agente
            raise ToolError("error interno; la llamada no se ejecutó") from None

    tool.__signature__ = inspect.Signature(params, return_annotation=dict[str, Any])  # type: ignore[attr-defined]
    tool.__annotations__ = annotations
    tool.__name__ = spec.name.replace(".", "_")
    return tool


def build_mcp(
    service: AgentService,
    tools: tuple[ToolSpec, ...] = TOOLS,
    identity_of: IdentityOf = identity_from_request,
) -> MCPServer:
    mcp = MCPServer("arquiagent-mcp", instructions=INSTRUCTIONS)
    for spec in tools:
        mcp.add_tool(
            _make_tool(service, spec, identity_of), name=spec.name, description=spec.description
        )
    return mcp


def build_http_app(
    settings: Settings,
    *,
    limiter: FailureLimiter | None = None,
    token_limiter: FailureLimiter | None = None,
    verifier: Verifier | None = None,
) -> TokenAuth:
    """App ASGI: MCP por streamable HTTP envuelto en la autenticación por token (D37, D49)."""
    connect = connect_factory(settings.database_url)
    service = AgentService(connect=connect, asset_dir=settings.asset_dir)
    # El SDK activa la protección contra DNS rebinding (Host local) solo si escucha en loopback.
    app = build_mcp(service).streamable_http_app(host=settings.host)
    log.info("arquiagent-mcp listo en %s:%s", settings.host, settings.port)
    return TokenAuth(
        app,
        verifier or DbTokenVerifier(connect),
        limiter or FailureLimiter(),
        token_limiter=token_limiter or FailureLimiter(),
    )


def main() -> None:  # pragma: no cover - arranque real, lo cubre la prueba de humo del VPS
    import uvicorn

    from arquiagent_mcp.config import load_settings

    settings = load_settings()
    logging.basicConfig(level=logging.INFO)
    uvicorn.run(build_http_app(settings), host=settings.host, port=settings.port)
