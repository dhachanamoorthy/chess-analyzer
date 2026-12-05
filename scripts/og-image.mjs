// Renders og.png (1200×630), the preview image for links shared on social media, chat apps and in search.
// Run: npm run og   (needs the Playwright dev dependency: npm install && npx playwright install chromium)
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const pieces = await readFile(ROOT + 'lib/pieces.css', 'utf8');
// Opera Game, after 16.Qb8+!! (the brilliant queen sacrifice)
const FEN = '1Q2kb1r/p2n1ppp/4q3/4p1B1/4P3/8/PPP2PPP/2KR4';
const board = FEN.split('/').flatMap((row, r) => [...row.replace(/\d/g, n => '.'.repeat(+n))].map((p, f) => {
  const sq = `<div class="sq ${(r + f) % 2 ? 'd' : 'l'}${r === 0 && f === 1 ? ' hl' : ''}">`;
  const pc = p === '.' ? '' : `<div class="pc ${p === p.toUpperCase() ? 'w' : 'b'}${p.toUpperCase()}"></div>`;
  const badge = r === 0 && f === 1 ? '<span class="bdg">!!</span>' : '';
  return sq + pc + badge + '</div>';
})).join('');

const html = `<!DOCTYPE html><html><head><link href="https://fonts.googleapis.com/css2?family=Figtree:wght@700;800;900&display=swap" rel="stylesheet"><style>
${pieces}
*{box-sizing:border-box}body{margin:0;width:1200px;height:630px;background:#262421;color:#f1efec;font-family:Figtree,sans-serif;display:flex;align-items:center;gap:56px;padding:0 64px}
.eval{width:20px;height:470px;background:#403d39;border-radius:4px;position:relative;overflow:hidden}.eval i{position:absolute;left:0;right:0;bottom:0;height:88%;background:#f4f3f1}
.wrap{display:flex;gap:12px;align-items:center}
.board{display:grid;grid-template-columns:repeat(8,1fr);width:470px;height:470px;border-radius:6px;overflow:hidden;box-shadow:0 20px 50px #0008}
.sq{position:relative}.l{background:#eceed1}.d{background:#7a9a58}.hl::after{content:"";position:absolute;inset:0;background:#f6e26b80}
.pc{position:absolute;inset:0;background-size:cover;z-index:1}
.bdg{position:absolute;right:3px;top:3px;width:30px;height:30px;border-radius:50%;background:#22b8a0;color:#fff;font-weight:900;font-size:15px;display:flex;align-items:center;justify-content:center;z-index:2;box-shadow:0 2px 6px #0007}
h1{font-size:64px;line-height:1.02;font-weight:900;margin:0 0 20px;letter-spacing:-1px}
p{font-size:26px;line-height:1.35;color:#c9c5bf;margin:0 0 30px;font-weight:700}
.tags{display:flex;flex-wrap:wrap;gap:8px}.tags span{display:inline-flex;align-items:center;gap:7px;background:#3a3733;border-radius:999px;padding:7px 13px 7px 7px;font-size:18px;font-weight:800}
.tags b{width:28px;height:28px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;color:#fff;font-size:14px}
</style></head><body>
<div class="wrap"><div class="eval"><i></i></div><div class="board">${board}</div></div>
<div><h1>Free chess game review</h1><p>Paste a chess.com link or PGN. Stockfish finds every blunder; an AI coach explains why.</p>
<div class="tags"><span><b style="background:#22b8a0">!!</b>Brilliant</span><span><b style="background:#4a8fd6">!</b>Great</span><span><b style="background:#ef8f3d">?</b>Mistake</span><span><b style="background:#dc4141">??</b>Blunder</span></div></div>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html, { waitUntil: 'networkidle' });
await page.screenshot({ path: ROOT + 'og.png' });
await browser.close();
console.log('wrote og.png');
