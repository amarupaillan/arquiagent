"""La cocina en L inventada (la misma de packages/scan-contract), vista por la cámara y como 3D a lápiz."""
import math
import random

from base import AMARILLO, AVISO, CELESTE, FONDO, HONDO, LAPIZ, TINTA

P = [(0, 0), (0, 4), (3, 4), (3, 2.5), (5, 2.5), (5, 0)]  # muros A..F
CIELO = 2.7
# nombre: x0, y0, z0, x1, y1, z1
BULTOS = {
    "horno": (0, 1.55, 0, 0.8, 2.45, 1.7),
    "meson": (1.4, 0, 0, 3.8, 0.7, 0.9),
    "cocina": (0.9, 3.1, 0, 2.1, 4, 0.9),
    "campana": (0.7, 3.0, 2.0, 2.3, 4, 2.5),
}
g = lambda v: f"{v:.1f}"


def poli(pts, **a):
    a = " ".join(f'{k.replace("_", "-")}="{v}"' for k, v in a.items())
    return f'<polygon points="{" ".join(f"{g(x)},{g(y)}" for x, y in pts)}" {a}/>'


def trazo(p, q, color=LAPIZ, w=1.6, mas=""):
    return f'<line x1="{g(p[0])}" y1="{g(p[1])}" x2="{g(q[0])}" y2="{g(q[1])}" stroke="{color}" stroke-width="{w}" stroke-linecap="round" {mas}/>'


def letrero(x, y, s, color=TINTA, tam=15, peso=500, giro=0, ancla="middle"):
    vuelta = f' transform="rotate({giro} {g(x)} {g(y)})"' if giro else ""
    return f'<text x="{g(x)}" y="{g(y)}" fill="{color}" font-size="{tam}" font-weight="{peso}" text-anchor="{ancla}"{vuelta}>{s}</text>'


# ---------- lo que ve la cámara ----------
def camara(w, h, ojo, mira, f=0.62, luz=1.0):
    """Perspectiva simple: cada cara plana se recorta cerca del ojo y se pinta de lejos a cerca."""
    ad = [m - o for m, o in zip(mira, ojo)]
    n = math.hypot(*ad); ad = [v / n for v in ad]
    n = math.hypot(ad[0], ad[1]); de = (ad[1] / n, -ad[0] / n, 0)
    ar = (de[1] * ad[2] - de[2] * ad[1], de[2] * ad[0] - de[0] * ad[2], de[0] * ad[1] - de[1] * ad[0])
    K = f * max(w, h)

    def cam(p):
        d = [a - b for a, b in zip(p, ojo)]
        return tuple(sum(a * b for a, b in zip(d, e)) for e in (de, ar, ad))

    def pinta(pts, color, borde=None, bw=1):
        c = [cam(p) for p in pts]; r = []
        for a, b in zip(c, c[1:] + c[:1]):
            if a[2] > 0.08: r.append(a)
            if (a[2] > 0.08) != (b[2] > 0.08):
                k = (0.08 - a[2]) / (b[2] - a[2]); r.append(tuple(u + (v - u) * k for u, v in zip(a, b)))
        if len(r) < (3 if color != "none" else 2): return ""
        s2 = [(w / 2 + K * x / z, h / 2 - K * y / z) for x, y, z in r]
        return poli(s2, fill=color, stroke=borde or color, stroke_width=bw, stroke_linejoin="round")

    def tono(rgb): return "#" + "".join(f"{max(0, min(255, int(c * luz))):02x}" for c in rgb)

    def en_muro(a, b, s0, s1, z0, z1, d=0.0):
        L = math.dist(a, b); u = ((b[0] - a[0]) / L, (b[1] - a[1]) / L); q = (u[1] * d, -u[0] * d)
        e = lambda s, z: (a[0] + u[0] * s + q[0], a[1] + u[1] * s + q[1], z)
        return [e(s0, z0), e(s1, z0), e(s1, z1), e(s0, z1)]

    r = f'<rect width="{w}" height="{h}" fill="{tono((70, 86, 108))}"/>'
    r += pinta([(x, y, 0) for x, y in P], tono((74, 90, 112)))
    for i in range(1, 10):
        x, y = i * 0.5, i * 0.5
        r += pinta([(x, 0, 0), (x, 4 if x <= 3 else 2.5, 0)], "none", tono((92, 108, 130)))
        if y < 4: r += pinta([(0, y, 0), (5 if y <= 2.5 else 3, y, 0)], "none", tono((92, 108, 130)))
    r += pinta([(x, y, CIELO) for x, y in P], tono((176, 190, 208)))
    muros = []
    for i in range(6):
        a, b = P[i], P[(i + 1) % 6]; L = math.dist(a, b)
        n = ((b[1] - a[1]) / L, -(b[0] - a[0]) / L)
        if (ojo[0] - a[0]) * n[0] + (ojo[1] - a[1]) * n[1] <= 0: continue
        s = pinta(en_muro(a, b, 0, L, 0, CIELO), tono([(128, 145, 168), (143, 160, 183), (118, 134, 157), (138, 155, 178), (122, 139, 162), (133, 150, 173)][i]))
        k = 0.3
        while k < L:  # azulejos hasta 1,5
            s += pinta(en_muro(a, b, k, k, 0, 1.5), "none", tono((106, 123, 147)), 0.7); k += 0.3
        for z in (0.3, 0.6, 0.9, 1.2, 1.5):
            s += pinta(en_muro(a, b, 0, L, z, z), "none", tono((106, 123, 147)), 0.7 if z < 1.5 else 1.6)
        if i == 4: s += pinta(en_muro(a, b, 0.7, 1.9, 1.05, 2.05), tono((214, 228, 243)), tono((86, 104, 128)), 3) + pinta(en_muro(a, b, 1.3, 1.3, 1.05, 2.05), "none", tono((86, 104, 128)), 3)
        if i == 5: s += pinta(en_muro(a, b, 3.7, 4.6, 0, 2.05), tono((94, 111, 135)), tono((70, 86, 108)), 3) + pinta(en_muro(a, b, 4.42, 4.5, 0.98, 1.06, 0.02), tono((200, 212, 226)))
        muros.append((-math.dist(ojo[:2], ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)), s))
    r += "".join(s for _, s in sorted(muros))
    for nombre, (x0, y0, z0, x1, y1, z1) in sorted(BULTOS.items(), key=lambda kv: -math.dist(ojo, [(kv[1][i] + kv[1][i + 3]) / 2 for i in range(3)])):
        b = tono((78, 94, 117)); s = ""
        caras = [((x0, y0), (x1, y0), ojo[1] < y0, (150, 164, 184)), ((x1, y0), (x1, y1), ojo[0] > x1, (171, 185, 203)), ((x1, y1), (x0, y1), ojo[1] > y1, (188, 201, 218)), ((x0, y1), (x0, y0), ojo[0] < x0, (158, 172, 192))]
        for p, q, ve, c in caras:
            if not ve: continue
            L = math.dist(p, q); m = lambda s0, s1, a, z, p=p, q=q: en_muro(p, q, s0, s1, a, z, 0.004)
            s += pinta(m(0, L, z0, z1), tono(c), b)
            if nombre == "horno" and q[0] == p[0] == x1:
                s += pinta(m(0.08, 0.68, 0.62, 1.55), tono((58, 73, 95)), b, 2) + pinta(m(0.13, 0.13, 0.7, 1.45), "none", tono((222, 232, 243)), 3) + "".join(pinta(m(0.74, 0.84, z, z + 0.1), tono((222, 232, 243)), b) for z in (0.8, 1.0, 1.2, 1.4)) + pinta(m(0.08, 0.82, 0.1, 0.5), "none", b, 1.5)
            if nombre == "meson" and p[1] == q[1] == y1:
                s += pinta(m(0.06, L - 0.06, 0.14, 0.8), tono((96, 112, 136)), b) + pinta(m(0.06, L - 0.06, 0.34, 0.4), tono((205, 216, 230)), b)
            if nombre == "cocina" and p[1] == q[1] == y0:
                s += pinta(m(0.12, L - 0.12, 0.16, 0.62), tono((84, 100, 124)), b, 1.5) + "".join(pinta(m(k, k + 0.09, 0.72, 0.81), tono((52, 66, 88))) for k in (0.18, 0.42, 0.66, 0.9))
        if ojo[2] > z1:
            s += pinta([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], tono((206, 217, 231)), b)
            if nombre == "cocina":
                for cx in (1.2, 1.8):
                    for cy in (3.35, 3.75): s += pinta([(cx + 0.14 * math.cos(k * math.pi / 8), cy + 0.14 * math.sin(k * math.pi / 8), z1 + 0.01) for k in range(16)], tono((62, 77, 99)), b)
            if nombre == "meson": s += pinta([(1.7, 0.15, z1 + 0.002), (2.3, 0.15, z1 + 0.002), (2.3, 0.55, z1 + 0.002), (1.7, 0.55, z1 + 0.002)], tono((112, 128, 152)), b, 1.5)
        if ojo[2] < z0: s += pinta([(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)], tono((88, 104, 128)), b)
        r += s
    return r


# ---------- el 3D, a lápiz ----------
class Tresd:
    """Vista desde afuera y arriba. Los muros de adelante (E y F) quedan solo marcados en el piso."""

    def __init__(self, k, x0, y0, giro=-24, alto=33):
        self.k, self.x0, self.y0 = k, x0, y0
        self.c, self.s = math.cos(math.radians(giro)), math.sin(math.radians(giro))
        self.sa, self.ca = math.sin(math.radians(alto)), math.cos(math.radians(alto))

    def pt(self, x, y, z=0):
        u, v = x * self.c - y * self.s, x * self.s + y * self.c
        return self.x0 + u * self.k, self.y0 - (v * self.sa + z * self.ca) * self.k

    def bulto(self, n, color=LAPIZ, w=1.5, relleno=FONDO, op=1):
        x0, y0, z0, x1, y1, z1 = BULTOS[n]; q = self.pt
        caras = [[(x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1)] if self.s < 0 else [(x0, y0, z0), (x0, y1, z0), (x0, y1, z1), (x0, y0, z1)],
                 [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], [(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]]
        return "".join(poli([q(*p) for p in c], fill=relleno, fill_opacity=op, stroke=color, stroke_width=w, stroke_linejoin="round") for c in caras)

    def muro(self, i, color=LAPIZ, w=1.6):
        a, b = P[i], P[(i + 1) % 6]; q = self.pt
        s = poli([q(*a), q(*b), q(*b, CIELO), q(*a, CIELO)], fill=HONDO, fill_opacity=0.55)
        d = 0.1  # se pasan un poco en las esquinas, como en el tablero
        L = math.dist(a, b); u = ((b[0] - a[0]) / L * d, (b[1] - a[1]) / L * d)
        for z in (0, CIELO):
            s += trazo(q(a[0] - u[0], a[1] - u[1], z), q(b[0] + u[0], b[1] + u[1], z), color, w)
        return s + trazo(q(*a, -0.06), q(*a, CIELO + 0.08), color, w) + trazo(q(*b, -0.06), q(*b, CIELO + 0.08), color, w)

    def en(self, i, s, z):
        a, b = P[i], P[(i + 1) % 6]; L = math.dist(a, b)
        return self.pt(a[0] + (b[0] - a[0]) * s / L, a[1] + (b[1] - a[1]) * s / L, z)

    def frente(self, i, color=LAPIZ, w=1.6):
        """Un muro que taparía el interior: dos rayas en el piso."""
        a, b = P[i], P[(i + 1) % 6]; L = math.dist(a, b); n = (-(b[1] - a[1]) / L * 0.12, (b[0] - a[0]) / L * 0.12)
        return trazo(self.pt(*a), self.pt(*b), color, w) + trazo(self.pt(a[0] + n[0], a[1] + n[1]), self.pt(b[0] + n[0], b[1] + n[1]), color, w)

    def cota(self, p, q, d, texto, color=CELESTE, tam=16, peso=400, w=1.2, sube=6):
        """Raya con tics a 45 grados y el número encima, al sesgo del dibujo."""
        a, b = self.pt(p[0] + d[0], p[1] + d[1]), self.pt(q[0] + d[0], q[1] + d[1])
        if a[0] > b[0]: a, b = b, a
        r = trazo(a, b, color, w) + "".join(trazo((x - 4.5, y + 4.5), (x + 4.5, y - 4.5), color, 1.8) for x, y in (a, b))
        ang = math.degrees(math.atan2(b[1] - a[1], b[0] - a[0])); L = math.dist(a, b)
        nx, ny = -(b[1] - a[1]) / L, (b[0] - a[0]) / L
        return r + letrero((a[0] + b[0]) / 2 + nx * sube, (a[1] + b[1]) / 2 + ny * sube, texto, color, tam, peso, round(ang, 1))

    def todo(self, marcas=None, bultos=True, frente=None):
        """`marcas`: {bulto: color}. `frente`: color del muro F."""
        marcas = marcas or {}
        s = poli([self.pt(*p) for p in P], fill=HONDO, fill_opacity=0.35)
        for i in (0, 1, 3): s += self.muro(i)
        a, b = P[2], P[3]
        if bultos:
            for n in ("cocina", "campana", "horno"): s += self.pieza(n, marcas.get(n))
        for z in (0, CIELO): s += trazo(self.pt(*a, z), self.pt(*b, z), LAPIZ, 1.6)
        if bultos: s += self.pieza("meson", marcas.get("meson"))
        s += self.frente(4) + self.frente(5, frente or LAPIZ, 4 if frente else 1.6)
        v0, v1 = self.pt(5 - 3.7, 0), self.pt(5 - 4.6, 0)
        o = self.pt(1.3, 0.9)
        return s + trazo(v0, v1, FONDO, 5) + trazo(v0, o, LAPIZ, 1.6) + f'<path d="M{g(o[0])} {g(o[1])}Q{g(self.pt(0.45, 0.85)[0])} {g(self.pt(0.45, 0.85)[1])} {g(v1[0])} {g(v1[1])}" fill="none" stroke="{LAPIZ}" stroke-width="1.2"/>'

    def pieza(self, n, color=None):
        if not color: return self.bulto(n)
        return self.bulto(n, color, 2.6)

    def puntos(self, cuantos=900, hasta=1.0):
        """La nube de puntos mientras se arma: densa a la izquierda, todavía vacía a la derecha."""
        rnd = random.Random(7); s = ""
        for _ in range(cuantos):
            i = rnd.choice((0, 0, 1, 1, 3)); a, b = P[i], P[(i + 1) % 6]; L = math.dist(a, b)
            x, y = self.en(i, rnd.random() * L, rnd.random() * CIELO)
            if rnd.random() < 0.35:
                n = rnd.choice(list(BULTOS)); q = BULTOS[n]; x, y = self.pt(*(rnd.uniform(q[k], q[k + 3]) for k in range(3)))
            if (x - self.x0) / (5 * self.k) > hasta * rnd.uniform(0.75, 1.1): continue
            s += f'<circle cx="{g(x)}" cy="{g(y)}" r="{rnd.choice((0.9, 1.2, 1.5))}" fill="{CELESTE}"/>'
        return s
