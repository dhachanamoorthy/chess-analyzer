// SEO build step. No dependencies.
//   npm run seo                  regenerate structured data (JSON-LD) and the sitemap date
//   npm run seo -- --check       exit 1 if index.html's JSON-LD is out of date (used by tests)
//   SITE_URL=https://example.com npm run seo   move every absolute URL to a new domain
//   GA_MEASUREMENT_ID=G-XXXXXXX npm run seo    turn on Google Analytics (fills <meta name="ga-id">; see js/analytics.js)
// On Vercel this runs as the build command. The domain comes from SITE_URL, or else
// VERCEL_PROJECT_PRODUCTION_URL (set by Vercel automatically), or else stays as it is.
//
// JSON-LD is generated from the visible FAQ (<details class="faq">) in index.html, so the two can't drift apart.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SITE_FILES = ['index.html', 'robots.txt', 'sitemap.xml', 'llms.txt'];
const REPO = 'https://github.com/dhachanamoorthy/chess-analyzer';

const strip = html => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/** The FAQ as it appears on the page: [{ q, a }]. */
export function readFaq(html){
  return [...html.matchAll(/<details class="faq"><summary>([\s\S]*?)<\/summary><div>([\s\S]*?)<\/div><\/details>/g)]
    .map(m => ({ q: strip(m[1]), a: strip(m[2]) }));
}

/** Structured data for the page: the web app itself plus its FAQ. */
export function buildJsonLd(html, site){
  const desc = /<meta name="description" content="([^"]*)"/.exec(html)?.[1] || '';
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebApplication',
        '@id': `${site}/#app`,
        name: 'Chess Game Review',
        url: `${site}/`,
        description: desc,
        applicationCategory: 'GameApplication',
        applicationSubCategory: 'Chess analysis',
        operatingSystem: 'Any (runs in a web browser)',
        browserRequirements: 'Requires JavaScript and WebAssembly',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        featureList: [
          'Stockfish 17.1 chess engine running in the browser',
          'Move classification: brilliant, great, best, excellent, good, book, inaccuracy, mistake, miss, blunder',
          'Accuracy score for each player',
          'Evaluation bar and evaluation graph',
          'Jump to blunders, mistakes and brilliant moves',
          'Import by chess.com game link or PGN',
          'AI coach review by Claude (when opened inside Claude)',
        ],
        image: `${site}/og.png`,
        screenshot: `${site}/og.png`,
        license: 'https://www.gnu.org/licenses/gpl-3.0.html',
        sameAs: [REPO],
      },
      {
        '@type': 'FAQPage',
        '@id': `${site}/#faq`,
        mainEntity: readFaq(html).map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
      },
    ],
  };
}

/** Put a GA4 measurement ID into <meta name="ga-id">. Anything that isn't a G-… ID is refused. */
export function stampGaId(html, id){
  if (!/^G-[A-Z0-9]{4,}$/.test(id)) throw new Error(`GA_MEASUREMENT_ID should look like G-XXXXXXXXXX, got "${id}"`);
  return html.replace(/<meta name="ga-id" content="[^"]*">/, `<meta name="ga-id" content="${id}">`);
}

const ldTag = obj => `<script type="application/ld+json" id="ld">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;
const LD_RE = /<script type="application\/ld\+json" id="ld">[\s\S]*?<\/script>/;

export async function run({ check = false } = {}){
  let html = await readFile(ROOT + 'index.html', 'utf8');
  const current = /<link rel="canonical" href="(https?:\/\/[^"]+?)\/?"/.exec(html)[1];
  const envSite = process.env.SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  const site = (envSite || current).replace(/\/$/, '');

  const want = ldTag(buildJsonLd(html, site));
  if (check) {
    const ok = html.match(LD_RE)?.[0] === ldTag(buildJsonLd(html, current));
    if (!ok) { console.error('JSON-LD in index.html is out of date: run `npm run seo`.'); process.exitCode = 1; }
    return ok;
  }

  for (const f of SITE_FILES) {
    let text = await readFile(ROOT + f, 'utf8');
    if (site !== current) text = text.split(current).join(site);
    if (f === 'index.html') text = text.replace(LD_RE, want);
    if (f === 'index.html' && process.env.GA_MEASUREMENT_ID) text = stampGaId(text, process.env.GA_MEASUREMENT_ID.trim());
    if (f === 'sitemap.xml') text = text.replace(/<lastmod>[^<]*<\/lastmod>/, `<lastmod>${new Date().toISOString().slice(0, 10)}</lastmod>`);
    await writeFile(ROOT + f, text);
  }
  console.log(`SEO files written for ${site}`);
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await run({ check: process.argv.includes('--check') });
