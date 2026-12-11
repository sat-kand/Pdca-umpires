// Cloudflare Pages build: point config.js at this environment's Supabase project, then copy the site into dist/.
import { execFileSync } from 'node:child_process';
import { cpSync, rmSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';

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
console.log('build: site copied to dist/');
