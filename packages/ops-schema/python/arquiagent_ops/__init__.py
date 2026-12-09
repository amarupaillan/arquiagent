"""Modelos Pydantic generados desde el JSON Schema de `packages/ops-schema`.

No editar `models.py` a mano: se regenera con `uv run python -m arquiagent_ops.codegen`
(o con `pnpm --filter @arquiagent/ops-schema export:schema`).
"""

from pydantic import TypeAdapter, ValidationError

from arquiagent_ops.models import Op

OP_ADAPTER: TypeAdapter[Op] = TypeAdapter(Op)

__all__ = ["OP_ADAPTER", "Op", "ValidationError"]
