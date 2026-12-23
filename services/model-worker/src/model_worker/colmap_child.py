"""Runs the three steps of COLMAP, in a process of its own: `python -I colmap_child.py job.json`.

Only the standard library and pycolmap: the Python that runs this is not the worker's. Names and
defaults were read in the source of pycolmap 4.2.1. SIFT is the default for features and matches."""

from __future__ import annotations

import json
import sys
from pathlib import Path

WRONG_VERSION = 10


def main() -> None:
    job = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    import pycolmap  # type: ignore[import-not-found]  # optional: see doctor

    if pycolmap.__version__ != job["version"]:
        print(pycolmap.__version__)
        raise SystemExit(WRONG_VERSION)
    pycolmap.set_random_seed(0)
    cpu = pycolmap.Device.cpu
    threads = job["threads"]
    pycolmap.extract_features(
        database_path=job["database"],
        image_path=job["photos"],
        image_names=job["names"],
        camera_mode=getattr(pycolmap.CameraMode, job["camera_mode"]),
        reader_options={
            "camera_model": "SIMPLE_RADIAL",
            "default_focal_length_factor": job["focal_guess"],
        },
        extraction_options={
            "num_threads": threads,
            "max_image_size": job["max_image_size"],
            "sift": {"max_num_features": job["max_features"]},
        },
        device=cpu,
    )
    pycolmap.match_image_pairs(
        database_path=job["database"],
        matching_options={"num_threads": threads},
        pairing_options={"match_list_path": job["pairs"]},
        device=cpu,
    )
    # It writes each model it finds in <output>/0, <output>/1…
    pycolmap.incremental_mapping(
        database_path=job["database"],
        image_path=job["photos"],
        output_path=job["output"],
        options={"num_threads": threads, "random_seed": 0, "extract_colors": False},
    )


if __name__ == "__main__":
    main()
