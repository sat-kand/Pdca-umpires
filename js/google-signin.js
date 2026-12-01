// Google sign-in without leaving the app (installed Android app only).
// The usual way sends the whole window to Google and back, and the phone draws its own browser bar and progress line over
// the app while it is away. Here Google's own button is shown inside the page instead; tapping it opens Google's account
// sheet on top of the app (the browser's FedCM dialog), and the signed-in result is handed to Supabase directly.
// Anything that goes wrong (the script blocked, no support) leaves the usual button in place, which still works.

const GSI = 'https://accounts.google.com/gsi/client';

// Only in the installed Android app, and only when this build has a Google client ID.
export function wantsInPageGoogle(cfg, nav = navigator, media = matchMedia) {
  return !!(cfg && cfg.googleClientId) && /Android/i.test(nav.userAgent || '') && media('(display-mode: standalone)').matches;
}

const hex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
const randomHex = () => hex(crypto.getRandomValues(new Uint8Array(16)));
export const sha256Hex = async text => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

// Google's script, loaded once and only when asked for.
export function loadGsi(timeoutMs = 5000) {
  if (window.google && window.google.accounts && window.google.accounts.id) return Promise.resolve(window.google.accounts.id);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Google sign-in did not load')), timeoutMs);
    const s = document.createElement('script');
    s.src = GSI; s.async = true;
    s.onload = () => { clearTimeout(timer); const g = window.google && window.google.accounts && window.google.accounts.id; g ? resolve(g) : reject(new Error('Google sign-in is not available')); };
    s.onerror = () => { clearTimeout(timer); reject(new Error('Google sign-in is blocked')); };
    document.head.append(s);
  });
}

// The slot has to be on the page before Google's button is drawn into it (it measures the width).
const onPage = (el, tries = 40) => new Promise(resolve => {
  const look = n => el.isConnected ? resolve(true) : n <= 0 ? resolve(false) : requestAnimationFrame(() => look(n - 1));
  look(tries);
});

// Draws Google's "Continue with Google" button into `slot`. Resolves true when it is showing, false when it could not
// be (the caller then keeps its own button). `signIn` is Supabase's signInWithIdToken; `onError` gets a sign-in failure.
export async function mountGoogleButton({ slot, clientId, signIn, onError, load = loadGsi }) {
  let gsi;
  try { gsi = await load(); } catch { return false; }
  if (!(await onPage(slot))) return false;
  try {
    // Supabase checks the nonce: Google is given its hash, Supabase the original.
    const raw = randomHex();
    const hashed = await sha256Hex(raw);
    gsi.initialize({
      client_id: clientId, nonce: hashed, auto_select: false, itp_support: true,
      use_fedcm_for_button: true, use_fedcm_for_prompt: true,
      callback: async resp => {
        try {
          const { error } = await signIn({ provider: 'google', token: resp.credential, nonce: raw });
          if (error) throw error;
        } catch (e) { if (onError) onError(e); }
      },
    });
    const width = Math.min(400, Math.max(200, Math.round(slot.clientWidth || (slot.parentElement && slot.parentElement.clientWidth) || 300)));
    gsi.renderButton(slot, { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', shape: 'rectangular', logo_alignment: 'center', width, locale: 'en' });
    return true;
  } catch { return false; }
}
