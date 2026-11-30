// Which environment a Cloudflare Pages build is for. APP_ENV (production, staging or dev) wins when set;
// otherwise the branch decides: main is production, staging is staging, anything else is dev.
// Outside Cloudflare (your own computer, the demo) it is '' and nothing is labelled.
export function appEnv(env = process.env) {
  const set = (env.APP_ENV || '').trim().toLowerCase();
  if (['production', 'staging', 'dev'].includes(set)) return set;
  const branch = (env.CF_PAGES_BRANCH || '').trim();
  if (!branch) return '';
  if (['main', 'master', 'production'].includes(branch)) return 'production';
  if (branch === 'staging') return 'staging';
  return 'dev';
}

// What an installed app and the browser tab look like in each environment.
export const ENV_LOOK = {
  staging: { label: 'Staging', name: 'Third Umpire (Staging)', short: 'Third Ump Stage', color: '#b4500f' },
  dev: { label: 'Dev', name: 'Third Umpire (Dev)', short: 'Third Ump Dev', color: '#5b2a9e' },
};
