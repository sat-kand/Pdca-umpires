// ---------------------------------------------------------------------------
// App configuration
// ---------------------------------------------------------------------------
// While `supabase.url` is empty the app runs in DEMO MODE: everything is
// stored in this browser only (localStorage), so you can click through it
// without any setup. To go live, put your Supabase project's URL and public
// (publishable) key below. See README.md for the full setup.

export const CONFIG = {
  appName: 'Third Umpire',

  // Which environment this is: 'production', 'staging' or 'dev', set by the build from the branch (scripts/app-env.mjs).
  // Staging and dev are labelled in the header, the tab and the installed app's name and icon. '' = not labelled.
  env: '',

  // Supabase (the live back-end). Both values are public by design: the database is protected by
  // row-level security, not by hiding these. Leave blank for demo mode. Each environment
  // (dev, staging, prod) uses its own project.
  supabase: { url: 'https://vziphltqtkuzlpltudqy.supabase.co', anonKey: 'sb_publishable_IxGIQNMptZZFoZNwCcv8dw_pX-L4k9C' },

  // Google's web client ID (public by design; the same one Supabase's Google sign-in uses). With it, the installed Android app
  // shows Google's own button inside the page instead of sending the whole window to Google (js/google-signin.js).
  // The site's address must be listed under "Authorized JavaScript origins" for this client in Google Cloud.
  googleClientId: '831802390845-a5jff0rfg5r93qf719gbqeeesrbske2i.apps.googleusercontent.com',

  // Staging only: shows a password sign-in for the automated test accounts (addresses ending @thirdumpire.test).
  // Switched on by the build with PASSWORD_LOGIN=1 (see README, "Staging tests"). Never on in production.
  passwordLogin: false,
};

export const SUPABASE_SDK = 'https://esm.sh/@supabase/supabase-js@2.45.4';

// The association the demo starts with (demo mode only; live associations are created in the app).
export const DEMO_ORG = {
  id: 'pdca',
  name: 'Parramatta District Cricket Association',
  playhqOrgId: '00000000-0000-4000-8000-000000000001',        // a made-up id: the demo never calls PlayHQ
  juniorsUmpired: true,          // the sample association umpires its junior grades; a new association starts with juniors needing none
  plan: 'trial',
  flags: { player_umpire: true },                              // features the platform owner switches on per association
  notifyEmail: 'admin@demo.test',
  playerUmpire: { description: 'Pick any Senior round, grade or fixture you want to umpire.' },
  membership: { renewalDay: '06-30', types: [{ name: 'Ordinary member', fee: 60 }, { name: 'Junior member', fee: 25 }, { name: 'Life member', fee: 0 }] },
};
