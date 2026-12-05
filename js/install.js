// "Add to home screen" offer for the website (Vercel). Never shown inside the Claude artifact,
// in the installed app itself, or for a while after the user says "Not now".
//
// - Android / desktop Chrome and Edge fire `beforeinstallprompt`: we keep that event and show our own
//   bar with an Install button, which opens the browser's native install dialog.
// - iOS has no install API: we can only explain Share → Add to Home Screen.
// The bar is offered once per visit, after the first review finishes (see offer() in app.js).

export const SNOOZE_KEY = 'cr-install-snooze';
export const SNOOZE_DAYS = 21;

/**
 * Pure decision: which offer to show, if any. Returns 'prompt' | 'ios' | null.
 * env: { standalone, inFrame, ios, hasPrompt, snoozedUntil (ms), now (ms) }
 */
export function installMode(env){
  if (env.standalone || env.inFrame) return null;           // already installed, or inside Claude / an iframe
  if (env.snoozedUntil && env.now < env.snoozedUntil) return null;
  if (env.hasPrompt) return 'prompt';
  if (env.ios) return 'ios';
  return null;
}

const SHARE_ICON = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" style="vertical-align:-2px"><path fill="currentColor" d="M8 1 4.8 4.2l.9.9L7.4 3.4V10h1.2V3.4l1.7 1.7.9-.9zM3 7h2v1.2H4.2v5.6h7.6V8.2H11V7h2v8H3z"/></svg>';

/** Wire up the install bar and the header Install button. `store` is app.js's safe localStorage wrapper; `track` logs analytics events. */
export function setupInstall(store, track = () => {}){
  const $ = s => document.querySelector(s);
  const bar = $('#installBar'), text = $('#installText'), go = $('#installGo'), later = $('#installLater'), hdr = $('#installBtn');
  let deferred = null, shown = false;

  const env = () => ({
    standalone: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
    inFrame: window.top !== window,
    ios: /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
    hasPrompt: !!deferred,
    snoozedUntil: +(store.get(SNOOZE_KEY) || 0),
    now: Date.now(),
  });
  const hide = () => { bar.hidden = true; };
  const snooze = () => store.set(SNOOZE_KEY, String(Date.now() + SNOOZE_DAYS * 864e5));

  async function install(){
    if (!deferred) return;
    const d = deferred; deferred = null; hide(); hdr.hidden = true;
    d.prompt();
    const { outcome } = await d.userChoice;
    track('install_prompt', { outcome });
    if (outcome !== 'accepted') snooze();
  }

  addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); // keep it for our own button instead of the browser's mini-bar
    deferred = e;
    const v = env();
    if (!v.standalone && !v.inFrame) { hdr.hidden = false; hdr.textContent = 'Install'; hdr.onclick = install; }
  });
  addEventListener('appinstalled', () => { track('app_installed'); deferred = null; hide(); hdr.hidden = true; });

  go.addEventListener('click', install);
  later.addEventListener('click', () => { hide(); snooze(); track('install_bar', { action: 'later' }); });

  return {
    /** Show the bar if this browser can install and the user hasn't said "Not now" recently. */
    offer(){
      if (shown) return;
      const mode = installMode(env());
      if (!mode) return;
      shown = true;
      if (mode === 'prompt') {
        text.textContent = matchMedia('(pointer: coarse)').matches
          ? 'Install Game Review: open it from your home screen and share games straight from the chess.com app.'
          : 'Install Game Review as an app: one click from your dock or taskbar, in its own window.';
        go.hidden = false; later.textContent = 'Not now';
      } else {
        text.innerHTML = `Add Game Review to your home screen: tap <b>Share</b> ${SHARE_ICON} then <b>Add to Home Screen</b>.`;
        go.hidden = true; later.textContent = 'Got it';
      }
      bar.hidden = false;
      track('install_bar', { action: 'shown', mode });
    },
  };
}
