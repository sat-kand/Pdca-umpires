"""Makes the web copies of the approved Square Ump artwork (run by hand when brand/ changes; needs Pillow).

brand/ holds the approved brand pack exactly as supplied and is never deployed. This copies the files the site
serves into img/brand/: the icons as they are, and the large logos and banner scaled down (Lanczos, same
proportions, never recoloured or cropped) so a 30-pixel header logo doesn't download a 4096-pixel file.
It also makes the staging and dev icons in img/env/<env>/: the approved icon with a coloured name band under it,
so an installed test copy can never be mistaken for the real app. Production uses the approved icons untouched."""
import pathlib, shutil
from PIL import Image, ImageDraw, ImageFont

root = pathlib.Path(__file__).resolve().parent.parent
src, out = root / 'brand', root / 'img/brand'
out.mkdir(parents=True, exist_ok=True)

# Icons, used as supplied.
for name in ['favicon.ico', 'favicon-16.png', 'favicon-32.png', 'favicon-48.png', 'favicon-96.png', 'apple-touch-icon.png',
             'icon-192.png', 'icon-512.png', 'maskable-192.png', 'maskable-512.png']:
    shutil.copyfile(src / name, out / name)

# Logos at the widths the pages ask for (1x, 2x, 3x screens), and the banner for link previews.
SIZES = {'logo-horizontal': [200, 400, 800], 'logo-stacked': [240, 480, 960], 'logo-symbol': [64, 128, 256]}
for name, widths in SIZES.items():
    im = Image.open(src / f'{name}.png').convert('RGB')
    for w in widths:
        im.resize((w, round(im.height * w / im.width)), Image.LANCZOS).save(out / f'{name}-{w}.png', optimize=True)
banner = Image.open(src / 'banner-light.png').convert('RGB')
banner.resize((1200, round(banner.height * 1200 / banner.width)), Image.LANCZOS).save(out / 'banner-light-1200.jpg', quality=90, optimize=True)

# Staging and dev icons.
ENVS = {'staging': ('#b4500f', 'STAGING'), 'dev': ('#5b2a9e', 'DEV')}
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'

def banded(icon, size, colour, label):
    """The approved icon, scaled down whole, above a band with the copy's name."""
    band = round(size * .24)
    c = Image.new('RGB', (size, size), 'white')
    art = icon.resize((size - band, size - band), Image.LANCZOS)
    c.paste(art, ((size - art.width) // 2, 0))
    d = ImageDraw.Draw(c); d.rectangle([0, size - band, size, size], fill=colour)
    if size >= 64:
        f = ImageFont.truetype(FONT, round(band * (.5 if len(label) > 4 else .6)))
        d.text((size / 2, size - band / 2), label, font=f, fill='white', anchor='mm')
    return c

for env, (colour, label) in ENVS.items():
    d = root / 'img/env' / env; d.mkdir(parents=True, exist_ok=True)
    icon = Image.open(src / 'icon-512.png').convert('RGB')
    for name, size in [('icon-192.png', 192), ('icon-512.png', 512), ('apple-touch-icon.png', 180), ('favicon-32.png', 32)]:
        banded(icon, size, colour, label).save(d / name, optimize=True)
    for size in [192, 512]:                     # maskable: everything inside the middle 80%, white to the edges
        m = Image.new('RGB', (size, size), 'white'); inner = round(size * .8)
        m.paste(banded(icon, inner, colour, label), ((size - inner) // 2,) * 2)
        m.save(d / f'maskable-{size}.png', optimize=True)

print('made', sorted(p.name for p in out.iterdir()))
