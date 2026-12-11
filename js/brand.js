// The Square Ump logo, from the approved brand pack (brand/, served from img/brand/; see brand/README.md).
// The artwork is used as supplied: never redrawn, recoloured or stretched. Each variant is drawn at a given
// width or height and keeps its own proportions; the browser picks the sharpest copy for the screen.
//
//   logo('horizontal-dark', { height: 48 })  on blue or the photo: the top bar, the phone sign-in screen
//   logo('horizontal', { width: 240 })        on white: the desktop sign-in card
//   logo('stacked', { width: 200 })           on white, where there is room for it
//   logo('icon', { height: 44 })              compact places: the symbol on its own
// horizontal-dark is for dark backgrounds only: like the banner it comes from, part of its hat brim is see-through.

import { h } from './ui.js';
import { CONFIG } from './config.js';

export const BRAND = { blue: '#1638A8', mint: '#3EE6B0' };

const BASE = '/img/brand/';
// Each variant: its file name, the widths made by scripts/make-brand-assets.py, and its true width ÷ height.
const VARIANTS = {
  horizontal: { file: 'logo-horizontal-v2', widths: [200, 400, 800], ratio: 2416 / 672 },
  'horizontal-dark': { file: 'logo-horizontal-dark-v2', widths: [200, 400, 800], ratio: 2426 / 672 },
  stacked: { file: 'logo-stacked-v2', widths: [240, 480, 960], ratio: 4151 / 3234 },
  icon: { file: 'logo-symbol', widths: [64, 128, 256], ratio: 2048 / 1656 },
};

export const logoSrc = (variant, w) => `${BASE}${VARIANTS[variant].file}-${w}.png`;

export function logo(variant = 'horizontal', { width, height, alt = CONFIG.appName, class: cls = '', eager = false } = {}) {
  const v = VARIANTS[variant] || VARIANTS.horizontal;
  const w = Math.round(width || height * v.ratio), ht = Math.round(height || width / v.ratio);
  return h('img', {
    class: `logo logo-${variant} ${cls}`.trim(), alt,
    src: logoSrc(variant, v.widths.find(x => x >= w * 2) || v.widths.at(-1)),
    srcset: v.widths.map(x => `${logoSrc(variant, x)} ${x}w`).join(', '), sizes: `${w}px`,
    width: w, height: ht, decoding: 'async', loading: eager ? 'eager' : null, draggable: 'false',
  });
}
