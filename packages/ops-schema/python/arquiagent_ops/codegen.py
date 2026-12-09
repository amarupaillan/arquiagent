"""Genera `arquiagent_ops/models.py` desde `schema/op.schema.json`.

Uso (desde la raíz del repo): `uv run python -m arquiagent_ops.codegen`.
Lo invoca también `pnpm --filter @arquiagent/ops-schema export:schema`.
La salida es determinista: el test `tests/test_models.py` compara el archivo
commiteado con una regeneración.
"""

from __future__ import annotations

import sys
from pathlib import Path

from datamodel_code_generator import (
    DataModelType,
    Formatter,
    InputFileType,
    LiteralType,
    PythonVersion,
    generate,
)

PACKAGE_DIR = Path(__file__).resolve().parent
OPS_SCHEMA_DIR = PACKAGE_DIR.parent.parent
SCHEMA_PATH = OPS_SCHEMA_DIR / "schema" / "op.schema.json"
MODELS_PATH = PACKAGE_DIR / "models.py"


def render_models(schema_path: Path = SCHEMA_PATH) -> str:
    """Devuelve el código Python de los modelos a partir del JSON Schema."""
    result = generate(
        schema_path,
        input_file_type=InputFileType.JsonSchema,
        output_model_type=DataModelType.PydanticV2BaseModel,
        target_python_version=PythonVersion.PY_312,
        disable_timestamp=True,
        use_annotated=True,
        field_constraints=True,
        use_standard_collections=True,
        use_union_operator=True,
        use_title_as_name=True,
        use_schema_description=False,
        snake_case_field=False,
        reuse_model=True,
        disable_appending_item_suffix=True,
        extra_fields="forbid",
        enum_field_as_literal=LiteralType.All,
        formatters=[Formatter.RUFF_CHECK, Formatter.RUFF_FORMAT],
    )
    if not isinstance(result, str):
        raise RuntimeError("datamodel-code-generator no devolvió código")
    return result


def main() -> int:
    MODELS_PATH.write_text(render_models(), encoding="utf-8")
    sys.stdout.write(f"Escrito {MODELS_PATH}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
