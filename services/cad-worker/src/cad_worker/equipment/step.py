"""Escribe sólidos ACIS como STEP, el formato abierto que ya sabe leer `packages/model-convert`.

Cada cara queda con su superficie y su borde. Una cara que no se entiende se salta y se cuenta: las
demás se siguen viendo."""

from __future__ import annotations

import math
from collections.abc import Callable, Iterable

from cad_worker.equipment.place import Place, dot, length, times, unit
from cad_worker.equipment.sab import BadSolid, Record, Token, Vec

Color = tuple[float, float, float]
NOTHING = -1
SPLINES = ("nubs", "nurbs")


def _num(value: float) -> str:
    if not math.isfinite(value):
        raise BadSolid("un número no es un número")
    text = f"{value:.12G}"
    mark = text.find("E")
    head, tail = (text, "") if mark < 0 else (text[:mark], text[mark:])
    return (head if "." in head else f"{head}.") + tail


def _yes(value: bool) -> str:
    return ".T." if value else ".F."


class StepFile:
    """Un archivo en milímetros. Los sólidos se agregan ya puestos en su lugar."""

    def __init__(self) -> None:
        self.lines: list[str] = []
        self.shells: list[int] = []
        self.styles: list[int] = []
        # Los vértices, ya en su lugar: para saber cuánto mide.
        self.corners: list[Vec] = []
        self.faces = 0
        self.skipped = 0
        self._colors: dict[Color, int] = {}

    def add(self, text: str) -> int:
        self.lines.append(text)
        return len(self.lines)

    def refs(self, items: Iterable[int]) -> str:
        return "(" + ",".join(f"#{item}" for item in items) + ")"

    def point(self, v: Vec) -> int:
        return self.add(f"CARTESIAN_POINT('',({_num(v[0])},{_num(v[1])},{_num(v[2])}))")

    def direction(self, v: Vec) -> int:
        x, y, z = unit(v)
        return self.add(f"DIRECTION('',({_num(x)},{_num(y)},{_num(z)}))")

    def axes(self, at: Vec, z: Vec, x: Vec) -> int:
        """Origen, eje y hacia dónde parte."""
        flat = tuple(a - b * dot(x, z) / (dot(z, z) or 1.0) for a, b in zip(x, z, strict=True))
        if length((flat[0], flat[1], flat[2])) <= 1e-9 * (length(x) or 1.0):
            raise BadSolid("ejes paralelos")
        parts = (self.point(at), self.direction(z), self.direction((flat[0], flat[1], flat[2])))
        return self.add(f"AXIS2_PLACEMENT_3D('',#{parts[0]},#{parts[1]},#{parts[2]})")

    def paint(self, item: int, color: Color) -> None:
        style = self._colors.get(color)
        if style is None:
            red, green, blue = color
            rgb = self.add(f"COLOUR_RGB('',{_num(red)},{_num(green)},{_num(blue)})")
            fill = self.add(f"FILL_AREA_STYLE_COLOUR('',#{rgb})")
            area = self.add(f"FILL_AREA_STYLE('',(#{fill}))")
            surface = self.add(f"SURFACE_STYLE_FILL_AREA(#{area})")
            side = self.add(f"SURFACE_SIDE_STYLE('',(#{surface}))")
            usage = self.add(f"SURFACE_STYLE_USAGE(.BOTH.,#{side})")
            style = self.add(f"PRESENTATION_STYLE_ASSIGNMENT((#{usage}))")
            self._colors[color] = style
        self.styles.append(self.add(f"STYLED_ITEM('',(#{style}),#{item})"))

    def text(self) -> str:
        app = self.add("APPLICATION_CONTEXT('automotive design')")
        self.add(
            "APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,"
            f"#{app})"
        )
        about = self.add(f"PRODUCT_CONTEXT('',#{app},'mechanical')")
        product = self.add(f"PRODUCT('equipo','equipo','',(#{about}))")
        form = self.add(f"PRODUCT_DEFINITION_FORMATION('','',#{product})")
        design = self.add(f"PRODUCT_DEFINITION_CONTEXT('part definition',#{app},'design')")
        definition = self.add(f"PRODUCT_DEFINITION('design','',#{form},#{design})")
        shape = self.add(f"PRODUCT_DEFINITION_SHAPE('','',#{definition})")
        mm = self.add("(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))")
        radian = self.add("(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))")
        solid = self.add("(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())")
        near = self.add(
            f"UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-3),#{mm},"
            "'distance_accuracy_value','')"
        )
        context = self.add(
            "(GEOMETRIC_REPRESENTATION_CONTEXT(3)"
            f"GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#{near}))"
            f"GLOBAL_UNIT_ASSIGNED_CONTEXT((#{mm},#{radian},#{solid}))"
            "REPRESENTATION_CONTEXT('',''))"
        )
        model = self.add(
            f"MANIFOLD_SURFACE_SHAPE_REPRESENTATION('',{self.refs(self.shells)},#{context})"
        )
        self.add(f"SHAPE_DEFINITION_REPRESENTATION(#{shape},#{model})")
        if self.styles:
            self.add(
                "MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION('',"
                f"{self.refs(self.styles)},#{context})"
            )
        body = "\n".join(f"#{i}={line};" for i, line in enumerate(self.lines, 1))
        return (
            "ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\n"
            "FILE_NAME('','',(''),(''),'','','');\nFILE_SCHEMA(('AUTOMOTIVE_DESIGN'));\nENDSEC;\n"
            f"DATA;\n{body}\nENDSEC;\nEND-ISO-10303-21;\n"
        )


def add_solid(out: StepFile, records: list[Record], place: Place, color: Color) -> None:
    """Agrega todo lo que trae un registro ACIS. `place` ya lleva a milímetros."""
    for at, record in enumerate(records):
        if record.name == "body":
            _Body(out, records, place, color).add(at)


class _Body:
    def __init__(self, out: StepFile, records: list[Record], place: Place, color: Color) -> None:
        self.out = out
        self.records = records
        self.place = place
        self.color = color
        self.scale = 1.0
        self.done: dict[tuple[str, int], int] = {}
        # Lo que agregó la cara que se está escribiendo: si falla, se devuelve solo eso.
        self.fresh: list[tuple[str, int]] = []
        self.shared = _shared(records)

    def get(self, at: int, kind: str) -> Record:
        if not 0 <= at < len(self.records):
            raise BadSolid(f"falta {kind}")
        record = self.records[at]
        if record.name.split("-")[-1] != kind:
            raise BadSolid(f"se esperaba {kind} y es {record.name}")
        return record

    def chain(self, first: int, kind: str, follow: int = 3) -> list[tuple[int, Record]]:
        """Los de una lista, cada uno con el puntero al siguiente en `follow`."""
        found: list[tuple[int, Record]] = []
        seen: set[int] = set()
        while first != NOTHING and first not in seen:
            seen.add(first)
            record = self.get(first, kind)
            found.append((first, record))
            first = record.pointer(follow)
        return found

    def add(self, at: int) -> None:
        body = self.records[at]
        links = [value for kind, value in body.tokens if kind == "$"]
        # attrib, historia, lump, wire, transform
        if len(links) > 4 and links[4] != NOTHING:
            axes = self.get(links[4], "transform")
            x, y, z, move = axes.of("v")[:4]
            grow = float(axes.of("d")[0])
            inner = Place(times(x, grow), times(y, grow), times(z, grow), move)
            self.place = self.place.after(inner)
        scale = self.place.scale
        if scale is None:
            raise BadSolid("está deformado por el bloque que lo contiene")
        self.scale = scale
        color = self.painted(body) or self.color
        for _, lump in self.chain(links[2], "lump"):
            lump_color = self.painted(lump) or color
            for _, shell in self.chain(lump.pointer(4), "shell"):
                self.shell(shell, self.painted(shell) or lump_color)

    def shell(self, shell: Record, color: Color) -> None:
        faces: list[int] = []
        for _, first in self.shell_faces(shell):
            for _, face in self.chain(first, "face"):
                before = len(self.out.lines)
                self.fresh = []
                try:
                    item = self.face(face)
                except (BadSolid, IndexError, TypeError, ValueError, ZeroDivisionError):
                    # Lo que alcanzó a escribir no queda colgando en el archivo.
                    del self.out.lines[before:]
                    for key in self.fresh:
                        del self.done[key]
                    self.out.skipped += 1
                    continue
                self.out.paint(item, self.painted(face) or color)
                faces.append(item)
        if faces:
            shape = self.out.add(f"OPEN_SHELL('',{self.out.refs(faces)})")
            self.out.shells.append(self.out.add(f"SHELL_BASED_SURFACE_MODEL('',(#{shape}))"))
            self.out.faces += len(faces)

    def shell_faces(self, shell: Record) -> list[tuple[int, int]]:
        firsts = [(0, shell.pointer(5))]
        for at, sub in self.chain(shell.pointer(4), "subshell"):
            firsts += [(at, value) for value in sub.of("$")[1:] if self.is_face(value)]
        return firsts

    def is_face(self, at: int) -> bool:
        return 0 <= at < len(self.records) and self.records[at].name == "face"

    def painted(self, record: Record) -> Color | None:
        at, seen = record.pointer(0), set[int]()
        while 0 <= at < len(self.records) and at not in seen:
            seen.add(at)
            attrib = self.records[at]
            if attrib.name.startswith("rgb_color"):
                numbers = attrib.of("d")[:3]
                for text in attrib.of("s"):
                    numbers = numbers or [float(part) for part in text.split()[:3]]
                if len(numbers) == 3 and all(0 <= part <= 1 for part in numbers):
                    return (numbers[0], numbers[1], numbers[2])
            at = attrib.pointer(2)
        return None

    # ---- una cara ----

    def face(self, face: Record) -> int:
        links = face.of("$")  # attrib, historia, siguiente, loop, shell, subshell, superficie
        surface, flipped = self.surface(links[6])
        bounds = [self.loop(loop) for _, loop in self.chain(links[3], "loop")]
        if not bounds:
            bounds = [self.whole(links[6])]
        same = _yes(bool(face.of("b")[0]) == flipped)
        return self.out.add(f"ADVANCED_FACE('',{self.out.refs(bounds)},#{surface},{same})")

    def whole(self, at: int) -> int:
        """Una esfera o un anillo enteros no tienen borde: se dice con un punto."""
        record = self.records[at]
        if record.name not in ("sphere-surface", "torus-surface"):
            raise BadSolid("una cara sin borde")
        point = self.place.point(record.of("v")[0])
        vertex = self.out.add(f"VERTEX_POINT('',#{self.out.point(point)})")
        return self.bound(self.out.add(f"VERTEX_LOOP('',#{vertex})"))

    def bound(self, loop: int) -> int:
        return self.out.add(f"FACE_BOUND('',#{loop},.T.)")

    def loop(self, loop: Record) -> int:
        edges: list[int] = []
        corner = NOTHING
        for _, coedge in self.chain(loop.pointer(4), "coedge"):
            links = coedge.of("$")  # attrib, historia, siguiente, anterior, socio, edge, loop
            edge = self.get(links[5], "edge")
            if edge.of("$")[5] == NOTHING:
                corner = edge.of("$")[2]  # La punta de un cono: un borde sin largo.
                continue
            drawn = self.once("edge", links[5], self.edge)
            along = _yes(not coedge.of("b")[0])
            edges.append(self.out.add(f"ORIENTED_EDGE('',*,*,#{drawn},{along})"))
        if edges:
            return self.bound(self.out.add(f"EDGE_LOOP('',{self.out.refs(edges)})"))
        vertex = self.once("vertex", corner, self.vertex)
        return self.bound(self.out.add(f"VERTEX_LOOP('',#{vertex})"))

    def once(self, kind: str, at: int, make: Callable[[int], int]) -> int:
        key = (kind, at)
        if key not in self.done:
            self.done[key] = make(at)
            self.fresh.append(key)
        return self.done[key]

    def vertex(self, at: int) -> int:
        point = self.get(self.get(at, "vertex").of("$")[-1], "point")
        corner = self.place.point(point.of("v")[0])
        self.out.corners.append(corner)
        placed = self.out.point(corner)
        return self.out.add(f"VERTEX_POINT('',#{placed})")

    def edge(self, at: int) -> int:
        edge = self.records[at]
        links = edge.of("$")  # attrib, historia, inicio, fin, coedge, curva
        start = self.once("vertex", links[2], self.vertex)
        end = self.once("vertex", links[3], self.vertex)
        curve, flipped = self.curve(links[5])
        same = _yes(bool(edge.of("b")[0]) == flipped)
        return self.out.add(f"EDGE_CURVE('',#{start},#{end},#{curve},{same})")

    # ---- curvas ----

    def curve(self, at: int) -> tuple[int, bool]:
        """La curva escrita, y si quedó recorrida al revés."""
        record = self.records[at] if 0 <= at < len(self.records) else Record("", [])
        if record.name == "straight-curve":
            return self.line(*record.of("v")[:2]), False
        if record.name == "ellipse-curve":
            return self.ellipse(record.of("v"), record.of("d")[0]), False
        if record.name == "intcurve-curve":
            return self.spline(self.inside(record)), bool(record.of("b")[0])
        raise BadSolid(f"curva {record.name}")

    def line(self, at: Vec, along: Vec) -> int:
        point = self.out.point(self.place.point(at))
        vector = self.out.add(f"VECTOR('',#{self.out.direction(self.place.turn(along))},1.)")
        return self.out.add(f"LINE('',#{point},#{vector})")

    def ellipse(self, vectors: list[Vec], ratio: float) -> int:
        center, normal, major = vectors[:3]
        axis = self.place.turn(normal)
        if self.place.mirrored:
            axis = times(axis, -1.0)  # En un espejo se recorre al otro lado.
        axes = self.out.axes(self.place.point(center), axis, self.place.turn(major))
        big = length(major) * self.scale
        if abs(ratio - 1) < 1e-9:
            return self.out.add(f"CIRCLE('',#{axes},{_num(big)})")
        return self.out.add(f"ELLIPSE('',#{axes},{_num(big)},{_num(big * abs(ratio))})")

    def inside(self, record: Record) -> list[Token]:
        """Lo que hay dentro de las llaves. "ref 5" es lo mismo que la quinta que se escribió."""
        return _follow(_nested(record.tokens), self.shared)

    def spline(self, tokens: list[Token]) -> int:
        at = _find_spline(tokens, surface=False)
        rational = tokens[at][1] == "nurbs"
        degree = int(tokens[at + 1][1])
        at += 3  # el grado y si cierra
        knots, at = _knots(tokens, at + 1, int(tokens[at][1]))
        count = sum(times for _, times in knots) - degree - 1
        points, weights = self.poles(tokens, at, count, rational)
        controls = self.out.refs(points)
        many, values = _knot_text(knots)
        if not rational:
            return self.out.add(
                f"B_SPLINE_CURVE_WITH_KNOTS('',{degree},{controls},.UNSPECIFIED.,.F.,.F.,"
                f"{many},{values},.UNSPECIFIED.)"
            )
        heavy = ",".join(_num(weight) for weight in weights)
        return self.out.add(
            f"(BOUNDED_CURVE()B_SPLINE_CURVE({degree},{controls},.UNSPECIFIED.,.F.,.F.)"
            f"B_SPLINE_CURVE_WITH_KNOTS({many},{values},.UNSPECIFIED.)CURVE()"
            f"GEOMETRIC_REPRESENTATION_ITEM()RATIONAL_B_SPLINE_CURVE(({heavy}))"
            "REPRESENTATION_ITEM(''))"
        )

    def poles(
        self, tokens: list[Token], at: int, count: int, rational: bool
    ) -> tuple[list[int], list[float]]:
        wide = 4 if rational else 3
        if not 1 < count <= 200_000:
            raise BadSolid("una curva sin puntos")
        numbers = [_number(token) for token in tokens[at : at + count * wide]]
        if len(numbers) != count * wide:
            raise BadSolid("una curva cortada")
        points: list[int] = []
        weights: list[float] = []
        for i in range(0, len(numbers), wide):
            x, y, z = numbers[i : i + 3]
            points.append(self.out.point(self.place.point((x, y, z))))
            weights.append(numbers[i + 3] if rational else 1.0)
        return points, weights

    # ---- superficies ----

    def surface(self, at: int) -> tuple[int, bool]:
        """La superficie escrita, y si su lado de afuera quedó al revés que en ACIS."""
        record = self.records[at] if 0 <= at < len(self.records) else Record("", [])
        vectors, numbers = record.of("v"), record.of("d")
        out, place = self.out, self.place
        match record.name:
            case "plane-surface":
                normal, start = vectors[1:3]
                if not any(start):  # Sin partida: en un plano da lo mismo cuál sea.
                    start = (1.0, 0.0, 0.0) if abs(normal[0]) < 0.9 else (0.0, 1.0, 0.0)
                axes = out.axes(place.point(vectors[0]), place.turn(normal), place.turn(start))
                return out.add(f"PLANE('',#{axes})"), False
            case "sphere-surface":
                axes = out.axes(
                    place.point(vectors[0]), place.turn(vectors[2]), place.turn(vectors[1])
                )
                radius = abs(numbers[0]) * self.scale
                return out.add(f"SPHERICAL_SURFACE('',#{axes},{_num(radius)})"), numbers[0] < 0
            case "torus-surface":
                axes = out.axes(
                    *(
                        f(v)
                        for f, v in zip(
                            (place.point, place.turn, place.turn), vectors, strict=False
                        )
                    )
                )
                big, small = (_num(abs(value) * self.scale) for value in numbers[:2])
                return out.add(f"TOROIDAL_SURFACE('',#{axes},{big},{small})"), numbers[1] < 0
            case "cone-surface":
                return self.cone(vectors, numbers)
            case "spline-surface":
                return self.patch(record)
        raise BadSolid(f"superficie {record.name}")

    def cone(self, vectors: list[Vec], numbers: list[float]) -> tuple[int, bool]:
        center, axis, major = vectors[:3]
        ratio, sine, cosine = numbers[:3]
        inward = cosine < 0
        if abs(ratio - 1) > 1e-6:
            if abs(sine) > 1e-9:
                raise BadSolid("un cono ovalado")
            # Un tubo ovalado: la elipse estirada.
            oval = self.ellipse([center, axis, major], ratio)
            way = self.out.direction(self.place.turn(axis))
            vector = self.out.add(f"VECTOR('',#{way},1.)")
            mirrored = self.place.mirrored
            return (
                self.out.add(f"SURFACE_OF_LINEAR_EXTRUSION('',#{oval},#{vector})"),
                inward != mirrored,
            )
        radius = _num(length(major) * self.scale)
        slope = sine / cosine if cosine else math.inf
        if slope < 0:
            axis = times(axis, -1.0)
        axes = self.out.axes(
            self.place.point(center), self.place.turn(axis), self.place.turn(major)
        )
        if abs(sine) < 1e-9:
            return self.out.add(f"CYLINDRICAL_SURFACE('',#{axes},{radius})"), inward
        angle = _num(math.atan(abs(slope)))
        return self.out.add(f"CONICAL_SURFACE('',#{axes},{radius},{angle})"), inward

    def patch(self, record: Record) -> tuple[int, bool]:
        tokens = self.inside(record)
        # En un espejo, el lado que resulta de sus dos sentidos se da vuelta.
        flipped = bool(record.of("b")[0]) != self.place.mirrored
        if tokens and tokens[0][1] in ("rotsur", "rot_spl_sur") and not _has_spline(tokens):
            return self.turned(tokens), not flipped
        at = _find_spline(tokens, surface=True)
        rational = tokens[at][1] == "nurbs"
        u, v = int(tokens[at + 1][1]), int(tokens[at + 2][1])
        # Con pesos hay una opción más antes de las cuatro de cierre y punta.
        at += 3 + (5 if rational else 4)
        across, along = int(tokens[at][1]), int(tokens[at + 1][1])
        knots_u, at = _knots(tokens, at + 2, across)
        knots_v, at = _knots(tokens, at, along)
        wide = sum(many for _, many in knots_u) - u - 1
        tall = sum(many for _, many in knots_v) - v - 1
        points, weights = self.poles(tokens, at, wide * tall, rational)
        grid = [points[i::wide] for i in range(wide)]
        controls = "(" + ",".join(self.out.refs(row) for row in grid) + ")"
        many_u, values_u = _knot_text(knots_u)
        many_v, values_v = _knot_text(knots_v)
        knots = f"{many_u},{many_v},{values_u},{values_v},.UNSPECIFIED."
        if not rational:
            return self.out.add(
                f"B_SPLINE_SURFACE_WITH_KNOTS('',{u},{v},{controls},.UNSPECIFIED.,"
                f".F.,.F.,.F.,{knots})"
            ), flipped
        heavy = ",".join(
            "(" + ",".join(_num(weight) for weight in weights[i::wide]) + ")" for i in range(wide)
        )
        return self.out.add(
            f"(BOUNDED_SURFACE()B_SPLINE_SURFACE({u},{v},{controls},.UNSPECIFIED.,.F.,.F.,.F.)"
            f"B_SPLINE_SURFACE_WITH_KNOTS({knots})GEOMETRIC_REPRESENTATION_ITEM()"
            f"RATIONAL_B_SPLINE_SURFACE(({heavy}))REPRESENTATION_ITEM('')SURFACE())"
        ), flipped

    def turned(self, tokens: list[Token]) -> int:
        """Una curva que da la vuelta a un eje, sin su forma aproximada."""
        kind = tokens[1][1]
        vectors = [value for this, value in _flat(tokens) if this == "v"]
        if kind == "ellipse":
            ratio = next(_number(token) for token in tokens if token[0] == "d")
            curve = self.ellipse(vectors, ratio)
        elif kind == "straight":
            curve = self.line(vectors[0], vectors[1])
        elif kind == "intcurve":
            curve = self.spline(_follow(_nested(tokens), self.shared))
        else:
            raise BadSolid(f"gira {kind}")
        point = self.out.point(self.place.point(vectors[-2]))
        axis = self.out.direction(self.place.turn(vectors[-1]))
        spin = self.out.add(f"AXIS1_PLACEMENT('',#{point},#{axis})")
        return self.out.add(f"SURFACE_OF_REVOLUTION('',#{curve},#{spin})")


# ---- los tramos entre llaves ----


def _nested(tokens: list[Token]) -> list[Token]:
    """El primer tramo entre llaves, sin las llaves."""
    depth, start = 0, 0
    for at, (kind, _) in enumerate(tokens):
        if kind == "{":
            depth += 1
            if depth == 1:
                start = at + 1
        elif kind == "}":
            depth -= 1
            if depth == 0:
                return tokens[start:at]
    raise BadSolid("una forma sin contenido")


def _shared(records: list[Record]) -> list[list[Token]]:
    """Todos los tramos, en el orden en que se abren: a ese número apunta "ref"."""
    found: list[list[Token]] = []
    for record in records:
        for at, (kind, _) in enumerate(record.tokens):
            if kind == "{" and record.tokens[at + 1][1] != "ref":
                found.append(record.tokens[at:])
    return found


def _follow(tokens: list[Token], shared: list[list[Token]]) -> list[Token]:
    if tokens and tokens[0][1] == "ref":
        at = int(tokens[1][1])
        if not 0 <= at < len(shared):
            raise BadSolid("apunta a una forma que no está")
        return _nested(shared[at])
    return tokens


def _flat(tokens: list[Token]) -> list[Token]:
    """Sin lo que está más adentro."""
    kept: list[Token] = []
    depth = 0
    for token in tokens:
        depth -= token[0] == "}"
        if depth == 0 and token[0] != "}":
            kept.append(token)
        depth += token[0] == "{"
    return kept


def _spline_at(tokens: list[Token], *, surface: bool) -> int | None:
    depth = 0
    for at, (kind, value) in enumerate(tokens[:-2]):
        depth += (kind == "{") - (kind == "}")
        # Una superficie dice dos grados; una curva, uno y si cierra.
        if depth == 0 and value in SPLINES and (tokens[at + 2][0] == "i") == surface:
            return at
    return None


def _has_spline(tokens: list[Token]) -> bool:
    return _spline_at(tokens, surface=True) is not None


def _find_spline(tokens: list[Token], *, surface: bool) -> int:
    at = _spline_at(tokens, surface=surface)
    if at is None:
        raise BadSolid("una forma sin sus puntos")
    return at


def _number(token: Token) -> float:
    if token[0] not in ("d", "i"):
        raise BadSolid("se esperaba un número")
    return float(token[1])


def _knots(tokens: list[Token], at: int, count: int) -> tuple[list[tuple[float, int]], int]:
    if not 2 <= count <= 100_000:
        raise BadSolid("una curva sin tramos")
    knots = [(_number(tokens[at + i * 2]), int(tokens[at + i * 2 + 1][1])) for i in range(count)]
    # ACIS cuenta una vez menos los extremos.
    knots[0] = (knots[0][0], knots[0][1] + 1)
    knots[-1] = (knots[-1][0], knots[-1][1] + 1)
    return knots, at + count * 2


def _knot_text(knots: list[tuple[float, int]]) -> tuple[str, str]:
    return (
        "(" + ",".join(str(many) for _, many in knots) + ")",
        "(" + ",".join(_num(value) for value, _ in knots) + ")",
    )


__all__ = ["Color", "StepFile", "add_solid"]
