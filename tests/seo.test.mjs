// Guards for search and AI-search metadata. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { readFaq, buildJsonLd } from '../scripts/seo.mjs';

const read = f => readFile(new URL('../' + f, import.meta.url), 'utf8');
const html = await read('index.html');
const meta = (attr, name) => new RegExp(`<meta ${attr}="${name.replace(/[:.]/g, '\\$&')}" content="([^"]*)"`).exec(html)?.[1];
const site = /<link rel="canonical" href="([^"]+?)\/?"/.exec(html)?.[1];

test('title and description fit search result snippets', () => {
  const title = /<title>([^<]+)<\/title>/.exec(html)[1];
  assert.ok(title.length >= 30 && title.length <= 70, `title is ${title.length} chars`);
  const d = meta('name', 'description');
  assert.ok(d.length >= 120 && d.length <= 160, `description is ${d.length} chars`);
  assert.equal((html.match(/<h1[ >]/g) || []).length, 1, 'exactly one h1');
});

test('canonical, Open Graph and Twitter tags use one absolute site URL', async () => {
  assert.match(site, /^https:\/\/[^/]+$/);
  for (const [a, n] of [['property', 'og:title'], ['property', 'og:description'], ['property', 'og:url'], ['property', 'og:image'], ['name', 'twitter:card'], ['name', 'twitter:image']]) assert.ok(meta(a, n), `${n} missing`);
  assert.equal(meta('property', 'og:image'), `${site}/og.png`);
  assert.ok((await stat(new URL('../og.png', import.meta.url))).size > 10_000, 'og.png exists');
});

test('JSON-LD parses and mirrors the visible FAQ', () => {
  const raw = /<script type="application\/ld\+json" id="ld">([\s\S]*?)<\/script>/.exec(html)[1];
  const ld = JSON.parse(raw);
  assert.deepEqual(ld, buildJsonLd(html, site), 'out of date: run `npm run seo`');
  const faq = ld['@graph'].find(x => x['@type'] === 'FAQPage').mainEntity;
  assert.ok(faq.length >= 5);
  assert.deepEqual(faq.map(q => q.name), readFaq(html).map(q => q.q));
  const app = ld['@graph'].find(x => x['@type'] === 'WebApplication');
  assert.equal(app.offers.price, '0');
});

test('the guide is plain HTML that crawlers can read without JavaScript', () => {
  const about = /<article class="about"[\s\S]*?<\/article>/.exec(html)?.[0] || '';
  assert.ok(about.replace(/<[^>]+>/g, ' ').split(/\s+/).length > 600, 'enough crawlable text');
  for (const label of ['Brilliant', 'Great', 'Best', 'Excellent', 'Good', 'Book', 'Inaccuracy', 'Mistake', 'Miss', 'Blunder']) assert.match(about, new RegExp(`<td>${label}`));
});

test('robots.txt allows search and AI crawlers and points to the sitemap', async () => {
  const robots = await read('robots.txt');
  for (const bot of ['Googlebot', 'Bingbot', 'GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended']) assert.match(robots, new RegExp(`User-agent: ${bot}\\n`));
  assert.match(robots, /^Allow: \/$/m);
  assert.doesNotMatch(robots, /^Disallow: \/$/m);
  assert.match(robots, new RegExp(`Sitemap: ${site}/sitemap.xml`));
  assert.match(await read('sitemap.xml'), new RegExp(`<loc>${site}/</loc>`));
});

test('llms.txt has a summary and absolute links', async () => {
  const llms = await read('llms.txt');
  assert.match(llms, /^# .+\n\n> .+/);
  assert.ok(llms.includes(`${site}/`));
  assert.doesNotMatch(llms, /\]\((?!https:\/\/)/, 'every link is absolute');
});
