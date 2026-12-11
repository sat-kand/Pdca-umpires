// Cloudflare Pages build: point config.js at this environment's Supabase project, then copy the site into dist/.
import { execFileSync } from 'node:child_process';
import { cpSync, rmSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { appEnv, ENV_LOOK } from './app-env.mjs';

execFileSync('node', ['scripts/write-config.mjs'], { stdio: 'inherit' });
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
for (const p of ['index.html', '_headers', 'manifest.webmanifest', 'css', 'js', 'img', 'fonts']) cpSync(p, `dist/${p}`, { recursive: true });
// Browsers also ask for /favicon.ico on their own, so the approved one is at the top of the site too.
cpSync('img/brand/favicon.ico', 'dist/favicon.ico');
// Which commit this deployment is, so the post-deploy tests know when the new version is live.
writeFileSync('dist/version.json', JSON.stringify({ sha: process.env.CF_PAGES_COMMIT_SHA || '', builtAt: new Date().toISOString() }));
// The service worker carries this build's id, so each deployment replaces the copy saved on phones.
const build = (process.env.CF_PAGES_COMMIT_SHA || String(Date.now())).slice(0, 12);
// Every code file is saved with the build (a mix of old and new files would break the app), so the list comes from what was copied.
const files = readdirSync('dist/js').filter(f => f.endsWith('.js')).map(f => `/js/${f}`);
writeFileSync('dist/sw.js', readFileSync('sw.js', 'utf8').replace('__BUILD__', build).replace('...__FILES__', files.map(f => JSON.stringify(f)).join(', ')));
// Staging and dev install as their own differently named, differently coloured app, so they are never mistaken for the real one.
const env = appEnv(), look = ENV_LOOK[env];
if (look) {
  const m = JSON.parse(readFileSync('manifest.webmanifest', 'utf8'));
  Object.assign(m, { name: look.name, short_name: look.short });      // the bar colour stays the app's own green: the icon and header label say which copy it is
  // The icons of this copy: the approved ones with the copy's name on a band (made by scripts/make-brand-assets.py).
  m.icons = m.icons.map(i => ({ ...i, src: i.src.replace('/img/brand/', `/img/env/${env}/`) }));
  writeFileSync('dist/manifest.webmanifest', JSON.stringify(m, null, 2));
  const html = readFileSync('index.html', 'utf8');
  const icons = `<link rel="icon" href="/img/env/${env}/favicon-32.png" type="image/png" sizes="32x32">\n  <link rel="apple-touch-icon" href="/img/env/${env}/apple-touch-icon.png" sizes="180x180">`;
  writeFileSync('dist/index.html', html
    .replace(/<!-- icons:[^]*?<!-- \/icons -->/, icons)
    .replace('https://squareump.com.au/', `${env === 'staging' ? 'https://staging.squareump.com.au' : process.env.CF_PAGES_URL || ''}/`)
    .replace('<title>Square Ump</title>', `<title>${look.name}</title>`)
    .replace('name="apple-mobile-web-app-title" content="Square Ump">', `name="apple-mobile-web-app-title" content="${look.short}">`));
}
console.log(`build: site copied to dist/ (environment: ${env || 'not set'})`);
