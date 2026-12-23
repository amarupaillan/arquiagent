# mypy: ignore-errors
"""MapAnything in Modal: the backup for rooms with blank walls. Written, never run nor deployed.

It rents a graphics card by the second. To deploy it, a person has to say the limit of minutes:

    SCAN_DENSE_MAX_MINUTES=5 modal deploy services/model-worker/deploy/modal_dense.py

Model: facebook/map-anything-apache, license apache-2.0 in its card, at the revision below. The
other model of the family, facebook/map-anything, is not for commercial use: do not swap them.
Not pinned: the code of DINOv2 that MapAnything takes from torch.hub while the image is built, and
the packages its own setup leaves open."""

import io
import os

import modal

CODE = "9d1db2dd728bd8a10e74b15d2eb646e1bf933791"  # facebookresearch/map-anything v1.1.3
MODEL = "facebook/map-anything-apache"
REVISION = "00f9c245bbcb60522d1ed7f9e9d88462c6e3f38a"
LONG_SIDE = 1036
POINTS_PER_PHOTO = 20_000

if modal.is_local():
    minutes = float(os.environ.get("SCAN_DENSE_MAX_MINUTES") or 0)
    if not 1 <= minutes <= 60:
        raise SystemExit("Falta SCAN_DENSE_MAX_MINUTES, entre 1 y 60. Sin tope no se despliega.")
    TIMEOUT = int(minutes * 60)
else:
    TIMEOUT = 300  # not used: the limit was fixed when it was deployed


def load():
    from mapanything.models import MapAnything

    return MapAnything.from_pretrained(MODEL, revision=REVISION)


image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("git", "libgl1", "libglib2.0-0")
    .pip_install("torch==2.15.0", "torchvision==0.29.2", "numpy==2.5.5")
    .pip_install(f"git+https://github.com/facebookresearch/map-anything@{CODE}")
    .run_function(load)  # the weights stay in the image: 4.9 GB
    .env({"HF_HUB_OFFLINE": "1"})
)
app = modal.App("arquiagent-scan-dense", image=image)


@app.function(
    gpu="L4",
    cpu=4,
    memory=16 * 1024,
    timeout=TIMEOUT,
    startup_timeout=TIMEOUT,
    retries=0,
    max_containers=1,
    scaledown_window=2,
    block_network=True,  # the photos of a client cannot go anywhere else
)
def densify(photos: list[bytes], cameras: list[dict]) -> bytes:
    import numpy as np
    import torch
    from mapanything.utils.image import preprocess_inputs
    from PIL import Image

    views = []
    for data, camera in zip(photos, cameras, strict=True):
        picture = Image.open(io.BytesIO(data)).convert("RGB")
        shrink = min(1.0, LONG_SIDE / max(picture.size))
        width, height = (round(side * shrink) for side in picture.size)
        focal = camera["focal_px"] * shrink
        pose = np.eye(4, dtype=np.float32)
        pose[:3, :3] = camera["rotation"]
        pose[:3, 3] = camera["position"]
        views.append(
            {
                "img": np.asarray(picture.resize((width, height))),
                "intrinsics": np.array(
                    [[focal, 0, width / 2], [0, focal, height / 2], [0, 0, 1]], dtype=np.float32
                ),
                "camera_poses": pose,
                "is_metric_scale": torch.tensor([False]),
            }
        )
    with torch.inference_mode():
        found = (
            load()
            .to("cuda")
            .eval()
            .infer(
                preprocess_inputs(views),
                memory_efficient_inference=True,
                minibatch_size=1,
                use_amp=True,
                amp_dtype="bf16",
                apply_mask=True,
                mask_edges=True,
            )
        )
    chance = np.random.default_rng(0)
    points, seen_by, poses = [], [], []
    for i, one in enumerate(found):
        good = one["mask"][0].squeeze(-1).cpu().numpy().astype(bool)
        inside = one["pts3d"][0].float().cpu().numpy()[good]
        if len(inside) > POINTS_PER_PHOTO:
            inside = inside[chance.choice(len(inside), POINTS_PER_PHOTO, replace=False)]
        points.append(inside)
        seen_by.append(np.full(len(inside), i, dtype=np.int64))
        poses.append(one["camera_poses"][0].float().cpu().numpy())
    output = io.BytesIO()
    np.savez_compressed(
        output,
        points=np.concatenate(points),
        seen_by=np.concatenate(seen_by),
        rotations=np.stack(poses)[:, :3, :3],
        positions=np.stack(poses)[:, :3, 3],
    )
    return output.getvalue()
