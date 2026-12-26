"""El listado de códigos, con archivos inventados."""

from __future__ import annotations

import json
import subprocess
import sys
import zipfile
from pathlib import Path
from typing import Any

import pytest
from cad_worker.plan_import.code_list import Cell, code_names, read_code_list
from cad_worker.plan_import.model import Refused

NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'


def items(found: dict[str, Any]) -> dict[str, str]:
    return {item["code"]: item["name"] for item in found["items"]}


def pairs(rows: list[list[str]]) -> dict[str, Any]:
    return code_names([[[Cell(i, i + 0.9, text) for i, text in enumerate(row)] for row in rows]])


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
            '<row><c r="A1" t="s"><v>0</v></c><c r="B1"><v>2</v></c>'
            '<c r="C1" t="s"><v>1</v></c></row>'
            '<row><c t="inlineStr"><is><t>K-07 B</t></is></c>'
            '<c r="C2" t="inlineStr"><is><t>Campana</t></is></c></row>'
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
    assert items(found) == {"K1": "Mesón"}
    assert (found["unclear"], found["columns"]) == (["K2"], [])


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
    assert json.loads(done.stdout) == {
        "items": [{"code": "K1", "name": "Horno"}],
        "unclear": [],
        "columns": [],
        "details": [],
    }


def test_the_heading_tells_which_column_is_the_name() -> None:
    rows = [
        ["Zona", "Código", "Marca", "Modelo", "Descripción", "Cant."],
        ["Cocina", "K61", "Rational", "XS61", "Horno mixto", "1"],
        ["Cocina", "K23", "", "", "Mesón", "2"],
    ]
    found = pairs(rows)
    assert items(found) == {"K61": "Horno mixto", "K23": "Mesón"}
    assert found["columns"] == []


def test_without_a_heading_two_columns_of_words_are_asked() -> None:
    found = pairs([["K61", "Rational", "Horno mixto"], ["K23", "Fagor", "Mesón"]])
    assert found["items"] == []
    assert [items(column) for column in found["columns"]] == [
        {"K61": "Rational", "K23": "Fagor"},
        {"K61": "Horno mixto", "K23": "Mesón"},
    ]


def test_two_headings_that_could_be_the_name_are_asked() -> None:
    rows = [["Cód.", "Equipo", "Descripción"], ["K61", "Horno", "Mixto de 6 bandejas"]]
    assert [column["title"] for column in pairs(rows)["columns"]] == ["Equipo", "Descripción"]


def test_the_name_can_come_before_the_code() -> None:
    assert items(pairs([["Horno mixto", "K61"], ["Mesón", "K23"]])) == {
        "K61": "Horno mixto",
        "K23": "Mesón",
    }
    side = pairs([["Horno", "K1", "Mesón", "K2"], ["Campana", "K3", "Repisa", "K4"]])
    assert items(side) == {"K1": "Horno", "K2": "Mesón", "K3": "Campana", "K4": "Repisa"}


def test_pdf_with_the_brand_first(tmp_path: Path) -> None:
    rows = [("K61", "Rational", "Horno mixto"), ("K23", "", "Mesón de trabajo")]
    texts = [
        (x, 300.0 - 20 * i, text)
        for i, row in enumerate(rows)
        for x, text in zip((40.0, 100.0, 220.0), row, strict=True)
        if text
    ]
    head: list[tuple[float, float, str]] = [
        (40.0, 340.0, "Código"),
        (100.0, 340.0, "Marca"),
        (220.0, 340.0, "Equipo"),
    ]
    found = read_code_list(write_pdf(tmp_path / "a.pdf", [*head, *texts]), "pdf")
    assert items(found) == {"K61": "Horno mixto", "K23": "Mesón de trabajo"}
    asked = read_code_list(write_pdf(tmp_path / "b.pdf", texts), "pdf")
    assert asked["items"] == []
    assert items(asked["columns"][1]) == {"K61": "Horno mixto", "K23": "Mesón de trabajo"}


def test_xlsx_empty_cells_keep_their_column(tmp_path: Path) -> None:
    def cell(ref: str, text: str) -> str:
        return f'<c r="{ref}" t="inlineStr"><is><t>{text}</t></is></c>'

    path = tmp_path / "a.xlsx"
    rows = [
        [("A1", "Código"), ("B1", "Marca"), ("C1", "Nombre")],
        [("A2", "K61"), ("B2", "Rational"), ("C2", "Horno mixto")],
        [("A3", "K23"), ("C3", "Mesón")],
    ]
    body = "".join(f"<row>{''.join(cell(*c) for c in row)}</row>" for row in rows)
    with zipfile.ZipFile(path, "w") as package:
        package.writestr(
            "xl/worksheets/sheet1.xml", f"<worksheet {NS}><sheetData>{body}</sheetData></worksheet>"
        )
    assert items(read_code_list(path, "xlsx")) == {"K61": "Horno mixto", "K23": "Mesón"}


def test_a_lone_column_that_may_be_the_brand_is_asked() -> None:
    same = pairs([["K1", "Rational"], ["K2", "Rational"], ["K3", "Rational"]])
    assert same["items"] == []
    assert len(same["columns"]) == 1
    other = pairs(
        [["Código", "Fabricante", "Cant."], ["K1", "Rational", "1"], ["K2", "Fagor", "1"]]
    )
    assert [column["title"] for column in other["columns"]] == ["Fabricante"]
    brand = pairs([["Código", "Marca"], ["K1", "Rational"]])
    assert (brand["items"], brand["columns"]) == ([], [])


def test_a_sheet_size_does_not_hide_a_list_of_numbers() -> None:
    rows = [
        ["Listado", "A4"],
        ["A4", "Formato"],
        ["23", "Mesón"],
        ["24", "Horno"],
        ["25", "Repisa"],
    ]
    found = items(pairs(rows))
    assert {code: found[code] for code in ("23", "24", "25")} == {
        "23": "Mesón",
        "24": "Horno",
        "25": "Repisa",
    }


def test_small_letters_are_codes_and_units_are_not() -> None:
    assert items(pairs([["k23", "Mesón", "m2"]])) == {"K23": "Mesón"}
    assert items(pairs([["k24 Horno"], ["m2 de acero"]])) == {"K24": "Horno"}


def test_too_many_rows_or_sheets_are_refused(tmp_path: Path) -> None:
    with pytest.raises(Refused, match="demasiado largo"):
        pairs([["K1", "Horno"]] * 20_001)
    path = tmp_path / "a.xlsx"
    with zipfile.ZipFile(path, "w") as package:
        for number in range(51):
            package.writestr(f"xl/worksheets/sheet{number}.xml", f"<worksheet {NS}/>")
    with pytest.raises(Refused, match="demasiado largo"):
        read_code_list(path, "xlsx")


def test_a_quantity_like_x2_is_not_a_code() -> None:
    out = pairs([["K23", "Mesón", "x2"], ["K24", "Horno", "x1"]])
    assert items(out) == {"K23": "Mesón", "K24": "Horno"}


def test_numbered_notes_do_not_replace_the_codes() -> None:
    notes = [[str(n), text] for n, text in enumerate(NOTES, 1)]
    out = pairs([["K23", "Mesón"], ["K24", "Horno"], *notes])
    assert items(out) == {"K23": "Mesón", "K24": "Horno"}


NOTES = ["Verificar medidas en obra", "Cotas en metros", "No escalar", "Ver detalle de ductos"]


# ---------- La ficha completa ----------


def details(found: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {d["code"]: d for d in found["details"]}


FULL = ["N°", "EQUIPO", "MARCA", "MODELO", "CANT.", "MEDIDAS (cm)"]


def test_the_whole_sheet_brings_brand_model_quantity_and_size() -> None:
    found = pairs(
        [
            ["CUADRO DE EQUIPOS"],
            FULL,
            ["1", "Horno mixto", "Marca A", "XR-10", "2", "85x78,3x105"],
            ["02", "Mesón de trabajo", "-", "S/M", "37 un.", "190 x 70"],
            ["3", "Campana", "Marca B", "C 20", "varias", "a medida"],
        ]
    )
    assert items(found) == {"1": "Horno mixto", "2": "Mesón de trabajo", "3": "Campana"}
    said = details(found)
    assert said["1"] == {
        "code": "1",
        "brand": "Marca A",
        "model": "XR-10",
        "quantity": 2,
        "size": "85x78,3x105",
        "mm": {"w": 850, "d": 783, "h": 1050},
    }
    assert (said["2"]["brand"], said["2"]["model"], said["2"]["quantity"]) == (None, None, 37)
    assert said["2"]["mm"] == {"w": 1900, "d": 700, "h": None}
    assert (said["3"]["quantity"], said["3"]["size"], said["3"]["mm"]) == (None, "a medida", None)


def test_a_size_without_its_unit_is_kept_as_written() -> None:
    found = pairs([["CÓDIGO", "EQUIPO", "MEDIDAS"], ["K1", "Horno", "190x70x85"]])
    assert details(found)["K1"]["size"] == "190x70x85"
    assert details(found)["K1"]["mm"] is None


def test_the_three_sides_in_their_own_columns() -> None:
    head = ["CÓDIGO", "EQUIPO", "LARGO (mm)", "ANCHO (mm)", "ALTO (mm)"]
    found = pairs([head, ["K1", "Horno", "1.900", "700", "850"], ["K2", "Mesa", "1200", "", ""]])
    assert details(found)["K1"]["mm"] == {"w": 1900, "d": 700, "h": 850}
    assert details(found)["K2"]["mm"] is None


def test_a_code_in_two_zones_adds_its_quantities_and_keeps_no_contradiction() -> None:
    rows = [["5", "Mesón", "A", "X1", "2", ""], ["5", "Mesón", "B", "X1", "3", ""]]
    five = details(pairs([FULL, *rows]))["5"]
    assert (five["quantity"], five["brand"], five["model"]) == (5, None, "X1")


def test_without_titles_nothing_more_is_taken() -> None:
    found = pairs([["K1", "Horno", "2"], ["K2", "Mesa", "1"]])
    assert (items(found), found["details"]) == ({"K1": "Horno", "K2": "Mesa"}, [])


def test_two_lists_side_by_side_keep_their_own_quantity() -> None:
    head = ["CÓDIGO", "EQUIPO", "CANT."]
    found = pairs([[*head, *head], ["K1", "Horno", "2", "K9", "Repisa", "4"]])
    said = details(found)
    assert (said["K1"]["quantity"], said["K9"]["quantity"]) == (2, 4)


def test_a_pdf_sheet_with_its_titles(tmp_path: Path) -> None:
    columns = (40, 80, 220, 300, 380, 430)
    rows = [
        (340, ("ITEM", "EQUIPO", "MARCA", "MODELO", "CANT.", "MEDIDAS (mm)")),
        (320, ("1", "Horno mixto", "Marca A", "XR-10", "2", "850x783x1050")),
        (300, ("2", "Congelador vertical", "Marca B", "CV 700", "11", "700x800x2050")),
    ]
    texts = [(float(x), float(y), t) for y, row in rows for x, t in zip(columns, row, strict=True)]
    found = read_code_list(write_pdf(tmp_path / "a.pdf", texts), "pdf")
    assert items(found) == {"1": "Horno mixto", "2": "Congelador vertical"}
    two = details(found)["2"]
    assert (two["brand"], two["model"], two["quantity"]) == ("Marca B", "CV 700", 11)
    assert two["mm"] == {"w": 700, "d": 800, "h": 2050}


def test_a_quantity_before_the_code_is_not_given_to_the_other_list() -> None:
    head = ["CANT.", "CÓDIGO", "EQUIPO"]
    rows = [["", "K1", "Horno", "5", "K7", "Mesa"], ["2", "K2", "Campana", "3", "K8", "Repisa"]]
    said = details(pairs([[*head, *head], *rows]))
    assert {code: d["quantity"] for code, d in said.items()} == {"K7": 5, "K2": 2, "K8": 3}


def test_a_quantity_between_two_lists_belongs_to_no_one() -> None:
    head = ["CÓDIGO", "EQUIPO", "CANT.", "CÓDIGO", "EQUIPO"]
    assert details(pairs([head, ["K1", "Horno", "5", "K7", "Mesa"]])) == {}


def test_two_lists_of_bare_numbers_side_by_side_are_read_whole() -> None:
    head = ["N°", "EQUIPO", "CANT."]
    rows = [["1", "Horno", "2", "3", "Repisa", "4"], ["2", "Mesa", "1", "4", "Campana", "6"]]
    found = pairs([[*head, *head], *rows])
    assert items(found) == {"1": "Horno", "2": "Mesa", "3": "Repisa", "4": "Campana"}
    assert {c: d["quantity"] for c, d in details(found).items()} == {"1": 2, "2": 1, "3": 4, "4": 6}


def test_the_unit_column_does_not_hide_the_quantity() -> None:
    found = pairs([["CÓDIGO", "EQUIPO", "UNIDAD", "CANTIDAD"], ["K1", "Horno", "un", "4"]])
    assert details(found)["K1"]["quantity"] == 4


@pytest.mark.parametrize(
    ("order", "expected"),
    [
        ("HxAxF", {"w": 700, "d": 850, "h": 1900}),
        ("AxFxH", {"w": 1900, "d": 700, "h": 850}),
        ("LxAxH", {"w": 1900, "d": 700, "h": 850}),
        ("AxFxA", {"w": 1900, "d": 700, "h": 850}),
        ("AxAxF", None),
    ],
)
def test_the_title_says_the_order_of_the_sides(order: str, expected: dict[str, int] | None) -> None:
    rows = [["CÓDIGO", "EQUIPO", f"MEDIDAS ({order}) mm"], ["K1", "Horno", "1900x700x850"]]
    said = details(pairs(rows))["K1"]
    assert (said["size"], said["mm"]) == ("1900x700x850", expected)
