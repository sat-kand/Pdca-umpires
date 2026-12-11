"""Makes the files the site serves from the approved brand pack (run by hand when brand/ changes).
Needs Pillow, NumPy, OpenCV and SciPy:  pip install pillow numpy opencv-python-headless scipy

brand/ holds the approved pack exactly as supplied and is never deployed. Nothing here redraws or recolours the
artwork; every image is the pack's own pixels, scaled (Lanczos, same proportions), trimmed or lifted off its
background:
  - logo-horizontal-v2   the colour logo, for white backgrounds: logo-symbol.png and wordmark.png side by side
  - logo-horizontal-dark-v2  the dark-background logo from banner-dark.png (white "Square", mint "Ump", white
                         stumps), lifted off the banner's navy; for blue backgrounds only
                         Both are laid out as in the banner, whose wordmark is larger than logo-horizontal.png's.
  - logo-stacked-v2      logo-stacked.png with its stray banner strip cleared and its margins evened
  - logo-symbol          the symbol on its own
  - the app icon         app-icon-blue.png: the rounded tile for favicons and install icons; a full-bleed square for
                         iOS (which rounds it); the artwork at 86% on the tile's blue for Android's maskable icon
  - banner-light-1200    the link-preview picture"""
import pathlib
import numpy as np, cv2
from PIL import Image
from scipy import ndimage

root = pathlib.Path(__file__).resolve().parent.parent
SRC, OUT = root / 'brand', root / 'img/brand'
OUT.mkdir(parents=True, exist_ok=True)

def load(name): return np.array(Image.open(SRC / name).convert('RGB'))

def bbox(alpha, t=30):
    ys, xs = np.where(alpha > t); return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1

def white_to_alpha(rgb, tol=40, band=4):
    """Make the white background that touches the image's edge transparent; unmix white from the soft edge."""
    near = (rgb.min(axis=2) >= 255 - tol).astype(np.uint8)
    _, lab = cv2.connectedComponents(near, connectivity=4)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    bg = np.isin(lab, list(border)) & (near == 1)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * band + 1, 2 * band + 1))
    edge = (cv2.dilate(bg.astype(np.uint8), k) > 0) & ~bg
    f = rgb.astype(np.float32); whiteness = (255 - f.min(axis=2)) / 255
    ref = cv2.erode(np.where(bg, 1.0, 1 - whiteness).astype(np.float32), k)
    a = np.where(bg, 0.0, 1.0); a = np.where(edge, np.clip(whiteness / np.maximum(1 - ref, 1e-3), 0, 1), a)
    m = edge & (a > 0.02); out = f.copy()
    out[m] = np.clip((f[m] - 255 * (1 - a[m, None])) / a[m, None], 0, 255)
    return np.dstack([out, a * 255]).astype(np.uint8)

def extend(rgba):
    """Fill every pixel outside the solid artwork with the colour of the nearest solid pixel (a full-bleed square)."""
    solid = cv2.erode((rgba[..., 3] == 255).astype(np.uint8), np.ones((15, 15), np.uint8)) > 0
    _, (iy, ix) = ndimage.distance_transform_edt(~solid, return_indices=True)
    return np.where(solid[..., None], rgba[..., :3], rgba[..., :3][iy, ix])

def save_widths(im, name, widths):
    for w in widths:
        im.resize((w, round(im.height * w / im.width)), Image.LANCZOS).save(OUT / f'{name}-{w}.png', optimize=True)

# ---- the app icon -----------------------------------------------------------------------------------------------
tile = white_to_alpha(load('app-icon-blue.png'))
x0, y0, x1, y1 = bbox(tile[..., 3], 8); s = max(x1 - x0, y1 - y0); cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
sq = np.zeros((s, s, 4), np.uint8); sx, sy = cx - s // 2, cy - s // 2
part = tile[max(sy, 0):sy + s, max(sx, 0):sx + s]
sq[max(-sy, 0):max(-sy, 0) + part.shape[0], max(-sx, 0):max(-sx, 0) + part.shape[1]] = part
rounded = Image.fromarray(sq, 'RGBA')                                     # the tile, transparent round its corners
full = Image.fromarray(extend(sq))                                       # full bleed, for iOS
big = round(s / 0.86); pad = np.zeros((big, big, 4), np.uint8); o = (big - s) // 2; pad[o:o + s, o:o + s] = sq
maskable = Image.fromarray(extend(pad))                                  # the artwork inside Android's safe circle
# New names, never reused: images are kept on phones by name (sw.js), so changed artwork needs a new one.
# The browser tab: the artwork cropped close on the tile's own blue, so the hat fills the tiny square.
lum = full_px = np.array(full).astype(np.int32)
light = ((lum.min(axis=2) > 150) | ((lum[..., 1] > 170) & (lum[..., 0] < 170))).astype(np.uint8) * 255
ax0, ay0, ax1, ay1 = bbox(light, 0); side = round(max(ax1 - ax0, ay1 - ay0) * 1.08)
cx, cy = (ax0 + ax1) // 2, (ay0 + ay1) // 2
tab_sq = np.zeros((side, side, 4), np.uint8); tx, ty = cx - side // 2, cy - side // 2
src = np.dstack([full_px.astype(np.uint8), np.full(full_px.shape[:2], 255, np.uint8)])
part = src[max(ty, 0):ty + side, max(tx, 0):tx + side]
tab_sq[max(-ty, 0):max(-ty, 0) + part.shape[0], max(-tx, 0):max(-tx, 0) + part.shape[1]] = part
tab = Image.fromarray(extend(tab_sq))
mask = Image.new('L', tab.size, 0); from PIL import ImageDraw
ImageDraw.Draw(mask).rounded_rectangle((0, 0, side - 1, side - 1), radius=round(side * .18), fill=255)
tab = tab.convert('RGBA'); tab.putalpha(mask)
for n in (16, 32, 48, 96): tab.resize((n, n), Image.LANCZOS).save(OUT / f'tab-icon-{n}.png', optimize=True)
tab.resize((256, 256), Image.LANCZOS).save(OUT / 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
full.resize((180, 180), Image.LANCZOS).save(OUT / 'app-icon-ios-180.png', optimize=True)
for n in (192, 512):
    rounded.resize((n, n), Image.LANCZOS).save(OUT / f'app-icon-{n}.png', optimize=True)
    maskable.resize((n, n), Image.LANCZOS).save(OUT / f'app-icon-maskable-{n}.png', optimize=True)

# ---- the colour logos -------------------------------------------------------------------------------------------
save_widths(Image.open(SRC / 'logo-symbol.png').convert('RGB'), 'logo-symbol', [64, 128, 256])
st = load('logo-stacked.png').copy(); H, W, _ = st.shape; paper = np.array([254, 254, 254], np.uint8)
st[:2327, 3800:] = paper                         # the strip: x 3849-4095, y 62-1623, on background only
left, right, top, bottom = 107, W - 1 - 4043, 132, H - 1 - 3101
fixed = np.empty((H + top - bottom, W + left - right, 3), np.uint8); fixed[:] = paper; fixed[:H, :W] = st
save_widths(Image.fromarray(fixed), 'logo-stacked-v2', [240, 480, 960])

# ---- the dark-background logo, from banner-dark.png ---------------------------------------------------------------
banner = np.array(Image.open(SRC / 'banner-dark.png').convert('RGB'))

def lift(box, lo=10.0, hi=55.0):
    """Lift artwork off the banner's navy: model the navy as a smooth surface, unmix each pixel against it."""
    x0, y0, x1, y1 = box; c = banner[y0:y1, x0:x1].astype(np.float32); h, w, _ = c.shape
    B = np.repeat(np.median(c, axis=1, keepdims=True), w, axis=1)
    yy, xx = np.mgrid[0:h, 0:w]; u, v = xx.ravel() / w, yy.ravel() / h
    X = np.stack([np.ones(h * w), u, v, u * u, v * v, u * v], 1)
    for _ in range(3):
        keep = (np.linalg.norm(c - B, axis=2) < 14).ravel()
        B = np.stack([(X @ np.linalg.lstsq(X[keep], c[..., k].ravel()[keep], rcond=None)[0]).reshape(h, w) for k in range(3)], 2)
    d = c - B; a = np.clip((np.linalg.norm(d, axis=2) - lo) / (hi - lo), 0, 1); a[a < 0.08] = 0
    col = np.clip(B + d / np.maximum(a[..., None], 1e-3), 0, 255)
    out = np.dstack([col, a * 255]).astype(np.uint8); out[a == 0, :3] = 0
    return out

symbol = lift((40, 170, 880, 830))
# the wordmark is only white and mint, so it is keyed by colour: the stadium photo behind "Ump" never comes with it
w = banner[360:670, 1040:2564].astype(np.float32); R, G, Bc = w[..., 0], w[..., 1], w[..., 2]
wa = np.maximum(np.clip((np.minimum(np.minimum(R, G), Bc) - 70) / 155, 0, 1),
                np.clip((G - 150) / 85, 0, 1) * np.clip((G - Bc + 20) / 40, 0, 1) * np.clip((G - R - 40) / 60, 0, 1))
navy = np.array([0, 44, 126], np.float32)
word = np.dstack([np.clip(navy + (w - navy) / np.maximum(wa[..., None], 1e-3), 0, 255), wa * 255]).astype(np.uint8)
n, lab, stats, _ = cv2.connectedComponentsWithStats((word[..., 3] > 60).astype(np.uint8), 8)
word[np.isin(lab, [i for i in range(1, n) if stats[i, cv2.CC_STAT_AREA] < 1500])] = 0
word[cv2.dilate((word[..., 3] > 230).astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))) == 0] = 0

# the banner's layout, measured from its own pixels: the wordmark's height, top and the gap, relative to the symbol
SB, WB = (40, 170), (1040, 360)                    # where the two crops above start in the banner
sb, wb = bbox(symbol[..., 3]), bbox(word[..., 3])
sym_h = sb[3] - sb[1]
WORD_H = (wb[3] - wb[1]) / sym_h
WORD_TOP = (wb[1] + WB[1] - sb[1] - SB[1]) / sym_h
GAP = 0.16                                          # the banner's divider is left out, so the wordmark comes closer

def lay_out(sym, word, mode, fill):
    """Symbol and wordmark side by side, as in the banner; each is trimmed to its own ink first."""
    S = sym.resize((round(sym.width * 600 / sym.height), 600), Image.LANCZOS)
    wh = round(WORD_H * 600); Wd = word.resize((round(word.width * wh / word.height), wh), Image.LANCZOS)
    p, g = 36, round(GAP * 600)
    out = Image.new(mode, (p + S.width + g + Wd.width + p, 600 + 2 * p), fill)
    paste = out.alpha_composite if mode == 'RGBA' else out.paste
    paste(S, (p, p)); paste(Wd, (p + S.width + g, p + round(WORD_TOP * 600)))
    return out

dark = lay_out(Image.fromarray(symbol[sb[1]:sb[3], sb[0]:sb[2]], 'RGBA'), Image.fromarray(word[wb[1]:wb[3], wb[0]:wb[2]], 'RGBA'), 'RGBA', (0, 0, 0, 0))
save_widths(dark, 'logo-horizontal-dark-v2', [200, 400, 800])

def trim_white(name):
    a = load(name); b = bbox((a.min(axis=2) < 235).astype(np.uint8) * 255, 0)
    return Image.fromarray(a[b[1]:b[3], b[0]:b[2]])
colour = lay_out(trim_white('logo-symbol.png'), trim_white('wordmark.png'), 'RGB', (255, 255, 255))
save_widths(colour, 'logo-horizontal-v2', [200, 400, 800])
print('ratios: dark', dark.width, dark.height, 'colour', colour.width, colour.height, 'word_h', round(WORD_H, 3), 'word_top', round(WORD_TOP, 3))

# ---- the link-preview picture -----------------------------------------------------------------------------------
bl = Image.open(SRC / 'banner-light.png').convert('RGB')
bl.resize((1200, round(bl.height * 1200 / bl.width)), Image.LANCZOS).save(OUT / 'banner-light-1200.jpg', quality=90, optimize=True)

print('made', sorted(f.name for f in OUT.iterdir()))
