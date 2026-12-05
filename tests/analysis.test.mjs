// Unit tests for the pure modules. Run: npm test   (Node 20+, no browser, no engine)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePgn, win, evLabel, mateEval, backfill, classify, classifyAll, isSacrifice, pvSan, opening, terminalEval, sideAccuracy } from '../js/analysis.js';
import { buildPrompt, normalizeCoach, extractJson } from '../js/coach.js';
import { SAMPLE } from '../js/sample-game.js';

const game = () => ({ ...parsePgn(SAMPLE), ev: [], lines: [], cls: [], acc: [] });
const ply = (g, san) => g.moves.findIndex(m => m.san === san);

test('parsePgn reads the sample game', () => {
  const g = parsePgn(SAMPLE);
  assert.equal(g.moves.length, 33);
  assert.equal(g.fens.length, 34);
  assert.equal(g.headers.White, 'Paul Morphy');
  assert.equal(g.moves.at(-1).san, 'Rd8#');
});

test('parsePgn gives user-facing errors', () => {
  assert.throws(() => parsePgn(''), /Paste a PGN/);
  assert.throws(() => parsePgn('https://www.chess.com/game/live/123'), /isn’t a chess.com game/);
  assert.throws(() => parsePgn('1. e4 e5 2. Ke9'), /couldn’t be read/);
});

test('parsePgn reads chess.com clock comments', () => {
  const g = parsePgn('[Event "Live Chess"]\n\n1. e4 {[%clk 0:02:59.1]} 1... e5 {[%clk 0:02:58]} *');
  assert.deepEqual(g.clk, [null, 179.1, 178]);
});

test('win chance is symmetric and bounded', () => {
  assert.equal(win(0), 50);
  assert.ok(Math.abs(win(300) + win(-300) - 100) < 1e-9);
  assert.ok(win(10000) > 99.9 && win(-10000) < 0.1);
});

test('evLabel formats centipawns and mates', () => {
  assert.equal(evLabel({ cp: 140 }), '+1.4');
  assert.equal(evLabel({ cp: -30 }), '-0.3');
  assert.equal(evLabel(mateEval(3)), 'M3');
  assert.equal(evLabel(mateEval(-2)), '-M2');
  assert.equal(evLabel({ cp: 10000, mate: 0 }), '1-0');
});

test('terminalEval detects checkmate', () => {
  const g = parsePgn(SAMPLE);
  assert.deepEqual(terminalEval(g.fens.at(-1)), { cp: 10000, mate: 0 });
  assert.equal(terminalEval(g.fens[0]), null);
});

test('isSacrifice spots the Opera Game sacrifices', () => {
  const g = parsePgn(SAMPLE);
  assert.equal(isSacrifice(g.moves[ply(g, 'Qb8+')]), true);
  assert.equal(isSacrifice(g.moves[ply(g, 'Nxb5')]), true);
  assert.equal(isSacrifice(g.moves[ply(g, 'Bxd7+')]), false); // wins a rook
  assert.equal(isSacrifice(g.moves[ply(g, 'e4')]), false);    // pawn moves never count
});

test('backfill carries a missed mate back through best moves', () => {
  // Engine misjudged the position after Bxd7+ (+2.1) but saw the mate one move later (M2).
  const g = game(), i = ply(g, 'Bxd7+');
  g.moves.forEach((_, p) => { g.ev[p] = { cp: 590 }; g.lines[p] = [{ cp: 590, pv: [g.moves[p].lan] }]; });
  g.ev[i] = { cp: 590 }; g.lines[i] = [{ cp: 590, pv: ['g5f6'] }]; // engine preferred Bxf6
  g.ev[i + 1] = { cp: 210 };
  g.ev[i + 2] = mateEval(2); g.ev[i + 3] = mateEval(1); g.ev[i + 4] = mateEval(1); g.ev[33] = { cp: 10000, mate: 0 };
  backfill(g);
  assert.equal(evLabel(g.ev[i + 1]), 'M2', 'position after Bxd7+ is mate in 2');
  assert.equal(evLabel(g.ev[i]), 'M3', 'position before Bxd7+ is mate in 3');
  classifyAll(g);
  assert.equal(g.cls[i], 'best');
});

test('classify grades by win-chance drop', () => {
  const g = game();
  g.moves.forEach((m, p) => { g.ev[p] = { cp: 0 }; g.lines[p] = [{ cp: 0, pv: ['a1a1'] }]; });
  g.ev[33] = { cp: 0 };
  const i = 20, s = g.moves[i].color === 'w' ? 1 : -1;
  const at = cp => { g.ev[i + 1] = { cp: s * cp }; return classify(g, i); };
  assert.equal(at(0), 'best');
  assert.equal(at(-15), 'excellent');   // ~1.4 point drop
  assert.equal(at(-40), 'good');        // ~3.7
  assert.equal(at(-100), 'inaccuracy'); // ~9.1
  assert.equal(at(-150), 'mistake');    // ~13.4
  assert.equal(at(-900), 'blunder');
  assert.ok(g.acc[i] >= 0 && g.acc[i] < 50);
});

test('sideAccuracy averages one colour', () => {
  const g = game(); g.acc = g.moves.map(m => m.color === 'w' ? 90 : 70);
  assert.equal(sideAccuracy(g, 'w'), 90);
  assert.equal(sideAccuracy(g, 'b'), 70);
});

test('pvSan numbers moves and stops at illegal moves', () => {
  const start = parsePgn(SAMPLE).fens[0];
  assert.equal(pvSan(start, ['e2e4', 'e7e5', 'g1f3']), '1. e4 e5 2. Nf3');
  assert.equal(pvSan(start, ['e2e4', 'e2e4']), '1. e4');
});

test('opening reads Opening or ECOUrl headers', () => {
  assert.equal(opening({ Opening: 'Philidor Defense' }), 'Philidor Defense');
  assert.equal(opening({ ECOUrl: 'https://www.chess.com/openings/Italian-Game-Two-Knights-Defense' }), 'Italian Game Two Knights Defense');
});

test('coach prompt lists key moments and asks for JSON', () => {
  const g = game();
  g.moves.forEach((_, p) => { g.ev[p] = { cp: 0 }; g.lines[p] = [{ cp: 0, pv: ['e2e4'] }]; g.cls[p] = 'best'; });
  g.ev[33] = { cp: 10000, mate: 0 };
  g.cls[ply(g, 'Qb8+')] = 'brilliant';
  const p = buildPrompt(g, 'w');
  assert.match(p, /ply 31: 16\. Qb8\+ by White = brilliant/);
  assert.match(p, /Reply with JSON only/);
});

test('normalizeCoach keeps only well-formed plain text', () => {
  const r = normalizeCoach({ summary: 'ok', phases: { opening: 5 }, moments: [{ ply: '3', text: 'x' }, { ply: 'a', text: 'y' }, null], lessons: ['a', 2] });
  assert.deepEqual(r, { summary: 'ok', phases: { opening: '', middlegame: '', endgame: '' }, moments: { 3: 'x' }, lessons: ['a'] });
  assert.deepEqual(normalizeCoach(null).lessons, []);
  assert.deepEqual(extractJson('Sure! {"a":1} done'), { a: 1 });
});
