// Cloudflare Pages build: point config.js at this environment's Supabase project, then copy the site into dist/.
import { execFileSync } from 'node:child_process';
import { cpSync, rmSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { appEnv, ENV_LOOK } from './app-env.mjs';

execFileSync('node', ['scripts/write-config.mjs'], { stdio: 'inherit' });
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
for (const p of ['index.html', '_headers', 'manifest.webmanifest', 'css', 'js', 'img', 'fonts']) cpSync(p, `dist/${p}`, { recursive: true });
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
  m.icons = [
    { src: `/img/env/icon-192-${env}.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: `/img/env/app-512-${env}.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: `/img/env/maskable-512-${env}.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    { src: `/img/env/favicon-${env}.svg`, sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
  ];
  writeFileSync('dist/manifest.webmanifest', JSON.stringify(m, null, 2));
  writeFileSync('dist/index.html', readFileSync('index.html', 'utf8')
    .replace('<title>Third Umpire</title>', `<title>${look.name}</title>`)
    .replace('href="/img/favicon.svg"', `href="/img/env/favicon-${env}.svg"`)
    .replace('href="/img/icon-180.png"', `href="/img/env/icon-180-${env}.png"`)
    .replace('content="Third Umpire">', `content="${look.short}">`));
}
console.log(`build: site copied to dist/ (environment: ${env || 'not set'})`);
