// UI layer: wires the DOM to the analysis, engine and coach modules.
// State lives in one object, S. render() redraws everything for S.cur (the position index shown).
import { Chess } from '../lib/chess.js';
import { Engine } from './engine.js';
import { SAMPLE } from './sample-game.js';
import { ORDER, BAD, KEY, VAL, win, evLabel, parsePgn, terminalEval, backfill, classify, classifyAll, sideAccuracy, pvSan, opening } from './analysis.js';
import { buildPrompt, normalizeCoach, extractJson } from './coach.js';
import { parseGameLink } from './chesscom.js';
import { setupInstall } from './install.js';
import { setupAnalytics } from './analytics.js';
{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const el = (t, cls, txt) => { const e = document.createElement(t); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
const store = { get(k){ try { return localStorage.getItem(k); } catch { return null; } }, set(k,v){ try { localStorage.setItem(k,v); } catch {} } };

// Badge look per class: l = label, g = glyph (text or inline SVG). Colours are CSS vars --<class> in css/app.css.
const CLS = {
  brilliant:{l:'Brilliant',g:'!!'}, great:{l:'Great',g:'!'}, best:{l:'Best',g:'★'},
  excellent:{l:'Excellent',g:'<svg viewBox="0 0 16 16"><path fill="currentColor" d="M1.5 7h3v7.5h-3zM5.8 7l3-5.3c1.3 0 2 .9 1.7 2.2L10 6.5h3.3c1 0 1.7.9 1.4 1.8l-1.2 4.9c-.2.8-.9 1.3-1.6 1.3H5.8z"/></svg>'},
  good:{l:'Good',g:'✓'},
  book:{l:'Book',g:'<svg viewBox="0 0 16 16"><path fill="currentColor" d="M1.5 3c2.2-.9 4.4-.9 6 .6v10.2c-1.6-1.4-3.8-1.4-6-.6zM14.5 3c-2.2-.9-4.4-.9-6 .6v10.2c1.6-1.4 3.8-1.4 6-.6z"/></svg>'},
  inaccuracy:{l:'Inaccuracy',g:'?!'}, mistake:{l:'Mistake',g:'?'}, miss:{l:'Miss',g:'✕'}, blunder:{l:'Blunder',g:'??'}
};
const badge = (k, extra='') => `<span class="bdg ${k} ${extra}" style="background:var(--${k})" title="${CLS[k].l}">${CLS[k].g}</span>`;



/* ---------- state ---------- */
const S = { side: store.get('cr-side') || 'w', depth: +(store.get('cr-depth') || 13), cur: 0, flip: false, tab: 'review',
  moves: [], fens: [], ev: [], lines: [], cls: [], acc: [], clk: [], headers: {}, done: false, coach: null, coachState: 'idle', review: null, aCache: {} };
let eng = null, sample = null, runId = 0;
const track = setupAnalytics(store); // anonymous usage events; a no-op without consent, in Claude, or on localhost
const installer = setupInstall(store, track);

/* ---------- import view ---------- */
const seg = (id, key, cb) => { const box = $(id); const sync = () => box.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v == S[key]));
  box.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S[key] = key === 'depth' ? +b.dataset.v : b.dataset.v; store.set('cr-' + key, S[key]); sync(); cb && cb(); }); sync(); };
seg('#sideSeg', 'side'); seg('#depthSeg', 'depth');
$('#pgn').value = store.get('cr-pgn') || '';
const showErr = m => { $('#err').textContent = m || ''; };
const readFile = f => f && f.text().then(t => { $('#pgn').value = t; showErr(''); });
$('#file').addEventListener('change', e => readFile(e.target.files[0]));
const card = $('#dropCard');
addEventListener('dragover', e => { e.preventDefault(); card.classList.add('drag'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) card.classList.remove('drag'); });
addEventListener('drop', e => { e.preventDefault(); card.classList.remove('drag'); readFile(e.dataTransfer.files[0]); if (!$('#reviewView').hidden) {} });
$('#sampleBtn').addEventListener('click', () => { $('#pgn').value = SAMPLE; S.side = 'w'; $('#sideSeg [data-v=w]').click(); start(SAMPLE, 'sample'); });
$('#goBtn').addEventListener('click', () => submit($('#pgn').value));
// A pasted link starts right away: no need to press the button.
$('#pgn').addEventListener('paste', e => { const t = e.clipboardData?.getData('text') || ''; if (isLinkOnly(t)) { e.preventDefault(); $('#pgn').value = t.trim(); submit(t); } });

/* ---------- chess.com links ---------- */
// A link (not a PGN that merely mentions chess.com in its headers).
const isLinkOnly = t => !!parseGameLink(t) && !/^\s*\[|\b1\.\s*[a-hNBRQKO]/.test(t);
async function submit(text, via = 'link'){
  if (!isLinkOnly(text)) return start(text, 'pgn');
  const btn = $('#goBtn'); btn.disabled = true; btn.textContent = 'Fetching game from chess.com…'; showErr('');
  try {
    const r = await fetch('api/game?url=' + encodeURIComponent(text.trim()));
    const data = await r.json().catch(() => null);
    if (!data) throw new Error('Game links can’t be opened here. Paste the PGN instead (on chess.com: Share → PGN → Copy).');
    if (!r.ok || !data.pgn) { track('link_error', { status: r.status }); throw new Error(data.error || 'Couldn’t fetch that game.'); }
    // Remembered username → pick the side automatically.
    const me = (store.get('cr-user') || '').toLowerCase();
    const side = me && data.black?.toLowerCase() === me ? 'b' : me && data.white?.toLowerCase() === me ? 'w' : null;
    if (side) $(`#sideSeg [data-v=${side}]`).click();
    $('#pgn').value = data.pgn;
    start(data.pgn, via);
  } catch (e) {
    showErr(e instanceof TypeError ? 'Game links can’t be opened here. Paste the PGN instead (on chess.com: Share → PGN → Copy).' : e.message);
  } finally { btn.disabled = false; btn.textContent = 'Analyze game'; }
}
// Shared into the installed app (Android share sheet) or opened as ?url=<link>.
{
  const q = new URLSearchParams(location.search), shared = [q.get('url'), q.get('text'), q.get('title')].find(v => v && parseGameLink(v));
  if (shared) { history.replaceState(null, '', location.pathname); $('#pgn').value = shared; submit(shared, 'share'); }
}
$('#newBtn').addEventListener('click', () => { runId++; document.body.classList.remove('reviewing'); $('#reviewView').hidden = true; $('#importView').hidden = false; $('#newBtn').hidden = true; setProg(0, ''); });

async function start(text, via = 'pgn'){
  let g; try { g = parsePgn(text); } catch (e) { showErr(e.message); track('pgn_error'); return; }
  track('game_import', { method: via, depth: S.depth });
  showErr(''); store.set('cr-pgn', text.length < 200000 ? text : '');
  const id = ++runId;
  Object.assign(S, g, { cur: 0, flip: S.side === 'b', ev: [], lines: [], cls: [], acc: [], done: false, coach: null, coachState: 'idle', review: null, aCache: {} });
  $('#importView').hidden = true; $('#reviewView').hidden = false; $('#newBtn').hidden = false;
  document.body.classList.add('reviewing'); scrollTo(0, 0);
  buildSquares(); render(false); renderReviewTab();
  setProg(0.02, 'Loading engine…');
  try { if (!eng) { eng = new Engine(); await eng.init(); } }
  catch { eng = null; setProg(0, ''); track('engine_error'); bubbleMsg('The engine couldn’t start in this browser, so only the moves are shown.'); return; }
  const n = S.fens.length;
  for (let p = 0; p < n; p++) {
    if (id !== runId) return;
    const t = terminalEval(S.fens[p]);
    if (t) { S.ev[p] = t; S.lines[p] = []; }
    else { const ls = await eng.analyse(S.fens[p], S.depth, 2); if (id !== runId) return; S.lines[p] = ls; S.ev[p] = ls[0] ? { cp: ls[0].cp, mate: ls[0].mate } : { cp: 0 }; }
    if (p > 0) classify(S, p - 1);
    setProg((p + 1) / n, `Analyzing ${p + 1}/${n}`);
    if (p === S.cur || p === S.cur - 1 || p % 4 === 0) render(false);
  }
  backfill(S); classifyAll(S);
  S.done = true; setProg(0, '');
  track('review_complete', { moves: S.moves.length, depth: S.depth, method: via });
  setTimeout(() => installer.offer(), 1500); // after the first finished review, people know what they'd be installing
  render(false); renderReviewTab();
}
function setProg(f, t){ $('#pbar').style.width = (f * 100) + '%'; $('#ptxt').textContent = t; }

/* ---------- board ---------- */
const FILES = 'abcdefgh';
const xy = sq => { const f = FILES.indexOf(sq[0]), r = +sq[1] - 1; return S.flip ? { x: 7 - f, y: r } : { x: f, y: 7 - r }; };
function buildSquares(){
  const box = $('#sqs'); box.innerHTML = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const f = S.flip ? 7 - x : x, r = S.flip ? y : 7 - y, sq = FILES[f] + (r + 1);
    const d = el('div', 'sq' + ((f + r) % 2 === 0 ? ' d' : '')); d.dataset.sq = sq;
    if (x === 0) d.append(el('span', 'co rk', r + 1));
    if (y === 7) d.append(el('span', 'co fl', FILES[f]));
    box.append(d);
  }
}
const tf = p => `translate(${p.x * 100}%,${p.y * 100}%)`;
function drawBoard(anim){
  const pcs = $('#pcs'); pcs.innerHTML = '';
  const c = new Chess(S.fens[S.cur]), mv = S.moves[S.cur - 1];
  document.querySelectorAll('.sq.hl').forEach(s => s.classList.remove('hl'));
  if (mv) for (const sq of [mv.from, mv.to]) document.querySelector(`.sq[data-sq="${sq}"]`)?.classList.add('hl');
  let moving = null;
  for (const row of c.board()) for (const p of row) {
    if (!p) continue;
    const d = el('div', `pc ${p.color}${p.type.toUpperCase()}`); d.style.transform = tf(xy(p.square));
    if (anim && mv && p.square === mv.to) { d.style.transform = tf(xy(mv.from)); moving = d; }
    pcs.append(d);
  }
  if (moving) { moving.getBoundingClientRect(); moving.classList.add('slide'); moving.style.transform = tf(xy(mv.to)); }
  const k = S.cls[S.cur - 1];
  if (mv && k) {
    const { x, y } = xy(mv.to), b = document.createElement('div');
    b.innerHTML = badge(k); const n = b.firstChild;
    n.style.left = `calc(${Math.min(x + 1, 7.57) * 12.5}% - 3.6%)`; n.style.top = `calc(${y * 12.5}% - ${y === 0 ? 0 : 1.6}%)`;
    pcs.append(n);
  }
  let svg = '';
  const best = S.lines[S.cur - 1]?.[0]?.pv?.[0];
  if (mv && best && BAD.has(k) && best !== mv.lan) svg += arrow(best.slice(0,2), best.slice(2,4), '#7fb04a');
  if (S.tab === 'analysis' && S.aCache[S.cur]?.[0]) { const u = S.aCache[S.cur][0].pv[0]; svg += arrow(u.slice(0,2), u.slice(2,4), '#4a8fd6'); }
  $('#arrows').innerHTML = svg;
}
function arrow(a, b, col){
  const p = xy(a), q = xy(b), x1 = p.x + .5, y1 = p.y + .5, x2 = q.x + .5, y2 = q.y + .5;
  const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
  const tx = x2 - ux * .12, ty = y2 - uy * .12, bx = tx - ux * .42, by = ty - uy * .42, px = -uy * .28, py = ux * .28;
  return `<g opacity=".85" fill="${col}"><line x1="${x1 + ux * .18}" y1="${y1 + uy * .18}" x2="${bx}" y2="${by}" stroke="${col}" stroke-width=".19" stroke-linecap="round"/><polygon points="${tx},${ty} ${bx + px},${by + py} ${bx - px},${by - py}"/></g>`;
}

/* ---------- players, eval bar ---------- */
const fmtClk = s => { if (s == null) return ''; const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = Math.floor(s % 60); return (h ? h + ':' + String(m).padStart(2,'0') : m) + ':' + String(sec).padStart(2,'0'); };
function player(color, box){
  const H = S.headers, name = (color === 'w' ? H.White : H.Black) || (color === 'w' ? 'White' : 'Black'), elo = color === 'w' ? H.WhiteElo : H.BlackElo;
  box.innerHTML = '';
  const av = el('div', 'av ' + color, name.trim()[0]?.toUpperCase() || '?');
  const nm = el('div', 'pname', name); if (elo) nm.append(' ', el('small', '', `(${elo})`));
  const info = el('div'); info.append(nm);
  const c = new Chess(S.fens[S.cur]), cnt = { p:0, n:0, b:0, r:0, q:0 }, mine = { p:0, n:0, b:0, r:0, q:0 };
  const opp = color === 'w' ? 'b' : 'w';
  for (const row of c.board()) for (const p of row) if (p && p.type !== 'k') (p.color === opp ? cnt : mine)[p.type]++;
  const caps = el('div', 'caps'), full = { p:8, n:2, b:2, r:2, q:1 };
  let diff = 0;
  for (const t of ['p','n','b','r','q']) { diff += (mine[t] - cnt[t]) * VAL[t]; for (let i = 0; i < Math.max(0, full[t] - cnt[t]); i++) caps.append(el('span', `pc ${opp}${t.toUpperCase()}`)); }
  if (diff > 0) caps.append(el('em', '', '+' + diff));
  info.append(caps);
  let t = null; for (let p = S.cur; p > 0; p--) if (S.moves[p - 1].color === color && S.clk[p] != null) { t = S.clk[p]; break; }
  box.append(av, info);
  if (t != null || S.clk.some(x => x != null)) { const base = /^(\d+)/.exec(S.headers.TimeControl || '')?.[1]; const ck = el('div', 'clock', fmtClk(t ?? (base ? +base : null)) || '–'); if (new Chess(S.fens[S.cur]).turn() === color && S.cur < S.moves.length) ck.classList.add('act'); box.append(ck); }
}
function drawEvalBar(){
  const e = S.ev[S.cur], bar = $('#evalbar'), fill = $('#evalFill'), txt = $('#evalTxt');
  bar.classList.toggle('fl', S.flip);
  const w = e ? win(e.cp) : 50, narrow = matchMedia('(max-width:900px)').matches;
  fill.style.height = narrow ? '' : w + '%'; fill.style.width = narrow ? w + '%' : '';
  txt.textContent = e ? evLabel(e).replace('+', '') : '';
  txt.className = (e && e.cp < 0) !== S.flip ? 'tp' : '';
}

/* ---------- coach bubble ---------- */
function bubbleMsg(t){ const b = $('#bub'); b.innerHTML = ''; b.append(el('p', 'bx', t)); }
function drawBubble(){
  const b = $('#bub'); b.innerHTML = '';
  const i = S.cur - 1, mv = S.moves[i];
  if (!mv) {
    const t = el('div', 'bt', 'Ready when you are'); b.append(t);
    b.append(el('p', 'bx', S.coach?.summary || 'Step through the moves with ← →, or press Start Review to jump between the key moments.'));
    return;
  }
  const k = S.cls[i], t = el('div', 'bt');
  if (k) t.insertAdjacentHTML('beforeend', badge(k));
  const label = k ? `${mv.san} is ${k === 'book' ? 'a book move' : k === 'best' ? 'best' : (/^[aeiou]/i.test(CLS[k].l) ? 'an ' : 'a ') + CLS[k].l.toLowerCase() + (['brilliant','great','excellent','good'].includes(k) ? ' move' : '')}` : `${mv.san}…`;
  t.append(el('span', '', label));
  if (S.ev[S.cur]) t.append(el('span', 'ev', evLabel(S.ev[S.cur])));
  b.append(t);
  if (!k) { b.append(el('p', 'bx', 'Analyzing this move…')); return; }
  const top = S.lines[i]?.[0];
  if (top && top.pv[0] !== mv.lan && !['book','best','brilliant','great'].includes(k)) {
    const bs = pvSan(S.fens[i], top.pv, 1).replace(/^\d+(\.|…) /, '');
    b.append(el('p', 'bx', `The best move was ${bs}.`));
    b.append(el('div', 'line', 'Line: ' + pvSan(S.fens[i], top.pv, 6)));
  }
  const note = S.coach?.moments?.[S.cur];
  if (note) b.append(el('p', 'bx cl', note));
  else if (S.coachState === 'busy' && KEY.has(k)) b.append(el('p', 'bx cl', 'Coach is writing notes…'));
  if (S.cur === S.moves.length && S.headers.Result) b.append(el('p', 'bx', `Game over · ${S.headers.Result}${S.headers.Termination ? ' · ' + S.headers.Termination : ''}`));
}

/* ---------- review tab ---------- */
function renderReviewTab(){
  const box = $('#tab-review'), H = S.headers; box.innerHTML = '';
  const meta = el('div', 'meta');
  meta.append(el('b', '', `${H.White || 'White'} vs ${H.Black || 'Black'}`), ` · ${H.Result || '*'}`);
  const op = opening(S.headers); if (op) meta.append(el('div', '', op));
  box.append(meta);
  // "You played": sets the coach's perspective and board side, and remembers the username for future links.
  const you = el('div', 'row you'), sg = el('div', 'seg');
  you.append(el('span', 'lbl', 'You played'), sg);
  for (const c of ['w', 'b']) {
    const b = el('button', c === S.side ? 'on' : '', (c === 'w' ? H.White : H.Black) || (c === 'w' ? 'White' : 'Black'));
    b.addEventListener('click', () => {
      if (S.side === c) return;
      S.side = c; store.set('cr-side', c); store.set('cr-user', b.textContent);
      $('#sideSeg [data-v=' + c + ']').click();
      S.flip = c === 'b'; buildSquares();
      if (S.coachState !== 'busy') { S.coach = null; S.coachState = 'idle'; }
      render(false); renderReviewTab();
    });
    sg.append(b);
  }
  box.append(you);
  if (!S.done) { box.append(el('p', 'empty', S.ev.length ? 'Stockfish is checking every move. You can step through the game meanwhile.' : 'Starting the engine…')); return; }
  const acc = el('div', 'acc');
  for (const c of ['w','b']) {
    const a = sideAccuracy(S, c);
    const t = el('div', 'at'); t.append(el('span', '', (c === 'w' ? H.White : H.Black) || (c === 'w' ? 'White' : 'Black')), el('b', '', a.toFixed(1)), el('span', '', 'Accuracy'));
    acc.append(t);
  }
  box.append(acc);
  const tb = el('table', 'cnt');
  for (const k of ORDER) {
    const w = S.cls.filter((x, i) => x === k && S.moves[i].color === 'w').length, bl = S.cls.filter((x, i) => x === k && S.moves[i].color === 'b').length;
    // Non-zero counts are buttons: click to jump to that side's moves of this type (repeated clicks cycle).
    const cnt = (n, c) => n ? `<button class="cn" data-k="${k}" data-c="${c}" style="color:var(--${k})" title="Jump to ${c === 'w' ? 'White' : 'Black'}’s ${CLS[k].l.toLowerCase()} moves">${n}</button>` : `<span style="color:var(--${k})">0</span>`;
    const tr = document.createElement('tr'); tr.innerHTML = `<td>${cnt(w, 'w')}</td><td><span>${badge(k)}${CLS[k].l}</span></td><td>${cnt(bl, 'b')}</td>`;
    tb.append(tr);
  }
  tb.addEventListener('click', e => { const b = e.target.closest('.cn'); if (b) jumpTo(b.dataset.k, b.dataset.c); });
  box.append(tb);
  const cb = el('div', 'cbox');
  if (S.coachState === 'done' && S.coach) {
    cb.append(el('h3', '', 'Coach’s summary'), el('p', '', S.coach.summary));
    const dl = document.createElement('dl');
    for (const ph of ['opening','middlegame','endgame']) if (S.coach.phases[ph]) dl.append(el('dt', '', ph[0].toUpperCase() + ph.slice(1)), el('dd', '', S.coach.phases[ph]));
    cb.append(dl);
    if (S.coach.lessons.length) { cb.append(el('h3', '', 'Take-aways')); const ul = document.createElement('ul'); S.coach.lessons.forEach(l => ul.append(el('li', '', l))); cb.append(ul); }
  } else if (S.coachState === 'busy') { cb.innerHTML = '<span class="spin"></span>Coach is reviewing your game…'; }
  else if (!sample) { cb.append(el('p', '', 'Open this page in Claude to get the coach’s written review. The engine review works everywhere.')); }
  else {
    const msg = { denied: 'Claude access wasn’t allowed, so the engine review is shown without the coach’s notes.', rate: 'Claude is busy right now. Try again in a minute.', error: 'The coach couldn’t finish the review. Try again.' }[S.coachState];
    if (msg) cb.append(el('p', '', msg));
    cb.append(el('p', 'hint', 'Claude explains the key moments and gives take-aways. This uses your Claude plan.'));
    const btn = el('button', 'btn', S.coachState === 'idle' ? 'Get coach’s review' : 'Try again'); btn.addEventListener('click', askCoach); cb.append(btn);
  }
  box.append(cb);
}

/* ---------- Claude coach ---------- */
async function askCoach(){
  if (!sample || S.coachState === 'busy' || !S.done) return;
  const id = runId; S.coachState = 'busy'; renderReviewTab(); drawBubble();
  try {
    let v;
    try { v = await sample.json(buildPrompt(S, S.side), { modelTier: 'default' }); }
    catch (e) { if (e && e.code) throw e; const r = await sample(buildPrompt(S, S.side), { modelTier: 'default' }); v = extractJson(r.text); }
    if (id !== runId) return;
    S.coach = normalizeCoach(v);
    S.coachState = 'done'; track('coach_review', { result: 'ok' });
  } catch (e) {
    if (id !== runId) return;
    S.coachState = e?.code === 'not_granted' ? 'denied' : e?.code === 'rate_limited' ? 'rate' : 'error';
    track('coach_review', { result: S.coachState });
  }
  renderReviewTab(); drawBubble();
}

/* ---------- moves + analysis tabs ---------- */
function renderMoves(){
  if (S.tab !== 'moves') return;
  const box = $('#mlist'); let h = '';
  const cell = i => { if (i >= S.moves.length) return '<span></span>'; const k = S.cls[i]; return `<button class="mv${S.cur === i + 1 ? ' on' : ''}" data-p="${i + 1}">${k ? badge(k) : ''}<span>${esc(S.moves[i].san)}</span></button>`; };
  for (let i = 0; i < S.moves.length; i += 2) h += `<div class="mrow"><span class="mn">${i / 2 + 1}.</span>${cell(i)}${cell(i + 1)}</div>`;
  box.innerHTML = h;
  const on = box.querySelector('.mv.on'), sec = $('#tab-moves');
  if (on) { const r = on.getBoundingClientRect(), s = sec.getBoundingClientRect(); if (r.top < s.top || r.bottom > s.bottom) sec.scrollTop += r.top - s.top - s.height / 2; }
}
let aTimer = 0;
function renderAnalysis(){
  if (S.tab !== 'analysis') return;
  const box = $('#alines'), p = S.cur, fen = S.fens[p];
  const show = ls => { box.innerHTML = ''; if (!ls.length) { box.append(el('p', 'empty', 'Game over in this position.')); return; }
    for (const l of ls) { const r = el('div', 'an'); r.append(el('b', l.cp >= 0 ? 'w' : 'k', evLabel(l)), el('span', '', pvSan(fen, l.pv, 10))); box.append(r); } };
  if (S.aCache[p]) { show(S.aCache[p]); return; }
  box.innerHTML = '<p class="empty"><span class="spin"></span>Thinking about this position…</p>';
  if (!eng) return;
  if (new Chess(fen).isGameOver()) { S.aCache[p] = []; show([]); return; }
  clearTimeout(aTimer);
  aTimer = setTimeout(async () => {
    const ls = await eng.analyse(fen, Math.min(S.depth + 3, 18), 3, () => S.cur !== p || S.tab !== 'analysis');
    if (!ls) return; S.aCache[p] = ls;
    if (S.cur === p && S.tab === 'analysis') { show(ls); drawBoard(false); }
  }, 250);
}

/* ---------- eval graph ---------- */
const gsvg = $('#gsvg');
function drawGraph(){
  const W = gsvg.clientWidth, H = gsvg.clientHeight, n = S.moves.length;
  if (!W || !H) return;
  const X = p => p / n * W, Y = e => 5 + (H - 10) * (1 - win(e.cp) / 100);
  let pts = '', dots = '';
  S.ev.forEach((e, p) => { if (e) pts += ` ${X(p).toFixed(1)},${Y(e).toFixed(1)}`; });
  S.cls.forEach((k, i) => { if (k && ['brilliant','great','mistake','miss','blunder'].includes(k) && S.ev[i + 1]) dots += `<circle cx="${X(i + 1)}" cy="${Y(S.ev[i + 1])}" r="4" fill="var(--${k})" stroke="#0006"/>`; });
  const last = S.ev.length - 1;
  gsvg.innerHTML = `<rect width="${W}" height="${H}" fill="#3b3834"/>` +
    (pts ? `<polygon points="0,${H}${pts} ${X(last)},${H}" fill="#f1efec"/>` : '') +
    `<line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="#8a867f" stroke-dasharray="3 3"/>` +
    `<line x1="${X(S.cur)}" x2="${X(S.cur)}" y1="0" y2="${H}" stroke="var(--great)" stroke-width="2"/>` + dots;
}
const ro = new ResizeObserver(() => { drawGraph(); drawEvalBar(); });
ro.observe($('#graph'));
$('#graph').addEventListener('click', e => { const r = gsvg.getBoundingClientRect(); go(Math.round((e.clientX - r.left) / r.width * S.moves.length)); });

/* ---------- controls + navigation ---------- */
/* ---------- jump to move types ---------- */
const JUMP = ['brilliant', 'great', 'miss', 'blunder', 'mistake', 'inaccuracy'];
/** Positions (ply numbers) reached by moves of class k, optionally only one side's. */
const pliesOf = (k, color) => S.cls.map((x, i) => x === k && (!color || S.moves[i].color === color) ? i + 1 : 0).filter(Boolean);
/** Go to the next move of class k after the current one, wrapping to the first. */
function jumpTo(k, color){
  const ps = pliesOf(k, color); if (!ps.length) return;
  go(ps.find(p => p > S.cur) ?? ps[0]);
}
function renderJump(){
  const box = $('#jump');
  if (!S.done) { box.hidden = true; return; }
  const chips = JUMP.map(k => ({ k, ps: pliesOf(k) })).filter(x => x.ps.length);
  box.hidden = !chips.length;
  box.innerHTML = chips.map(({ k, ps }) => {
    const at = ps.indexOf(S.cur), on = at >= 0;
    return `<button class="chip${on ? ' on' : ''}" data-k="${k}" style="--c:var(--${k})" title="Next ${CLS[k].l.toLowerCase()} move" aria-label="Next ${CLS[k].l.toLowerCase()} move, ${ps.length} in this game">${badge(k)}<span>${on ? `${at + 1}/${ps.length}` : ps.length}</span></button>`;
  }).join('');
}
$('#jump').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) { jumpTo(b.dataset.k); track('jump_click', { type: b.dataset.k }); } });

function keyMoments(){ return S.cls.map((k, i) => KEY.has(k) ? i + 1 : 0).filter(Boolean); }
function renderCtrls(){
  const c = $('#ctrls'); c.innerHTML = '';
  const mk = (t, fn, cls = 'btn', lab) => { const b = el('button', cls, t); if (lab) b.setAttribute('aria-label', lab); b.addEventListener('click', fn); c.append(b); return b; };
  if (S.review) {
    const ks = S.review;
    mk('◀', () => { const p = ks.filter(x => x < S.cur).pop(); if (p != null) go(p); else go(0); }, 'btn', 'Previous key moment');
    const nxt = ks.find(x => x > S.cur);
    mk(nxt ? 'Next moment' : 'Finish review', () => { if (nxt) go(nxt, true); else { S.review = null; go(S.moves.length); } }, 'btn go');
    mk('✕', () => { S.review = null; renderCtrls(); }, 'btn', 'Exit review');
    return;
  }
  mk('⏮', () => go(0), 'btn', 'First move'); mk('◀', () => go(S.cur - 1), 'btn', 'Previous move');
  mk('▶', () => go(S.cur + 1, true), 'btn', 'Next move'); mk('⏭', () => go(S.moves.length), 'btn', 'Last move');
  mk('⇅', () => { S.flip = !S.flip; buildSquares(); render(false); }, 'btn', 'Flip board');
  if (S.done) mk('Start Review', startReview, 'btn go');
}
function startReview(){
  track('start_review');
  S.review = keyMoments();
  if (sample && S.coachState === 'idle') askCoach();
  if (!S.review.length) { S.review = null; bubbleMsg('No big swings in this game. A clean one!'); return; }
  go(S.review[0], true);
}
function go(p, anim){ p = Math.max(0, Math.min(S.moves.length, p)); const a = anim && p === S.cur + 1; S.cur = p; render(a); }
function render(anim){
  drawBoard(anim); player(S.flip ? 'w' : 'b', $('#plTop')); player(S.flip ? 'b' : 'w', $('#plBot'));
  drawEvalBar(); drawBubble(); drawGraph(); renderMoves(); renderAnalysis(); renderJump(); renderCtrls();
}
$('.tabs').addEventListener('click', e => { const b = e.target.closest('.tab'); if (!b) return; S.tab = b.dataset.t;
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t === b));
  for (const t of ['review','moves','analysis']) $('#tab-' + t).hidden = t !== S.tab;
  render(false); });
$('#mlist').addEventListener('click', e => { const b = e.target.closest('.mv'); if (b) go(+b.dataset.p, +b.dataset.p === S.cur + 1); });
// Swipe on the board (touch only): left = next move, right = previous move.
{
  let sx = 0, sy = 0, st = 0;
  const board = $('#board');
  board.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') { sx = e.clientX; sy = e.clientY; st = 1; } });
  board.addEventListener('pointerup', e => {
    if (!st || e.pointerType !== 'touch') return; st = 0;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) dx < 0 ? go(S.cur + 1, true) : go(S.cur - 1);
  });
  board.addEventListener('pointercancel', () => { st = 0; });
}
addEventListener('keydown', e => {
  if ($('#reviewView').hidden || /TEXTAREA|INPUT/.test(document.activeElement?.tagName)) return;
  const m = { ArrowLeft: () => go(S.cur - 1), ArrowRight: () => go(S.cur + 1, true), Home: () => go(0), End: () => go(S.moves.length) }[e.key];
  if (m) { e.preventDefault(); m(); }
});

/* ---------- Claude capabilities ---------- */
(async () => {
  const use = window.claude?.use; if (!use) return;
  claude.use('sample').then(s => { sample = s; if (!$('#reviewView').hidden) renderReviewTab(); }).catch(() => {});
  try {
    const d = await claude.use('desktop');
    if (d && !d.fs && d.install) {
      const st = await d.install.state(), b = $('#installBtn');
      if (st === 'available') { b.hidden = false; b.onclick = () => d.install.request().catch(() => {}); }
      else if (st === 'installed' && d.install.open) { b.hidden = false; b.textContent = 'Open app'; b.onclick = () => d.install.open(); }
    }
  } catch {}
})();
}
