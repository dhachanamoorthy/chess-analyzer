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

  await page.goto(`http://localhost:${PORT}/`);
  await page.click('#sampleBtn');
  await page.waitForSelector('#tab-review .acc', { timeout: 180_000 });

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

  await page.setViewportSize({ width: 390, height: 844 });
  if (shots) await page.screenshot({ path: `${shots}/mobile.png`, fullPage: true });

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

  assert.deepEqual(errors, [], 'no console errors');
  console.log('e2e ok: accuracy', acc.join(' / '));
} finally {
  await browser.close();
  server.close();
}
