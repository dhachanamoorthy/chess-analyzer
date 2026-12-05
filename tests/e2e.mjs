// End-to-end smoke test in headless Chromium: loads the app, analyses the sample game with the
// real Stockfish engine, and checks the review. Run: npm run test:e2e
// Needs: npm install && npx playwright install chromium
// Set SCREENSHOTS=dir to save desktop and mobile screenshots.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { serve } from '../scripts/serve.mjs';

const PORT = 4173, shots = process.env.SCREENSHOTS;
const server = await serve(PORT);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', e => errors.push(e.message));
  const google = []; page.on('request', r => /googletagmanager|google-analytics/.test(r.url()) && google.push(r.url()));

  await page.goto(`http://localhost:${PORT}/`);
  // Pretend to be a browser that can install the app (Chrome fires this event when the site is installable).
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    e.prompt = () => { window.__prompted = true; };
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    dispatchEvent(e);
  });
  assert.equal(await page.isVisible('#installBar'), false, 'no install bar before a review');
  await page.click('#sampleBtn');
  await page.waitForSelector('#tab-review .acc', { timeout: 180_000 });

  // Install bar appears once the first review is done; "Not now" hides it and remembers that.
  await page.waitForSelector('#installBar:not([hidden])', { timeout: 5_000 });
  assert.match(await page.textContent('#installText'), /Install Game Review/);
  await page.click('#installLater');
  assert.equal(await page.isVisible('#installBar'), false);
  assert.ok(+(await page.evaluate(() => localStorage.getItem('cr-install-snooze'))) > Date.now(), 'snoozed');
  // The header button still lets you install later, and opens the browser's install dialog.
  await page.click('#installBtn');
  assert.equal(await page.evaluate(() => window.__prompted), true, 'native install dialog requested');
  assert.equal(await page.isVisible('#installBtn'), false);

  const acc = await page.$$eval('#tab-review .at b', bs => bs.map(b => +b.textContent));
  assert.equal(acc.length, 2);
  assert.ok(acc[0] > 90, `Morphy's accuracy should be high, got ${acc[0]}`);

  await page.click('.tab[data-t=moves]');
  await page.click('.mv[data-p="31"]'); // 16. Qb8+
  const bubble = await page.textContent('#bub');
  assert.match(bubble, /Qb8\+ is a brilliant move/);

  // Jump chips cycle through moves of one type: the sample game's brilliant moves are 10.Nxb5, 13.Rxd7 and 16.Qb8+.
  const brilliant = '#jump .chip[data-k=brilliant]';
  const seen = [];
  for (let n = 0; n < 4; n++) { await page.click(brilliant); seen.push((await page.textContent('#bub')).match(/([^\s!]\S*) is a brilliant/)?.[1]); }
  assert.deepEqual(seen, ['Nxb5', 'Rxd7', 'Qb8+', 'Nxb5']);
  assert.equal(await page.textContent(brilliant + ' > span:last-child'), '1/3');

  // Counts in the Review tab are buttons too: Black's mistake (14...Qe6).
  await page.click('.tab[data-t=review]');
  await page.click('#tab-review .cn[data-k=mistake][data-c=b]');
  assert.match(await page.textContent('#bub'), /Qe6 is a mistake/);

  await page.click('#ctrls .go'); // Start Review
  assert.match(await page.textContent('#ctrls'), /Next moment|Finish review/);
  if (shots) await page.screenshot({ path: `${shots}/desktop.png` });

  // Phone layout: controls pinned to the bottom of the screen, coach right under the board, swipe to navigate.
  await page.click('#ctrls .btn:last-child'); // leave review mode
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => scrollTo(0, 0));
  const box = sel => page.locator(sel).boundingBox();
  const ctrls = await box('#ctrls'), coach = await box('.coach'), board = await box('#board');
  assert.ok(ctrls.y + ctrls.height <= 844 && ctrls.y > 700, `controls pinned to the bottom (y=${ctrls.y})`);
  assert.ok(coach.y < ctrls.y, 'coach bubble visible above the controls without scrolling');
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  assert.equal((await box('#ctrls')).y, ctrls.y, 'controls stay put while scrolling');
  await page.evaluate(() => scrollTo(0, 0));
  await page.click('#ctrls .btn >> text=⏮');
  const swipe = (dx) => page.evaluate(([dx, b]) => {
    const el = document.querySelector('#board'), x = b.x + b.width / 2, y = b.y + b.height / 2;
    el.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
    el.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', clientX: x + dx, clientY: y + 5, bubbles: true }));
  }, [dx, board]);
  await swipe(-120); await swipe(-120);
  assert.match(await page.textContent('#bub'), /^.?e5 is/, 'two swipes left = 1. e4 e5');
  await swipe(120);
  assert.match(await page.textContent('#bub'), /e4 is/, 'swipe right = back one move');
  if (shots) await page.screenshot({ path: `${shots}/mobile.png` });

  // Shared link (Android share sheet → /?text=…): the API is mocked so the test doesn't depend on chess.com.
  const shared = await browser.newPage();
  const { SAMPLE } = await import('../js/sample-game.js');
  let asked = '';
  await shared.route('**/api/game?*', route => { asked = new URL(route.request().url()).searchParams.get('url');
    route.fulfill({ json: { pgn: SAMPLE, white: 'Paul Morphy', black: 'Duke Karl / Count Isouard' } }); });
  shared.on('pageerror', e => errors.push(e.message));
  await shared.goto(`http://localhost:${PORT}/?text=${encodeURIComponent('Check out this game https://www.chess.com/game/live/188730765968')}`);
  await shared.waitForSelector('#reviewView:not([hidden])', { timeout: 15_000 });
  assert.equal(asked, 'Check out this game https://www.chess.com/game/live/188730765968');
  assert.equal(new URL(shared.url()).search, '', 'share params are cleared from the address bar');
  await shared.close();

  assert.deepEqual(google, [], 'no analytics on localhost');
  // Google Analytics: off on localhost (checked just above). Here the app is served
  // as a pretend production site with an ID filled in, from a European time zone, with Google's script stubbed.
  const ctx = await browser.newContext({ timezoneId: 'Europe/Berlin' });
  const site = await ctx.newPage(); const gaLoads = [];
  site.on('pageerror', e => errors.push(e.message));
  await site.route('https://review.example/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const res = await fetch(`http://localhost:${PORT}${path}`);
    let body = Buffer.from(await res.arrayBuffer());
    if (path === '/') body = body.toString().replace('<meta name="ga-id" content="">', '<meta name="ga-id" content="G-TEST12345">');
    route.fulfill({ status: res.status, headers: { 'content-type': res.headers.get('content-type') || '' }, body });
  });
  await site.route('https://www.googletagmanager.com/**', route => { gaLoads.push(route.request().url()); route.fulfill({ body: '', contentType: 'text/javascript' }); });
  await site.goto('https://review.example/');
  await site.waitForSelector('#consentBar:not([hidden])');
  assert.equal(gaLoads.length, 0, 'nothing sent to Google before consent');
  await site.click('#consentYes');
  assert.equal(await site.isVisible('#consentBar'), false);
  await site.waitForFunction(() => window.dataLayer?.length > 0);
  assert.match(gaLoads[0], /gtag\/js\?id=G-TEST12345/);
  await site.click('#sampleBtn');
  await site.waitForFunction(() => dataLayer.some(a => a[0] === 'event' && a[1] === 'game_import' && a[2].method === 'sample'));
  await site.reload();
  assert.equal(await site.isVisible('#consentBar'), false, 'choice remembered');
  await site.click('#privacyBtn');
  await site.click('#consentNo');
  assert.equal(await site.evaluate(() => localStorage.getItem('cr-analytics')), 'denied');
  await ctx.close();

  assert.deepEqual(errors, [], 'no console errors');
  console.log('e2e ok: accuracy', acc.join(' / '));
} finally {
  await browser.close();
  server.close();
}
