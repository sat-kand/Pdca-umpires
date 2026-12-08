// Make Playwright's HTML report open as ONE file, so GitHub Actions can serve it straight from the run (no zip to download).
// Playwright keeps screenshots as separate files under data/; this puts each picture into the page itself and points the
// report at it. Traces and videos stay in the zipped full report (they are too big, and the trace viewer needs its own files).
//   node scripts/single-file-report.mjs <report folder> <output file>
import fs from 'node:fs';
import path from 'node:path';

const [dir = 'playwright-report', out = 'playwright-report.html'] = process.argv.slice(2);
const index = path.join(dir, 'index.html');
if (!fs.existsSync(index)) { console.error(`No report at ${index}`); process.exit(1); }

const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
const images = {};
const dataDir = path.join(dir, 'data');
for (const name of fs.existsSync(dataDir) ? fs.readdirSync(dataDir) : []) {
  const type = TYPES[path.extname(name).slice(1).toLowerCase()];
  if (type) images[`data/${name}`] = `data:${type};base64,${fs.readFileSync(path.join(dataDir, name)).toString('base64')}`;
}

// Wherever the report shows or links a picture (img src, link href), swap the file path for the picture itself.
const script = `<script>(() => {
  const IMG = ${JSON.stringify(images)};
  const find = v => { const i = v ? v.lastIndexOf('data/') : -1; return i >= 0 ? IMG[v.slice(i).split(/[?#]/)[0]] : undefined; };   // relative or made absolute
  const fix = el => { for (const a of ['src', 'href']) { const pic = el.getAttribute && find(el.getAttribute(a)); if (pic) el.setAttribute(a, pic); } };
  const sweep = root => { fix(root); root.querySelectorAll && root.querySelectorAll('img[src], a[href]').forEach(fix); };
  new MutationObserver(list => { for (const m of list) { if (m.type === 'attributes') fix(m.target); else m.addedNodes.forEach(n => n.nodeType === 1 && sweep(n)); } })
    .observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'href'] });
  sweep(document);
})();</script>`;

const html = fs.readFileSync(index, 'utf8');
fs.writeFileSync(out, html.includes('</head>') ? html.replace('</head>', script + '</head>') : script + html);
console.log(`${out}: ${Object.keys(images).length} picture(s) inside, ${(fs.statSync(out).size / 1e6).toFixed(1)} MB`);
