// When Google Analytics runs, and who is asked first. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { analyticsEnabled, needsConsent } from '../js/analytics.js';
import { stampGaId } from '../scripts/seo.mjs';

const base = { id: 'G-ABC1234567', inFrame: false, host: 'mychess-analyzer.vercel.app', gpc: false };

test('runs on the website when an ID is configured', () => {
  assert.equal(analyticsEnabled(base), true);
});

test('stays off where it should', () => {
  assert.equal(analyticsEnabled({ ...base, id: '' }), false, 'no ID configured (the repo default)');
  assert.equal(analyticsEnabled({ ...base, id: 'UA-123-1' }), false, 'not a GA4 ID');
  assert.equal(analyticsEnabled({ ...base, inFrame: true }), false, 'inside the Claude artifact');
  assert.equal(analyticsEnabled({ ...base, host: 'localhost' }), false, 'local dev and tests');
  assert.equal(analyticsEnabled({ ...base, host: '127.0.0.1' }), false);
  assert.equal(analyticsEnabled({ ...base, gpc: true }), false, 'Global Privacy Control');
});

test('asks visitors in Europe first', () => {
  for (const tz of ['Europe/Berlin', 'Europe/London', 'Europe/Zurich', 'Atlantic/Canary', 'Atlantic/Reykjavik']) assert.equal(needsConsent(tz), true, tz);
  for (const tz of ['Asia/Kolkata', 'America/New_York', 'Australia/Sydney', 'Africa/Lagos', undefined]) assert.equal(needsConsent(tz), false, String(tz));
});

test('the repo ships with analytics off; the build fills in the ID', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<meta name="ga-id" content="">/);
  assert.match(stampGaId(html, 'G-ABC1234567'), /<meta name="ga-id" content="G-ABC1234567">/);
  assert.throws(() => stampGaId(html, '"><script>'), /should look like/);
  for (const id of ['consentBar', 'consentYes', 'consentNo', 'privacyBtn']) assert.match(html, new RegExp(`id="${id}"`));
});
