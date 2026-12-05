// When the "Add to home screen" bar is offered. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { installMode } from '../js/install.js';

const base = { standalone: false, inFrame: false, ios: false, hasPrompt: false, snoozedUntil: 0, now: 1_000 };

test('offers the native install dialog when the browser allows it', () => {
  assert.equal(installMode({ ...base, hasPrompt: true }), 'prompt');
});

test('offers instructions on iOS, which has no install API', () => {
  assert.equal(installMode({ ...base, ios: true }), 'ios');
});

test('offers nothing when it would not help', () => {
  assert.equal(installMode(base), null, 'browser cannot install');
  assert.equal(installMode({ ...base, hasPrompt: true, standalone: true }), null, 'already running as the installed app');
  assert.equal(installMode({ ...base, ios: true, inFrame: true }), null, 'inside the Claude artifact (iframe)');
  assert.equal(installMode({ ...base, hasPrompt: true, snoozedUntil: 5_000 }), null, '"Not now" was pressed recently');
  assert.equal(installMode({ ...base, hasPrompt: true, snoozedUntil: 500 }), 'prompt', 'snooze has expired');
});

test('manifest has what Chrome needs to install and share', async () => {
  const m = JSON.parse(await readFile(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  assert.ok(m.name && m.short_name && m.start_url && m.display === 'standalone');
  for (const size of ['192x192', '512x512']) assert.ok(m.icons.some(i => i.sizes === size && i.type === 'image/png'), `icon ${size}`);
  assert.equal(m.share_target.enctype, 'application/x-www-form-urlencoded');
});
