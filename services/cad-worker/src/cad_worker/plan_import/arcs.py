"""Reconoce arcos y círculos que el CAD exportó como Bézier o como muchos tramos rectos cortos."""

from __future__ import annotations

import math

from cad_worker.plan_import.model import Arc, Circle, Point

MIN_POINTS = 5  # una poligonal con menos puntos puede ser cualquier cosa
MAX_TURN_DEG = 35.0
FIT_TOL = 0.012  # desvío máximo del radio, en proporción
FULL_CIRCLE_DEG = 350.0
MAX_STEP_DEG = 50.0  # un rectángulo también cabe en un círculo, pero sus lados abarcan más


def circle_through(a: Point, b: Point, c: Point) -> tuple[Point, float] | None:
    ax, ay = a[0] - c[0], a[1] - c[1]
    bx, by = b[0] - c[0], b[1] - c[1]
    d = 2 * (ax * by - ay * bx)
    scale = max(abs(ax), abs(ay), abs(bx), abs(by))
    if scale == 0 or abs(d) < 1e-9 * scale * scale:
        return None
    a2, b2 = ax * ax + ay * ay, bx * bx + by * by
    x, y = (by * a2 - ay * b2) / d, (ax * b2 - bx * a2) / d
    return (x + c[0], y + c[1]), math.hypot(x, y)


def fit(points: list[Point], layer: str = "", block: int = -1) -> Arc | Circle | None:
    """Arco o círculo que pasa por todos los puntos (en orden), o None."""
    if len(points) < 3:
        return None
    closed = math.dist(points[0], points[-1]) <= 1e-3 * _spread(points)
    third = len(points) // 3
    picks = (
        (points[0], points[third], points[2 * third])
        if closed
        else (points[0], points[len(points) // 2], points[-1])
    )
    found = circle_through(*picks)
    if found is None:
        return None
    center, radius = found
    if any(abs(math.dist(p, center) - radius) > FIT_TOL * radius for p in points):
        return None
    sweep = 0.0
    last = math.atan2(points[0][1] - center[1], points[0][0] - center[0])
    for p in points[1:]:
        now = math.atan2(p[1] - center[1], p[0] - center[0])
        step = (now - last + math.pi) % (2 * math.pi) - math.pi
        if abs(math.degrees(step)) > MAX_STEP_DEG:
            return None
        sweep += step
        last = now
    if abs(math.degrees(sweep)) >= FULL_CIRCLE_DEG:
        return Circle(center, radius, layer, block)
    middle = math.atan2(points[0][1] - center[1], points[0][0] - center[0]) + sweep / 2
    mid = (center[0] + radius * math.cos(middle), center[1] + radius * math.sin(middle))
    return Arc(center, radius, points[0], mid, points[-1], layer, block)


def _spread(points: list[Point]) -> float:
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    return max(max(xs) - min(xs), max(ys) - min(ys))


def split_curves(points: list[Point]) -> tuple[list[list[Point]], list[list[Point]]]:
    """Separa una poligonal en (tramos rectos, tramos curvos): en un tramo curvo la línea dobla
    siempre hacia el mismo lado, de a poco y con pasos parecidos."""
    n = len(points)
    if n < MIN_POINTS:
        return [points], []
    steps = [math.dist(points[i], points[i + 1]) for i in range(n - 1)]
    turns = [_turn(points[i - 1], points[i], points[i + 1]) for i in range(1, n - 1)]
    straight: list[list[Point]] = []
    curved: list[list[Point]] = []
    start = 0  # primer punto aún sin repartir
    i = 0  # tramo donde parte el candidato
    while i < n - 2:
        j = i
        while (
            j < n - 2
            and 0.4 < abs(turns[j]) <= MAX_TURN_DEG
            and turns[j] * turns[i] > 0
            and 0.4 <= steps[j + 1] / max(steps[j], 1e-12) <= 2.5
        ):
            j += 1
        if j - i + 2 >= MIN_POINTS and fit(points[i : j + 2]) is not None:
            if i > start:
                straight.append(points[start : i + 1])
            curved.append(points[i : j + 2])
            start = j + 1
            i = j + 1
        else:
            i = max(j, i + 1)
    if start < n - 1:
        straight.append(points[start:])
    return straight, curved


def _turn(a: Point, b: Point, c: Point) -> float:
    ux, uy, vx, vy = b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]
    return math.degrees(math.atan2(ux * vy - uy * vx, ux * vx + uy * vy))
