"""Importación de PDF (W31): propuesta de muros, vanos y recintos desde un PDF vectorial, o fondo
con calibración desde uno escaneado. El worker la ejecuta en un subproceso acotado (sandbox.py)."""

from cad_worker.pdf_import.propose import ImportResult, import_pdf
from cad_worker.pdf_import.sandbox import import_pdf_sandboxed
from cad_worker.pdf_import.scale import Calibration

__all__ = ["Calibration", "ImportResult", "import_pdf", "import_pdf_sandboxed"]
