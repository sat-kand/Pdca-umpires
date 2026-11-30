"""Makes the staging and dev app icons (run by hand when the logo changes; needs Playwright and Chrome).
Production keeps the green icon. Staging is orange and dev purple, each with its name on a band, so an
installed test app can never be mistaken for the real one on a home screen or in the browser tab."""
import re, pathlib
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parent.parent
fav = (root / 'img/favicon.svg').read_text()
art = fav[fav.index('<g '):fav.rindex('</g>') + 4]
ENVS = {'staging': ('#b4500f', 'STAGING'), 'dev': ('#5b2a9e', 'DEV')}

def svg(bg, label, rx=13, scale=0.8, band=True):
    a = art.replace('scale(1.3)', f'scale({1.3 * scale:.3f})').replace('translate(32 32.5)', 'translate(32 25.5)' if band else 'translate(32 32.5)').replace('fill="#0d4a2b"', f'fill="{bg}"').replace('fill="#062a17"', 'fill="#00000055"')
    b = (f'<rect x="0" y="47" width="64" height="17" fill="#ffffff"/><text x="32" y="59.5" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" '
         f'font-weight="700" font-size="{9.5 if len(label) > 4 else 11}" letter-spacing=".6" fill="{bg}">{label}</text>') if band else ''
    clip = f'<clipPath id="c"><rect width="64" height="64" rx="{rx}"/></clipPath>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs>{clip}</defs><g clip-path="url(#c)"><rect width="64" height="64" fill="{bg}"/>{a}{b}</g></svg>'

def mask(bg, label):   # maskable: full bleed, everything inside the middle 80%
    inner = svg(bg, label, rx=0)
    body = inner[inner.index('<g clip'):inner.rindex('</svg>')]
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><clipPath id="c"><rect width="64" height="64"/></clipPath></defs><rect width="64" height="64" fill="{bg}"/><g transform="translate(6.4 6.4) scale(.8)">{body}</g></svg>'

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    for env, (bg, label) in ENVS.items():
        (root / f'img/env/favicon-{env}.svg').write_text(svg(bg, label, scale=1.0, band=False))
        files = {'icon-192': (svg(bg, label), 192), 'app-512': (svg(bg, label), 512), 'icon-180': (svg(bg, label, rx=0), 180), 'maskable-512': (mask(bg, label), 512)}
        for name, (s, size) in files.items():
            pg = b.new_page(viewport={'width': size, 'height': size})
            pg.set_content(f'<body style="margin:0">{s.replace("<svg ", f"<svg width={size} height={size} ", 1)}</body>')
            pg.screenshot(path=str(root / f'img/env/{name}-{env}.png'), omit_background=True); pg.close()
    b.close()
print('made', sorted(x.name for x in (root / 'img/env').iterdir()))
