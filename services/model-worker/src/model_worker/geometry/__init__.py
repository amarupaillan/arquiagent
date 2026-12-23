"""From points and photos in space to a `ScanGeometry`. Only code measures here: no model, no
network, and the same answer for the same input."""

from model_worker.geometry.build import build_geometry

__all__ = ["build_geometry"]
