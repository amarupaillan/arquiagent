"""Planos de cocina de prueba, inventados, que imitan lo que sale de un CAD. Ver `catalog.py`.

`SAMPLES` trae cada muestra con su verdad (`truth`), `write_pdf(path)` y `write_dxf(path)`."""

from tests.cad_samples.catalog import SAMPLES, Sample

__all__ = ["SAMPLES", "Sample"]
