"""What is rejected before anything opens it (AC-E7)."""

from __future__ import annotations

from pathlib import Path

import pytest
from files import fill, jpeg, png
from model_worker import photos
from model_worker.errors import ScanError
from model_worker.photos import check_photos, image_size

NAMES = [f"f{i}.jpg" for i in range(6)]


def code_of(folder: Path) -> str:
    with pytest.raises(ScanError) as caught:
        check_photos(folder)
    assert not caught.value.retryable
    return caught.value.code


def test_good_photos_come_in_order_with_their_size(tmp_path: Path) -> None:
    fill(tmp_path, list(reversed(NAMES)))
    (tmp_path / "f9.PNG").write_bytes(png(800, 600))
    (tmp_path / ".DS_Store").write_bytes(b"x")
    (tmp_path / "poses.json").write_text("{}")
    found = check_photos(tmp_path)
    assert [p.name for p in found] == [*NAMES, "f9.PNG"]
    assert (found[0].width_px, found[0].height_px) == (1600, 1200)
    assert (found[-1].width_px, found[-1].height_px) == (800, 600)


@pytest.mark.parametrize(
    "name", ["-f.jpg", "a b.jpg", "ñ.jpg", "a\n.jpg", "a.jpg.exe", "a.heic", "a", "x" * 97 + ".jpg"]
)
def test_an_odd_name_is_rejected(tmp_path: Path, name: str) -> None:
    fill(tmp_path, [*NAMES, name])
    assert code_of(tmp_path) == "BAD_PHOTO_NAME"


@pytest.mark.parametrize(
    "data",
    [
        b"",
        b"hello",
        b"%PDF-1.7",
        b"GIF89a" + bytes(40),
        jpeg()[:8],
        b"\xff\xd8\xff\xd9" + bytes(20),
        b"\xff\xd8\xff\xe0\x00\x00" + bytes(20),
        png(800, 600)[:20],
    ],
)
def test_what_is_not_an_image_is_rejected(tmp_path: Path, data: bytes) -> None:
    fill(tmp_path, NAMES)
    (tmp_path / "f3.jpg").write_bytes(data)
    assert code_of(tmp_path) == "NOT_AN_IMAGE"


def test_a_link_or_a_folder_is_not_a_photo(tmp_path: Path) -> None:
    outside = tmp_path / "secret.jpg"
    outside.write_bytes(jpeg())
    linked = fill(tmp_path / "a", NAMES)
    (linked / "g.jpg").symlink_to(outside)
    assert code_of(linked) == "NOT_AN_IMAGE"
    nested = fill(tmp_path / "b", NAMES)
    (nested / "g.jpg").mkdir()
    assert code_of(nested) == "NOT_AN_IMAGE"


@pytest.mark.parametrize(
    ("size", "code"),
    [
        ((12_001, 400), "PHOTO_TOO_BIG"),
        ((8000, 6400), "PHOTO_TOO_BIG"),
        ((319, 4000), "PHOTO_TOO_SMALL"),
        ((0, 0), "PHOTO_TOO_SMALL"),
    ],
)
def test_an_image_of_a_bad_size_is_rejected(
    tmp_path: Path, size: tuple[int, int], code: str
) -> None:
    fill(tmp_path, NAMES)
    (tmp_path / "f3.jpg").write_bytes(jpeg(*size))
    assert code_of(tmp_path) == code


def test_a_48_megapixel_photo_passes(tmp_path: Path) -> None:
    assert len(check_photos(fill(tmp_path, NAMES, jpeg(8064, 6048)))) == 6


def test_heavy_photos_are_rejected(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    fill(tmp_path, NAMES)
    monkeypatch.setattr(photos, "MAX_TOTAL_BYTES", 100)
    assert code_of(tmp_path) == "PHOTOS_TOO_BIG"
    monkeypatch.setattr(photos, "MAX_FILE_BYTES", 10)
    assert code_of(tmp_path) == "PHOTO_TOO_BIG"


def test_too_few_and_too_many(tmp_path: Path) -> None:
    assert code_of(fill(tmp_path / "few", NAMES[:4])) == "FEW_PHOTOS"
    many = fill(tmp_path / "many", [f"{i}.jpg" for i in range(401)], b"not even an image")
    assert code_of(many) == "TOO_MANY_PHOTOS"


def test_the_size_is_found_after_the_metadata() -> None:
    exif = b"\xff\xe1" + (60_002).to_bytes(2, "big") + bytes(60_000)
    assert image_size(jpeg(4032, 3024, before=exif + b"\xff")) == (4032, 3024)
