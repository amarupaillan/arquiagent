"""The commands and the settings (AC-E1, E3)."""

from __future__ import annotations

import json
import traceback
from pathlib import Path

import pytest
from files import fill, jpeg
from model_worker.__main__ import main
from model_worker.config import ConfigError, Settings, WorkerSettings
from model_worker.contract import ScanGeometry
from model_worker.dense import Command, Modal
from model_worker.poses import Colmap, Phone
from models import fake_python, phone_json, python_without_pycolmap
from rooms import RECT, photograph

SCENE = photograph(RECT)


@pytest.fixture(autouse=True)
def clean(monkeypatch: pytest.MonkeyPatch) -> None:
    import os

    for name in list(os.environ):
        if name.startswith("SCAN_") or name == "DATABASE_URL":
            monkeypatch.delenv(name)


def photos(folder: Path) -> Path:
    view = SCENE.views[0]
    return fill(folder, [v.file for v in SCENE.views], jpeg(view.width_px, view.height_px))


def test_doctor_without_pycolmap(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("SCAN_COLMAP_PYTHON", python_without_pycolmap())
    assert main(["doctor"]) == 1
    said = capsys.readouterr().out
    assert "FALTA  pycolmap" in said
    assert "pycolmap==4.2.1" in said
    assert "uv venv" in said and "uv pip install --python" in said
    assert "sin paso denso" in said


def test_doctor_with_pycolmap(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("SCAN_COLMAP_PYTHON", str(fake_python(tmp_path / "good", [])))
    assert main(["doctor"]) == 0
    assert "OK     pycolmap 4.2.1" in capsys.readouterr().out
    old = fake_python(tmp_path / "old", [], version="3.10.0")
    monkeypatch.setenv("SCAN_COLMAP_PYTHON", str(old))
    assert main(["doctor"]) == 1
    assert "hay 3.10.0, hace falta 4.2.1" in capsys.readouterr().out


def test_reconstruct_without_pycolmap(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("SCAN_COLMAP_PYTHON", python_without_pycolmap())
    out = tmp_path / "out.json"
    assert main(["reconstruct", str(photos(tmp_path / "in")), str(out)]) == 1
    assert capsys.readouterr().err.startswith("COLMAP_MISSING: Falta pycolmap.")
    assert not out.exists()


@pytest.mark.parametrize("way", ["pycolmap", "phone"])
def test_reconstruct(
    way: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    folder, out = photos(tmp_path / "in"), tmp_path / "out.json"
    monkeypatch.setenv("SCAN_POSES", way)
    monkeypatch.setenv("SCAN_COLMAP_PYTHON", str(fake_python(tmp_path / "fake", [SCENE])))
    (folder / "poses.json").write_text(phone_json(SCENE))
    assert main(["reconstruct", str(folder), str(out)]) == 0
    geometry = ScanGeometry.model_validate_json(out.read_text())
    assert geometry.engine.name == way
    assert "4 muros" in capsys.readouterr().out


def test_bad_uses(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    assert main([]) == 2
    assert main(["reconstruct", "x"]) == 2
    assert "uso:" in capsys.readouterr().err
    assert main(["reconstruct", str(tmp_path / "nowhere"), "x"]) == 1
    assert main(["serve"]) == 2
    assert "Falta DATABASE_URL" in capsys.readouterr().err


def test_the_queue_does_not_start_without_pycolmap(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://nobody@127.0.0.1:1/x")
    monkeypatch.setenv("SCAN_STORAGE_URL", "https://example.com")
    monkeypatch.setenv("SCAN_STORAGE_KEY", "k")
    monkeypatch.setenv("SCAN_COLMAP_PYTHON", python_without_pycolmap())
    assert main(["serve"]) == 1
    monkeypatch.setenv("SCAN_POSES", "phone")
    assert main(["serve"]) == 2


def test_the_default_is_colmap_and_no_dense_step() -> None:
    settings = Settings.from_env({})
    assert isinstance(settings.poses, Colmap)
    assert settings.dense is None
    assert settings.poses.caps.threads == 2
    assert isinstance(Settings.from_env({"SCAN_POSES": "phone"}).poses, Phone)


def test_modal_is_off_without_both_limits() -> None:
    for limits in ({}, {"SCAN_DENSE_MAX_MINUTES": "5"}, {"SCAN_DENSE_MAX_USD": "1"}):
        settings = Settings.from_env({"SCAN_DENSE": "modal", **limits})
        assert settings.dense is None
        assert "apagado" in settings.dense_note
    full = {"SCAN_DENSE": "modal", "SCAN_DENSE_MAX_MINUTES": "5", "SCAN_DENSE_MAX_USD": "0.1"}
    assert Settings.from_env(full).dense == Modal(5, 0.1)


def test_a_command_is_split_without_a_shell() -> None:
    env = {"SCAN_DENSE": "command", "SCAN_DENSE_COMMAND": "/bin/echo 'a b' $HOME;ls"}
    dense = Settings.from_env(env).dense
    assert isinstance(dense, Command)
    assert dense.argv == ("/bin/echo", "a b", "$HOME;ls")


@pytest.mark.parametrize(
    "env",
    [
        {"SCAN_POSES": "magic"},
        {"SCAN_DENSE": "cloud"},
        {"SCAN_DENSE": "command"},
        {"SCAN_DENSE": "command", "SCAN_DENSE_COMMAND": "/nowhere/x"},
        {"SCAN_MAX_MINUTES": "0"},
        {"SCAN_MAX_MINUTES": "nan"},
        {"SCAN_MEMORY_MB": "lots"},
        {"SCAN_DENSE": "modal", "SCAN_DENSE_MAX_USD": "inf"},
    ],
)
def test_settings_that_make_no_sense(env: dict[str, str]) -> None:
    with pytest.raises(ConfigError):
        Settings.from_env(env)


def test_a_loose_quote_is_explained() -> None:
    env = {"SCAN_DENSE": "command", "SCAN_DENSE_COMMAND": "/bin/echo 'a b"}
    with pytest.raises(ConfigError, match="comilla"):
        Settings.from_env(env)


@pytest.mark.parametrize("url", ["SECRET PW", "postgresql://u:SECRET%PW@h/d", "x=SECRET"])
def test_a_bad_address_does_not_show_the_password(
    url: str, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    env = {"DATABASE_URL": url, "SCAN_STORAGE_URL": "u", "SCAN_STORAGE_KEY": "k"}
    with pytest.raises(ConfigError, match="DATABASE_URL") as caught:
        WorkerSettings.from_env(env)
    assert "SECRET" not in "".join(traceback.format_exception(caught.value))
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    assert main(["serve"]) == 2
    said = capsys.readouterr()
    assert "SECRET" not in said.out + said.err


def test_the_connection_of_the_queue_stays_alive() -> None:
    env = {"DATABASE_URL": "postgresql://u@h/d", "SCAN_STORAGE_URL": "u", "SCAN_STORAGE_KEY": "k"}
    assert "keepalives_idle=30" in WorkerSettings.from_env(env).database_url
    for name in env:
        with pytest.raises(ConfigError, match=name):
            WorkerSettings.from_env({k: v for k, v in env.items() if k != name})


def test_the_geometry_is_plain_json(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    folder, out = photos(tmp_path / "in"), tmp_path / "out.json"
    monkeypatch.setenv("SCAN_POSES", "phone")
    (folder / "poses.json").write_text(phone_json(SCENE))
    main(["reconstruct", str(folder), str(out)])
    assert set(json.loads(out.read_text())["walls"][0]) == {"id", "from", "to", "support", "sigma"}
