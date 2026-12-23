"""Fotos en `../pantallas/` y control de toques, desbordes, textos montados, contraste y enlaces. `python ver.py [nombre…]` con el Python de levanta-prueba/.venv."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

from base import FOTOS, SALIDA

CONTROL = """() => {
  const r = [], rueda = (e) => { for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p; return null }
  const dialogo = document.querySelector('#pantalla [role=dialog]')
  const tapado = (e) => dialogo && !dialogo.contains(e)
  for (const e of document.querySelectorAll('#pantalla *')) {
    if (e.closest('svg') || tapado(e)) continue
    const b = e.getBoundingClientRect(), t = (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 26), cs = getComputedStyle(e)
    if (b.width && (b.right > 391 || b.left < -1 || (b.bottom > 845 && !rueda(e)))) r.push(['fuera', e.tagName, t, Math.round(b.left), Math.round(b.right), Math.round(b.bottom)])
    if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && cs.display !== 'inline' && e.tagName !== 'INPUT' && cs.textOverflow !== 'ellipsis') r.push(['desborda a lo ancho', e.tagName, t, e.scrollWidth, e.clientWidth])
    if (e.scrollHeight > e.clientHeight + 2 && e.clientHeight && cs.display !== 'inline' && !/auto|scroll/.test(cs.overflowY) && e.tagName !== 'INPUT' && !/SPAN|P|H1|H2/.test(e.tagName)) r.push(['desborda a lo alto', e.tagName, t, e.scrollHeight, e.clientHeight])
    if ((e.tagName === 'A' || e.tagName === 'BUTTON') && cs.position !== 'absolute' && (b.width < 44 || b.height < 44)) r.push(['chico', e.tagName, t, Math.round(b.width), Math.round(b.height)])
    if (e.tagName === 'BUTTON' || e.tagName === 'A') for (const o of document.querySelectorAll('#pantalla a, #pantalla button')) if (o !== e && !tapado(o) && !e.contains(o) && !o.contains(e) && rueda(e) === rueda(o) && getComputedStyle(o).position !== 'absolute') {
      const q = o.getBoundingClientRect(), x = Math.min(b.right, q.right) - Math.max(b.left, q.left), y = Math.min(b.bottom, q.bottom) - Math.max(b.top, q.top)
      if (x > 1 && y > 1 && e.compareDocumentPosition(o) & 4) r.push(['botones encimados', t, o.textContent.trim().slice(0, 20), Math.round(x), Math.round(y)])
    }
  }
  const textos = [...document.querySelectorAll('#pantalla svg text, #pantalla h1, #pantalla h2, #pantalla p, #pantalla span, #pantalla a, #pantalla button, #pantalla div')].filter((e) => !tapado(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || e.tagName === 'text' && !tapado(e)).map((e) => { const g = document.createRange(); g.selectNodeContents(e); const s = e.closest('svg'), m = s && rueda(s); return [e, getComputedStyle(e).textOverflow === 'ellipsis' ? e.getBoundingClientRect() : g.getBoundingClientRect(), rueda(e) ?? m] })
  for (let i = 0; i < textos.length; i++) for (let j = i + 1; j < textos.length; j++) {
    const [a, p, ra] = textos[i], [b, q, rb] = textos[j]
    if (a.contains(b) || b.contains(a) || ra !== rb) continue
    const x = Math.min(p.right, q.right) - Math.max(p.left, q.left), y = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top)
    if (x > 3 && y > 8) r.push(['se montan', a.textContent.trim().slice(0, 20), b.textContent.trim().slice(0, 20), Math.round(x), Math.round(y)])
  }
  // contraste de cada texto contra el fondo plano que tiene detrás
  const num = (c) => (c.match(/[\\d.]+/g) || []).map(Number), lum = ([a, b, c]) => { const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * f(a) + 0.7152 * f(b) + 0.0722 * f(c) }
  for (const [e] of textos) {
    const svg = e.tagName === 'text' || e.tagName === 'tspan', color = num(svg ? getComputedStyle(e).fill : getComputedStyle(e).color)
    let p = svg ? e.closest('svg') : e, fondo = null
    while (p && !fondo) { const c = num(getComputedStyle(p).backgroundColor); if (c.length === 3 || c[3] > 0.99) fondo = c; p = p.parentElement }
    const [a, b] = [lum(color), lum(fondo ?? [15, 61, 115])].sort((m, n) => n - m), c = (a + 0.05) / (b + 0.05), tam = parseFloat(getComputedStyle(e).fontSize)
    if (c < (tam >= 24 ? 3 : 4.5)) r.push(['contraste', e.textContent.trim().slice(0, 20), c.toFixed(1), tam])
  }
  for (const a of document.querySelectorAll('#pantalla a[href]')) r.push(['enlace', a.getAttribute('href')])
  const h = document.querySelectorAll('#pantalla h1').length
  if (h > 2) r.push(['títulos', h])
  return r
}"""

if __name__ == "__main__":
    hay = {x.stem for x in SALIDA.glob("*.html")}
    if not sys.argv[1:]:
        for x in FOTOS.glob("*.png"):
            if x.stem not in hay: x.unlink()
    with sync_playwright() as p:
        n = p.webkit.launch()
        g = n.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        for a in sorted(sys.argv[1:] or hay):
            g.goto((SALIDA / f"{a}.html").as_uri(), wait_until="load")
            g.evaluate("document.fonts.ready")
            if not g.evaluate("document.fonts.check('20px Jost')"): print(a, "sin la letra Jost")
            for m in g.evaluate(CONTROL):
                if m[0] == "enlace":
                    if m[1] != '#' and m[1][:-5] not in hay: print(a, m)
                else: print(a, m)
            g.locator("#pantalla").screenshot(path=str(FOTOS / f"{a}.png"))
        n.close()
