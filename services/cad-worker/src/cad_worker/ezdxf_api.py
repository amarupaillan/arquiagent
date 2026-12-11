"""Acceso tipado mínimo a ezdxf. Los stubs de ezdxf 1.4.5 no exportan todos sus símbolos; aquí se
usan como `Any` para que mypy siga revisando el resto del código del worker."""

from __future__ import annotations

from typing import Any

import ezdxf as _ezdxf

ezdxf: Any = _ezdxf
