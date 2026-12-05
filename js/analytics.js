// Anonymous usage stats with Google Analytics 4, for the website (Vercel) only.
//
// - The measurement ID lives in <meta name="ga-id"> in index.html. It is empty in the repo; the Vercel build
//   (scripts/seo.mjs) fills it from the GA_MEASUREMENT_ID environment variable. Empty = analytics off.
// - Never loads inside the Claude artifact (an iframe), on localhost, or when the browser sends Global Privacy Control.
// - Visitors whose time zone is in Europe (GDPR / UK GDPR) get a consent bar; GA is not loaded until they accept.
// - No ad features, no game data, no usernames: only the events listed in app.js (see `track` calls).

export const CONSENT_KEY = 'cr-analytics';

/** Pure decision: should analytics run at all? env: { id, inFrame, host, gpc } */
export function analyticsEnabled(env){
  if (!/^G-[A-Z0-9]{4,}$/.test(env.id || '')) return false;
  if (env.inFrame || env.gpc) return false;
  return !/^(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(env.host || '');
}

/** Pure decision: does this visitor need to opt in first? EU/EEA, UK and Switzerland, guessed from the time zone. */
export function needsConsent(timeZone){
  return /^Europe\//.test(timeZone || '') || /^Atlantic\/(Reykjavik|Canary|Madeira|Azores|Faroe)$/.test(timeZone || '') || /^Arctic\//.test(timeZone || '');
}

/** Wire up GA and the consent bar. Returns track(name, params): a no-op until GA is running. */
export function setupAnalytics(store){
  const $ = s => document.querySelector(s);
  const id = document.querySelector('meta[name="ga-id"]')?.content.trim();
  const enabled = analyticsEnabled({ id, inFrame: window.top !== window, host: location.hostname, gpc: navigator.globalPrivacyControl === true });
  const bar = $('#consentBar'), settings = $('#privacyBtn');
  let on = false;

  function load(){
    if (on) return; on = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function(){ dataLayer.push(arguments); };
    gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted' });
    gtag('js', new Date());
    gtag('config', id, { allow_google_signals: false, allow_ad_personalization_signals: false });
    const s = document.createElement('script'); s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(id);
    document.head.append(s);
  }

  if (enabled) {
    const choice = store.get(CONSENT_KEY);
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (choice === 'granted' || (!choice && !needsConsent(tz))) load();
    else if (!choice) bar.hidden = false;
    settings.parentElement.hidden = false;
    $('#consentYes').addEventListener('click', () => { store.set(CONSENT_KEY, 'granted'); bar.hidden = true;
      if (on) gtag('consent', 'update', { analytics_storage: 'granted' }); else load(); });
    $('#consentNo').addEventListener('click', () => { store.set(CONSENT_KEY, 'denied'); bar.hidden = true; });
    settings.addEventListener('click', () => {
      if (on && store.get(CONSENT_KEY) !== 'denied') gtag('consent', 'update', { analytics_storage: 'denied' });
      // Ask again: turning stats off takes effect now; turning them on loads GA.
      store.set(CONSENT_KEY, ''); bar.hidden = false; scrollTo(0, 0);
    });
  }

  return function track(name, params = {}){
    if (on && !['denied', ''].includes(store.get(CONSENT_KEY))) window.gtag('event', name, params);
  };
}
