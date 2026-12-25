"""Cuánto de una hoja real quedó bien leído, por zona.

    uv run python -m tests.plan_import_real_score plano.pdf verdad.json

`plano.pdf` puede ser también una respuesta ya guardada del lector (.json). La verdad se anota
mirando la hoja y no va a git: es el plano de un cliente (`reference/`). Todo en unidades del trazo:

    {"zonas": [{"nombre": "cocina", "caja": [x0, y0, x1, y1],
                "muros": [[x0, y0, x1, y1]], "vanos": [["door", x, y]], "pilares": [[x, y]],
                "equipos": [["K23", x, y]]}]}

Los equipos son los códigos escritos en la hoja, anotados mirándola y no con el código del lector.
Uno queda bien si una pieza lo lleva y está ahí. Sobran las piezas con un código que ahí no está
escrito; las que no llevan código se cuentan aparte, porque pueden ser equipos de verdad."""

from __future__ import annotations

import json
import math
import re
import sys
from collections import Counter
from pathlib import Path
from typing import Any

from cad_worker.plan_import.read import answer
from shapely import unary_union
from shapely.affinity import rotate, translate
from shapely.geometry import LineString, Point, box

WALL_SLACK_MM = 120.0
OPENING_MM = 500.0
CODE_MM = 500.0
CODE = re.compile(r"[A-Z]{1,2}\d{1,3}[a-z]?")


def score(reply: dict[str, Any], truth: dict[str, Any]) -> dict[str, dict[str, Any]]:
    k = reply["scale"]["mm_per_unit"]
    walls = {o["id"]: o for o in reply["ops"] if o["op"] == "wall.add"}
    lines = {i: LineString([_at(o["a"], k), _at(o["b"], k)]) for i, o in walls.items()}
    openings = [
        (o["type"], lines[o["wall_id"]].interpolate((o["offset"] + o["width"] / 2) / k))
        for o in reply["ops"]
        if o["op"] == "opening.add"
    ]
    wide = Counter[str]()  # un muro que es solo la puerta no sobra
    for o in reply["ops"]:
        if o["op"] == "opening.add":
            wide[o["wall_id"]] += round(o["width"])
    columns = [Point(_at(o["path"][0], k)) for o in reply["ops"] if o["op"] == "element.add"]
    clues = {p["id"]: p["clues"] for p in reply["pieces"]}
    equipment = [
        (clues[o["id"]], _body(o, k))
        for o in reply["ops"]
        if o["op"] == "equipment.place" and "group" not in o
    ]
    out = {}
    for zone in truth["zonas"]:
        area = box(*zone["caja"])
        missed: list[str] = []
        real = [LineString([w[:2], w[2:]]) for w in zone["muros"]]
        ok = Counter[str]()
        for line in real:
            near = [
                ln.buffer(WALL_SLACK_MM / k + walls[i]["thickness"] / 2 / k, cap_style="square")
                for i, ln in lines.items()
                if _turn(ln, line) < 8
            ]
            if line.intersection(unary_union(near)).length >= 0.75 * line.length:
                ok["muros"] += 1
            else:
                missed.append(f"muro {_round(line)}")
        around = unary_union([ln.buffer(300 / k, cap_style="square") for ln in real])
        extra = [
            f"{i} {_round(ln)}"
            for i, ln in lines.items()
            if area.contains(ln.centroid)
            and wide[i] < 0.8 * ln.length * k
            and ln.intersection(around).length < 0.5 * ln.length
        ]
        free = list(openings)
        for kind, x, y in zone["vanos"]:
            here = [
                o for o in free if o[0] == kind and o[1].distance(Point(x, y)) <= OPENING_MM / k
            ]
            if here:
                free.remove(min(here, key=lambda o: o[1].distance(Point(x, y))))
                ok["vanos"] += 1
            else:
                missed.append(f"{kind} {round(x)},{round(y)}")
        odd = [f"{kind} {round(at.x)},{round(at.y)}" for kind, at in free if area.contains(at)]
        for x, y in zone.get("pilares", []):
            if any(c.distance(Point(x, y)) <= 300 / k for c in columns):
                ok["pilares"] += 1
            else:
                missed.append(f"pilar {round(x)},{round(y)}")
        ours = [(text, Point(x, y)) for text, x, y in zone["equipos"]]
        for text, at in ours:
            if any(text in c and b.distance(at) <= CODE_MM / k for c, b in equipment):
                ok["equipos"] += 1
            else:
                missed.append(f"{text} {round(at.x)},{round(at.y)}")
        wrong, uncoded = [], 0
        for own, body in equipment:
            if not area.contains(body.centroid):
                continue
            codes = [c for c in own if CODE.fullmatch(c)]
            uncoded += not codes
            wrong += [
                f"{c} {round(body.centroid.x)},{round(body.centroid.y)}"
                for c in codes
                if not any(c == text and body.distance(at) <= CODE_MM / k for text, at in ours)
            ]
        totals = {
            "muros": len(real),
            "vanos": len(zone["vanos"]),
            "pilares": len(zone.get("pilares", [])),
            "equipos": len(ours),
        }
        out[zone["nombre"]] = {
            **{name: (ok[name], total) for name, total in totals.items()},
            "falta": missed,
            "sobra": {"muros": extra, "vanos": odd, "equipos": wrong},
            "sin código": uncoded,
        }
    return out


def _at(p: dict[str, float], k: float) -> tuple[float, float]:
    return p["x"] / k, p["y"] / k


def _body(op: dict[str, Any], k: float) -> Any:
    w, d = op["footprint"]["w"] / k / 2, op["footprint"]["d"] / k / 2
    return translate(rotate(box(-w, -d, w, d), op["rotation"]), *_at(op["position"], k))


def _turn(p: LineString, q: LineString) -> float:
    def angle(line: LineString) -> float:
        (x0, y0), (x1, y1) = line.coords
        return math.degrees(math.atan2(y1 - y0, x1 - x0))

    turn = abs(angle(p) - angle(q)) % 180
    return min(turn, 180 - turn)


def _round(line: LineString) -> list[int]:
    return [round(v) for p in line.coords for v in p]


def main(plan: str, truth: str) -> None:
    path = Path(plan)
    if path.suffix == ".json":
        reply = json.loads(path.read_text())
    else:
        reply = answer({"path": plan, "kind": path.suffix[1:].lower()})
    zones = score(reply, json.loads(Path(truth).read_text()))
    kinds = ("muros", "vanos", "pilares", "equipos")
    for name, zone in zones.items():
        print(name, " ".join(f"{kind} {zone[kind][0]}/{zone[kind][1]}" for kind in kinds))
        print("  falta:", "; ".join(zone["falta"]) or "nada")
        for kind, items in zone["sobra"].items():
            print(f"  sobra en {kind}:", "; ".join(items) or "nada")
    for kind in kinds:
        good, total = (sum(z[kind][i] for z in zones.values()) for i in (0, 1))
        spare = sum(len(z["sobra"].get(kind, [])) for z in zones.values())
        more = "" if kind == "pilares" else f", sobran {spare}"
        print(f"TOTAL {kind}: {good}/{total} ({good / max(total, 1):.0%}){more}")
    print("Equipos sin código:", sum(z["sin código"] for z in zones.values()))


if __name__ == "__main__":
    main(*sys.argv[1:3])
