// Saving over someone else's change.
// A screen was drawn from `base` (what the database said then). The person changed it into `mine`. Before saving, the
// latest copy (`latest`) is read. Every field is compared on its own: a field only I changed keeps my value, a field
// only they changed keeps theirs, and a field we both changed to different values is a conflict to ask about.
// Fields are compared to the leaf: availability day by day, an allocation slot by slot.

const IGNORE = new Set(['updatedAt', 'importedAt', 'changedAt', 'updated_at']);
const plain = v => v && typeof v === 'object';

export function flatten(v, path = '', out = {}) {
  if (Array.isArray(v)) { v.forEach((x, i) => flatten(x, path + '/' + i, out)); if (!v.length && path) out[path] = '[]'; return out; }
  if (plain(v)) {
    const keys = Object.keys(v).filter(k => !(path === '' && IGNORE.has(k)));
    for (const k of keys) flatten(v[k], path + '/' + k.replace(/~/g, '~0').replace(/\//g, '~1'), out);
    if (!keys.length && path) out[path] = '{}';
    return out;
  }
  if (v !== undefined && path) out[path] = JSON.stringify(v);
  return out;
}

const segs = p => p.split('/').slice(1).map(s => s.replace(/~1/g, '/').replace(/~0/g, '~'));
function setPath(obj, path, leaf, template) {
  const s = segs(path);
  let o = obj, t = template;
  for (let i = 0; i < s.length - 1; i++) {
    const k = s[i];
    t = t && plain(t) ? t[k] : undefined;
    if (!plain(o[k])) o[k] = Array.isArray(t) ? [] : {};
    o = o[k];
  }
  const last = s[s.length - 1];
  if (leaf === undefined) { if (Array.isArray(o)) o[last] = null; else delete o[last]; }
  else o[last] = leaf === '[]' ? [] : leaf === '{}' ? {} : JSON.parse(leaf);
}

// { merged, conflicts: [{ path, mine, theirs }], theirs: [paths they changed] }
export function merge3(base, mine, latest) {
  const B = flatten(base || {}), M = flatten(mine || {}), L = flatten(latest || {});
  const all = new Set([...Object.keys(B), ...Object.keys(M), ...Object.keys(L)]);
  const mineChanged = [...all].filter(p => M[p] !== B[p]);
  const theirChanged = [...all].filter(p => L[p] !== B[p]);
  const theirSet = new Set(theirChanged);
  const conflicts = mineChanged.filter(p => theirSet.has(p) && M[p] !== L[p])
    .map(p => ({ path: p, mine: M[p] === undefined ? undefined : JSON.parse(M[p].replace(/^\[\]$|^\{\}$/, 'null')), theirs: L[p] === undefined ? undefined : JSON.parse(L[p].replace(/^\[\]$|^\{\}$/, 'null')) }));
  const merged = structuredClone(latest || base || {});
  // Removals first, so a slot emptied and refilled is built in the right order.
  for (const p of [...mineChanged].sort((a, b) => (M[a] === undefined ? 0 : 1) - (M[b] === undefined ? 0 : 1))) setPath(merged, p, M[p], mine);
  // Top-level fields that are not compared (stamps) come from what I am saving.
  for (const k of Object.keys(mine || {})) if (IGNORE.has(k)) merged[k] = mine[k];
  return { merged, conflicts, theirs: theirChanged };
}

// "senior:2026-12-06" → the date in it.
export const dayOf = path => { const m = /(\d{4}-\d{2}-\d{2})/.exec(path); return m ? m[1] : ''; };
