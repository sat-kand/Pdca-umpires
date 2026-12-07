// Admin permissions. An admin with no list (perms null) is a Full Admin; otherwise they may do only what is ticked.
// Settings and adding or changing admins are Full Admin only. The database checks the same rules
// (supabase/migrations/0013_officer_perms.sql), so hiding a page here is for clarity, not the only lock.

export const PERMS = [
  { key: 'allocate', label: 'Allocate', hint: 'Allocate umpires, handle pull-outs, Past Allocations' },
  { key: 'publish', label: 'Publish', hint: 'Send rounds and changes to umpires' },
  { key: 'availability', label: 'Availabilities', hint: 'See answers, add dates and groups' },
  { key: 'members', label: 'Members', hint: 'Add, approve, edit, remove' },
  { key: 'reports', label: 'Match Reports', hint: 'Read reports, set questions' },
];
export const PERM_KEYS = PERMS.map(p => p.key);

// perms: null = Full Admin; an array = only those. Publish only counts together with Allocate.
export function permsAllow(perms, p) {
  if (perms === null || perms === undefined) return true;
  if (p === 'full') return false;
  if (p === 'publish') return perms.includes('publish') && perms.includes('allocate');
  return perms.includes(p);
}
export const can = (S, p) => !!(S && S.isAdmin) && permsAllow(S.perms, p);
export const isFullAdmin = S => !!(S && S.isAdmin) && (S.perms === null || S.perms === undefined);

// Which permission a page of the officer's side needs ('' = any admin).
export function pathPerm(path) {
  if (/^\/(allocate|past)$|^\/round\//.test(path)) return 'allocate';
  if (/^\/availability$/.test(path)) return 'availability';
  if (/^\/reports$/.test(path)) return 'reports';
  if (/^\/settings\/match-reports(\/|$)/.test(path)) return 'reports';
  if (/^\/member\//.test(path)) return 'member';                  // a member's profile: also for Allocate and Availabilities (read-only)
  if (/^\/members$/.test(path)) return 'members';
  if (/^\/settings(\/|$)/.test(path)) return 'full';
  return '';
}
export const canOpen = (S, path) => {
  const p = pathPerm(path);
  if (p === 'member') return can(S, 'members') || can(S, 'allocate') || can(S, 'availability');
  return !p || can(S, p);
};

// The first officer page this admin may open: where they land.
export function adminHome(S) {
  return ['/allocate', '/availability', '/members', '/reports'].find(p => canOpen(S, p)) || '/appointments';
}

// What an admin can do, in a few words: tags on the Admins list.
export function permLabels(perms) {
  if (perms === null || perms === undefined) return ['Full Admin'];
  return PERMS.filter(p => perms.includes(p.key) && (p.key !== 'publish' || perms.includes('allocate'))).map(p => p.label);
}
