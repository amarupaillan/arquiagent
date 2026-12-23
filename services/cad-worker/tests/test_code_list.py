"""El listado de códigos, con archivos inventados."""

from __future__ import annotations

import json
import subprocess
import sys
import zipfile
from pathlib import Path
from typing import Any

import pytest
from cad_worker.plan_import.code_list import pairs, read_code_list
from cad_worker.plan_import.model import Refused

NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'


def items(found: dict[str, Any]) -> dict[str, str]:
    return {item["code"]: item["name"] for item in found["items"]}


def write_pdf(path: Path, texts: list[tuple[float, float, str]]) -> Path:
    body = "\n".join(f"BT /F1 10 Tf {x} {y} Td ({t}) Tj ET" for x, y, t in texts).encode("latin-1")
    parts = [
        b"<</Type/Catalog/Pages 2 0 R>>",
        b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
        b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 400]/Contents 4 0 R"
        b"/Resources<</Font<</F1 5 0 R>>>>>>",
        b"<</Length %d>>stream\n%s\nendstream" % (len(body), body),
        b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>",
    ]
    out = b"%PDF-1.4\n"
    offsets = []
    for number, part in enumerate(parts, 1):
        offsets.append(len(out))
        out += b"%d 0 obj%s endobj\n" % (number, part)
    start = len(out)
    out += b"xref\n0 6\n0000000000 65535 f \n" + b"".join(b"%010d 00000 n \n" % o for o in offsets)
    path.write_bytes(out + b"trailer<</Size 6/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF" % start)
    return path


def test_pdf_by_rows_and_side_by_side(tmp_path: Path) -> None:
    rows = [(300, "K23", "Mesón de trabajo", "2"), (280, "K24a", "Horno mixto", "1")]
    texts = [(40.0, 340.0, "LISTADO DE EQUIPOS")]
    for y, code, name, count in rows:
        # La cantidad se escribe antes: el orden del archivo no es el de la hoja.
        texts += [(260, y, count), (40, y, code), (100, y, name)]
    texts += [(320, 300, "R5"), (380, 300, "Repisa mural")]
    found = read_code_list(write_pdf(tmp_path / "a.pdf", texts), "pdf")
    assert items(found) == {"K23": "Mesón de trabajo", "K24a": "Horno mixto", "R5": "Repisa mural"}


def test_pdf_without_text_asks_for_a_photo(tmp_path: Path) -> None:
    with pytest.raises(Refused, match="imagen"):
        read_code_list(write_pdf(tmp_path / "a.pdf", []), "pdf")


def test_xlsx(tmp_path: Path) -> None:
    path = tmp_path / "a.xlsx"
    with zipfile.ZipFile(path, "w") as package:
        package.writestr(
            "xl/sharedStrings.xml",
            f"<sst {NS}><si><t>K23</t></si>"
            "<si><r><t>Mesón </t></r><r><t>central</t></r></si></sst>",
        )
        package.writestr(
            "xl/worksheets/sheet1.xml",
            f"<worksheet {NS}><sheetData>"
            '<row><c t="s"><v>0</v></c><c><v>2</v></c><c t="s"><v>1</v></c></row>'
            '<row><c t="inlineStr"><is><t>K-07 B</t></is></c>'
            '<c t="inlineStr"><is><t>Campana</t></is></c></row>'
            '<row><c t="s"><v>99</v></c></row></sheetData></worksheet>',
        )
    assert items(read_code_list(path, "xlsx")) == {"K23": "Mesón central", "K7b": "Campana"}
    path.write_bytes(b"PK\x03\x04 roto")
    with pytest.raises(Refused):
        read_code_list(path, "xlsx")


def test_csv_from_excel_in_spanish(tmp_path: Path) -> None:
    path = tmp_path / "a.csv"
    path.write_bytes("Código;Equipo\r\nK23;Mesón, con ruedas\r\n".encode("cp1252"))
    assert items(read_code_list(path, "csv")) == {"K23": "Mesón, con ruedas"}


def test_bare_numbers_only_when_there_are_no_letters() -> None:
    assert items(pairs([["23.0", "Mesón"], ["60 a", "Horno"], ["Total", "12"]])) == {
        "23": "Mesón",
        "60a": "Horno",
    }
    assert items(pairs([["1", "K23", "Mesón"], ["2", "Muebles sueltos"]])) == {"K23": "Mesón"}
    assert items(pairs([["K23 Mesón"], ["K24 - Horno"]])) == {"K23": "Mesón", "K24": "Horno"}


def test_a_code_with_two_names_is_told_and_not_guessed() -> None:
    found = pairs([["K1", "Mesón"], ["K1", "mesón"], ["K2", "Horno"], ["K2", "Campana"]])
    assert found == {"items": [{"code": "K1", "name": "Mesón"}], "unclear": ["K2"]}


def test_command(tmp_path: Path) -> None:
    path = tmp_path / "a.csv"
    path.write_text("K1,Horno", encoding="utf-8")
    request = json.dumps({"path": str(path), "kind": "codes", "as": "csv"})
    done = subprocess.run(
        [sys.executable, "-I", "-m", "cad_worker.plan_import"],
        input=request.encode(),
        capture_output=True,
        check=True,
    )
    assert json.loads(done.stdout) == {"items": [{"code": "K1", "name": "Horno"}], "unclear": []}
